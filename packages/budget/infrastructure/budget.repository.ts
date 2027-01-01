import {
  Budget,
  BudgetByYear,
  BudgetCompare,
  BudgetSummaryByBadge,
  ConsolidatedBudgetsResponse,
  CreateBudget,
  ParamsBudget,
} from "../domain/budget";
import { IBudgetRepository } from "../domain/interfaces/budget.interfaces";
import {
  calculateConsolidatedBudgets,
  NormalizedBudgetInput,
  NormalizedMovementInput,
} from "../application/budget-consolidation.service";
import { fxService } from "packages/fx/application/fx.service";

import prisma from "packages/shared/settings/prisma.client";
import { CommonParamsPaginate, ErrorMessage } from "packages/shared";
import { APIResponse } from "packages/badge/infrastructure/badge.repository";
import { Prisma } from "@prisma/client";

const ZERO_DECIMAL = new Prisma.Decimal(0); // ⚡ Bolt: Global constant to avoid redundant object allocations

function serializeBudgetFxFields<
  T extends {
    amountBase?: Prisma.Decimal | number | null;
    fxRateUsed?: Prisma.Decimal | number | null;
    fxRateAt?: Date | string | null;
  },
>(budget: T): Omit<T, "amountBase" | "fxRateUsed" | "fxRateAt"> & {
  amountBase: number | null;
  fxRateUsed: number | null;
  fxRateAt: string | null;
} {
  return {
    ...budget,
    amountBase:
      budget.amountBase !== null && budget.amountBase !== undefined
        ? Number(budget.amountBase)
        : null,
    fxRateUsed:
      budget.fxRateUsed !== null && budget.fxRateUsed !== undefined
        ? Number(budget.fxRateUsed)
        : null,
    fxRateAt:
      budget.fxRateAt instanceof Date
        ? budget.fxRateAt.toISOString()
        : (budget.fxRateAt ?? null),
  };
}

// Define el tipo para un solo objeto de presupuesto de la API externa
type APIBudgetItem = {
  amount: number;
  year: number;
  period: {
    name: string;
  };
  currency: {
    code: string;
  };
  category: {
    name: string;
  };
  created_at: string;
  updated_at: string;
};

// El tipo de respuesta para el endpoint /budgets (siempre un array)
type APIBudgetResponse = APIBudgetItem[];

export class BudgetPrismaRepository implements IBudgetRepository {
  public async addBudget(data: CreateBudget): Promise<Budget | ErrorMessage> {
    try {
      // ⚡ Bolt: Use targeted select to minimize data transfer during ownership checks.
      const category = await prisma.category.findFirst({
        where: { id: data.categoryId, userId: data.userId },
        select: { id: true },
      });

      if (!category) {
        throw Object.assign(new Error("Invalid category ownership"), {
          statusCode: 403,
          error: "Forbidden",
          message: "Category does not belong to the user.",
        });
      }

      const {
        periodId,
        badgeId,
        categoryId,
        userId,
        isConsolidated = true,
        fxRateUsed: manualFxRate,
        ...restData
      } = data;

      const baseBadge = await fxService.resolveUserBaseBadge(userId);
      let baseBadgeId: string | null = null;
      let amountBase: Prisma.Decimal | null = null;
      let fxRateUsed: Prisma.Decimal | null = null;
      let fxRateAt: Date | null = null;

      if (baseBadge) {
        baseBadgeId = baseBadge.id;
        if (manualFxRate !== undefined) {
          fxRateUsed = new Prisma.Decimal(manualFxRate);
          fxRateAt = new Date();
          amountBase = new Prisma.Decimal(restData.amount)
            .mul(fxRateUsed)
            .toDecimalPlaces(2);
        } else {
          const fx = await fxService.getRate(badgeId, baseBadge.id, new Date());
          if (fx) {
            fxRateUsed = fx.rate;
            fxRateAt = fx.fxRateAt;
            amountBase = new Prisma.Decimal(restData.amount)
              .mul(fx.rate)
              .toDecimalPlaces(2);
          }
        }
      }

      const newBudget = await prisma.budget.create({
        data: {
          ...restData,
          isConsolidated,
          ...(baseBadgeId && { baseBadge: { connect: { id: baseBadgeId } } }),
          amountBase,
          fxRateUsed,
          fxRateAt,
          period: { connect: { id: periodId } },
          badge: { connect: { id: badgeId } },
          category: { connect: { id: categoryId } },
          user: { connect: { id: userId } },
        },
        include: {
          period: true,
          badge: true,
          baseBadge: true,
          category: true,
        },
      });
      return serializeBudgetFxFields(newBudget);
    } catch (error: any) {
      if (error.statusCode) throw error;
      if (error?.code === "P2002") {
        throw Object.assign(new Error("Duplicate Budget"), {
          statusCode: 400,
          error: "Bad Request",
          message:
            "Ya existe un presupuesto para esta categoría, moneda, periodo y año.",
        });
      }
      const detail =
        error?.meta?.field_name ?? error?.meta?.target ?? error?.message;
      throw Object.assign(new Error("Validation Error"), {
        statusCode: 400,
        error: "Bad Request",
        message: detail
          ? `${error?.code ?? "Error"}: ${detail}`
          : "Error al validar el presupuesto.",
      });
    }
  }

  public async listBudget(params: ParamsBudget): Promise<BudgetCompare[]> {
    const { year, userId, badgeId: paramBadgeId } = params;

    // Use current year if not provided to avoid "Invalid Date"
    const targetYear = year || new Date().getFullYear();
    const startDate = new Date(`${targetYear}-01-01`);
    const endDate = new Date(`${targetYear}-12-31`);

    // ⚡ Bolt: Parallelize independent data fetching to reduce total latency.
    // We fetch budgets, aggregated movement stats, and accounts concurrently.
    const [budgets, movementStats, accounts] = await Promise.all([
      prisma.budget.findMany({
        where: {
          ...(year && { year: Number(year) }),
          ...(userId && { userId }),
          ...(paramBadgeId && { badgeId: paramBadgeId }),
        },
        include: {
          badge: true,
          period: true,
          category: true,
        },
        orderBy: {
          createdAt: "desc",
        },
      }),
      // ⚡ Bolt: Use database aggregation (groupBy) to sum movement amounts.
      // Exclude internal transfers from budgeted spent.
      prisma.movement.groupBy({
        by: ["categoryId", "accountId"],
        where: {
          userId,
          transferId: null,
          category: {
            GroupCategory: {
              name: { not: "Transferencia" },
            },
          },
          datePurchase: {
            gte: startDate,
            lte: endDate,
          },
          ...(paramBadgeId && {
            account: {
              badgeId: paramBadgeId,
            },
          }),
        },
        _sum: {
          amount: true,
        },
      }),
      // Fetch user accounts to map accountId to badgeId
      prisma.account.findMany({
        where: { userId },
        select: { id: true, badgeId: true },
      }),
    ]);

    // ⚡ Bolt: Build lookup map using for...of to avoid intermediate array allocation.
    const accountBadgeMap = new Map<string, string>();
    for (const a of accounts) {
      accountBadgeMap.set(a.id, a.badgeId);
    }

    // ⚡ Bolt: Aggregate stats by category and badge using a Map for O(N) complexity.
    const executedMap = new Map<string, Prisma.Decimal>();
    for (const stat of movementStats) {
      const bId = accountBadgeMap.get(stat.accountId);
      if (!bId) continue;

      const key = `${stat.categoryId}-${bId}`;
      const sum = (stat._sum.amount as unknown as Prisma.Decimal) || ZERO_DECIMAL;

      executedMap.set(key, (executedMap.get(key) || ZERO_DECIMAL).add(sum));
    }

    // ⚡ Bolt: Map budgets to executed amounts using O(1) Map lookups instead of O(N*M) .find().
    const compared = budgets.map((b) => {
      const key = `${b.categoryId}-${b.badgeId}`;
      const executed = executedMap.get(key) || ZERO_DECIMAL;

      const amountDecimal = b.amount as unknown as Prisma.Decimal;
      const planned =
        b.period.name === "Monthly" ? amountDecimal.mul(12) : amountDecimal;
      const difference = planned.sub(executed.abs());

      return serializeBudgetFxFields({
        id: b.id,
        year: b.year,
        isConsolidated: b.isConsolidated,
        baseBadgeId: b.baseBadgeId,
        amountBase: b.amountBase,
        fxRateUsed: b.fxRateUsed,
        fxRateAt: b.fxRateAt,
        badge: b.badge,
        category: b.category,
        period: b.period,
        planned,
        executed,
        difference,
      });
    });

    return compared;
  }

  public async getConsolidatedBudgets(
    params: ParamsBudget
  ): Promise<ConsolidatedBudgetsResponse | ErrorMessage> {
    const userId = params.userId;
    if (!userId) {
      return {
        statusCode: 400,
        error: "Bad Request",
        message: "userId is required",
      };
    }

    const now = new Date();
    const targetYear = params.year ? Number(params.year) : now.getUTCFullYear();
    const targetMonth =
      params.month !== undefined && params.month !== null
        ? Number(params.month)
        : null;
    const fxTolerancePct =
      params.fxTolerancePct !== undefined && params.fxTolerancePct !== null
        ? Number(params.fxTolerancePct)
        : 2;
    const includeIsolated = params.includeIsolated !== false;

    const baseBadge = await fxService.resolveUserBaseBadge(userId);
    if (!baseBadge) {
      return {
        statusCode: 404,
        error: "Not Found",
        message: "No base currency badge configured or available.",
      };
    }

    const startDate =
      targetMonth !== null
        ? new Date(Date.UTC(targetYear, targetMonth - 1, 1, 0, 0, 0, 0))
        : new Date(Date.UTC(targetYear, 0, 1, 0, 0, 0, 0));
    const endDate =
      targetMonth !== null
        ? new Date(Date.UTC(targetYear, targetMonth, 0, 23, 59, 59, 999))
        : new Date(Date.UTC(targetYear, 11, 31, 23, 59, 59, 999));

    const [budgets, movements] = await Promise.all([
      prisma.budget.findMany({
        where: {
          userId,
          year: targetYear,
        },
        include: {
          badge: {
            select: { id: true, code: true, name: true, symbol: true, flag: true },
          },
          period: { select: { id: true, name: true } },
          category: { select: { id: true, name: true, color: true, icon: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.movement.findMany({
        where: {
          userId,
          datePurchase: {
            gte: startDate,
            lte: endDate,
          },
        },
        select: {
          id: true,
          userId: true,
          categoryId: true,
          accountId: true,
          amount: true,
          baseBadgeId: true,
          amountBase: true,
          fxRateUsed: true,
          fxRateAt: true,
          datePurchase: true,
          transferId: true,
          account: {
            select: {
              badgeId: true,
              badge: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  symbol: true,
                  flag: true,
                },
              },
            },
          },
          category: {
            select: {
              GroupCategory: {
                select: { name: true },
              },
            },
          },
        },
      }),
    ]);

    const normalizedBudgets: NormalizedBudgetInput[] = budgets.map((b) => ({
      id: b.id,
      userId: b.userId,
      categoryId: b.categoryId,
      periodId: b.periodId,
      year: b.year,
      amount: b.amount,
      badgeId: b.badgeId,
      isConsolidated: b.isConsolidated,
      baseBadgeId: b.baseBadgeId,
      amountBase: b.amountBase,
      fxRateUsed: b.fxRateUsed,
      fxRateAt: b.fxRateAt,
      createdAt: b.createdAt,
      badge: b.badge,
      period: b.period,
      category: b.category,
    }));

    const normalizedMovements: NormalizedMovementInput[] = movements.map((m) => ({
      id: m.id,
      userId: m.userId,
      categoryId: m.categoryId,
      accountId: m.accountId,
      accountBadgeId: m.account.badgeId,
      accountBadge: m.account.badge,
      amount: m.amount,
      baseBadgeId: m.baseBadgeId,
      amountBase: m.amountBase,
      fxRateUsed: m.fxRateUsed,
      fxRateAt: m.fxRateAt,
      datePurchase: m.datePurchase,
      transferId: m.transferId,
      groupCategoryName: m.category.GroupCategory?.name ?? null,
    }));

    return calculateConsolidatedBudgets({
      budgets: normalizedBudgets,
      movements: normalizedMovements,
      baseBadge,
      year: targetYear,
      month: targetMonth,
      fxTolerancePct,
      includeIsolated,
      fxService,
      now,
    });
  }

  public async updateBudget(
    id: string,
    data: Partial<CreateBudget>,
    userId: string
  ): Promise<Budget | ErrorMessage> {
    try {
      const budget = await prisma.budget.findFirst({
        where: { id, userId },
      });

      if (!budget) {
        throw Object.assign(new Error("Budget not found or access denied"), {
          statusCode: 404,
          error: "Not Found",
          message: "Budget not found or access denied",
        });
      }

      // ⚡ Bolt: Use targeted select to minimize data transfer during ownership checks.
      if (data.categoryId) {
        const category = await prisma.category.findFirst({
          where: { id: data.categoryId, userId },
          select: { id: true },
        });

        if (!category) {
          throw Object.assign(new Error("Invalid category ownership"), {
            statusCode: 403,
            error: "Forbidden",
            message: "Category does not belong to the user.",
          });
        }
      }

      const {
        periodId,
        badgeId,
        categoryId,
        userId: _,
        isConsolidated,
        fxRateUsed: manualFxRate,
        ...restData
      } = data;

      const effectiveBadgeId = badgeId ?? budget.badgeId;
      const effectiveAmount = restData.amount ?? budget.amount;
      let fxPatch: {
        baseBadge?: { connect: { id: string } };
        amountBase?: Prisma.Decimal | null;
        fxRateUsed?: Prisma.Decimal | null;
        fxRateAt?: Date | null;
      } = {};

      if (
        badgeId !== undefined ||
        restData.amount !== undefined ||
        manualFxRate !== undefined
      ) {
        const baseBadge = await fxService.resolveUserBaseBadge(userId);
        if (baseBadge) {
          if (manualFxRate !== undefined) {
            const rateDec = new Prisma.Decimal(manualFxRate);
            fxPatch = {
              baseBadge: { connect: { id: baseBadge.id } },
              fxRateUsed: rateDec,
              fxRateAt: new Date(),
              amountBase: new Prisma.Decimal(effectiveAmount)
                .mul(rateDec)
                .toDecimalPlaces(2),
            };
          } else {
            const fx = await fxService.getRate(
              effectiveBadgeId,
              baseBadge.id,
              new Date()
            );
            if (fx) {
              fxPatch = {
                baseBadge: { connect: { id: baseBadge.id } },
                fxRateUsed: fx.rate,
                fxRateAt: fx.fxRateAt,
                amountBase: new Prisma.Decimal(effectiveAmount)
                  .mul(fx.rate)
                  .toDecimalPlaces(2),
              };
            }
          }
        }
      }

      const updatedBudget = await prisma.budget.update({
        where: {
          id,
        },
        data: {
          ...restData,
          ...(typeof isConsolidated === "boolean" && { isConsolidated }),
          ...fxPatch,
          ...(periodId && { period: { connect: { id: periodId } } }),
          ...(badgeId && { badge: { connect: { id: badgeId } } }),
          ...(categoryId && { category: { connect: { id: categoryId } } }),
          user: { connect: { id: userId } },
        },
        include: {
          period: true,
          badge: true,
          baseBadge: true,
          category: true,
        },
      });
      return serializeBudgetFxFields(updatedBudget);
    } catch (error: any) {
      if (error.statusCode) throw error;
      if (error?.code === "P2002") {
        throw Object.assign(new Error("Duplicate Budget"), {
          statusCode: 400,
          error: "Bad Request",
          message:
            "Ya existe un presupuesto para esta categoría, moneda, periodo y año.",
        });
      }
      const detail =
        error?.meta?.field_name ?? error?.meta?.target ?? error?.message;
      throw Object.assign(new Error("Validation Error"), {
        statusCode: 400,
        error: "Bad Request",
        message: detail
          ? `${error?.code ?? "Error"}: ${detail}`
          : "Error al validar el presupuesto.",
      });
    }
  }

  public async detailBudget(id: string, userId: string): Promise<Budget | null> {
    try {
      const found = await prisma.budget.findFirst({
        where: { id, userId },
        include: {
          period: true,
          badge: true,
          category: true,
        },
      });
      return found ? serializeBudgetFxFields(found) : null;
    } catch (error: any) {
      throw Object.assign(new Error("Validation Error"), {
        statusCode: 400,
        error: "Bad Request",
        message: `${error?.code} ${error?.meta?.field_name}`,
      });
    }
  }

  public async deleteBudget(id: string, userId: string): Promise<Budget | null> {
    const budget = await prisma.budget.findFirst({
      where: { id, userId },
      include: {
        period: true,
        badge: true,
        category: true,
      },
    });
    if (!budget) {
      return null;
    }
    await prisma.budget.delete({
      where: { id },
    });

    return serializeBudgetFxFields(budget);
  }

  public async importBudgets(userId: string): Promise<{
    budgetCount: number;
  }> {
    try {
      // Validar que las variables de entorno esenciales estén definidas
      const apiProd = process.env.API_PROD;
      const apiEmail = process.env.API_EMAIL;
      const apiPassword = process.env.API_PASSWORD;

      if (!apiProd || !apiEmail || !apiPassword || !userId) {
        throw Object.assign(new Error("Missing API environment variables"), {
          statusCode: 500,
          error: "Configuration Error",
          message: "API_PROD, API_EMAIL, API_PASSWORD, or USER_ID are not set.",
        });
      }

      // 1. Iniciar sesión para obtener el token
      const loginResponse = await fetch(`${apiProd}/login`, {
        method: "POST",
        body: JSON.stringify({
          email: apiEmail,
          password: apiPassword,
        }),
        headers: {
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(5000), // Security: Prevent hanging process
      });

      if (!loginResponse.ok) {
        const errorText = await loginResponse.text();
        throw Object.assign(
          new Error(`API login failed: ${loginResponse.statusText}`),
          {
            statusCode: loginResponse.status,
            error: "API Error",
            message: `Failed to login to API: ${loginResponse.status} ${
              loginResponse.statusText
            }. ${errorText || ""}`.trim(),
          }
        );
      }

      const apiResponse: APIResponse = await loginResponse.json();
      const token = apiResponse.token;

      // 2. Obtener los presupuestos de la API externa
      const budgetsResponse = await fetch(`${apiProd}/budgets`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(5000), // Security: Prevent hanging process
      });

      if (!budgetsResponse.ok) {
        const errorText = await budgetsResponse.text();
        throw Object.assign(
          new Error(`API budgets fetch failed: ${budgetsResponse.statusText}`),
          {
            statusCode: budgetsResponse.status,
            error: "API Error",
            message: `Failed to fetch budgets from API: ${
              budgetsResponse.status
            } ${budgetsResponse.statusText}. ${errorText || ""}`.trim(),
          }
        );
      }

      const oldBudgets: APIBudgetResponse = await budgetsResponse.json();

      // ⚡ Bolt: Bulk fetch all metadata (Periods, Badges, and user Categories) in parallel
      // to eliminate N+1 queries (3*N) inside the loop, significantly reducing latency.
      const [periods, badges, categories] = await Promise.all([
        prisma.period.findMany(),
        prisma.badge.findMany(),
        prisma.category.findMany({ where: { userId } }),
      ]);

      // ⚡ Bolt: Use Hash Maps for O(1) in-memory lookups.
      // Build maps using for...of to avoid intermediate array allocations.
      const periodsMap = new Map();
      for (const p of periods) {
        periodsMap.set(p.name, p);
      }
      const badgesMap = new Map();
      for (const b of badges) {
        badgesMap.set(b.code, b);
      }
      const categoriesMap = new Map();
      for (const c of categories) {
        categoriesMap.set(c.name, c);
      }

      // 3. Procesar los presupuestos y prepararlos para la inserción masiva
      const budgetsToCreate = oldBudgets
        .map((budget) => {
          const period = periodsMap.get(budget.period.name);
          const badge = badgesMap.get(budget.currency.code);
          const category = categoriesMap.get(budget.category.name);

          if (!period || !badge || !category) {
            console.warn(
              `Skipping budget for year ${budget.year} due to missing relation (Period, Badge, or Category).`
            );
            return null;
          }

          return {
            amount: budget.amount,
            year: budget.year,
            periodId: period.id,
            badgeId: badge.id,
            categoryId: category.id,
            userId: userId,
            createdAt: new Date(budget.created_at),
            updatedAt: new Date(budget.updated_at),
          } as CreateBudget;
        })
        .filter((b): b is CreateBudget => b !== null);

      // 4. Insertar los presupuestos en la base de datos local
      const result = await prisma.budget.createMany({
        data: budgetsToCreate,
        skipDuplicates: true,
      });

      return {
        budgetCount: result.count,
      };
    } catch (error: unknown) {
      console.error("Error importing budgets:", error);
      // Re-lanzar el error para que sea manejado por el controlador
      if (
        typeof error === "object" &&
        error !== null &&
        "statusCode" in error &&
        "error" in error
      ) {
        throw error;
      }
      throw Object.assign(
        new Error((error as Error)?.message || "Budget import process failed"),
        {
          statusCode: (error as any)?.statusCode || 500,
          error: (error as any)?.error || "Internal Server Error",
          message:
            (error as Error)?.message ||
            "An unexpected error occurred during budget import.",
        }
      );
    }
  }

  public async listBudgetByYear(
    params: CommonParamsPaginate & ParamsBudget
  ): Promise<BudgetSummaryByBadge[]> {
    const { userId } = params;
    const budgets = await prisma.budget.findMany({
      where: {
        userId,
      },
      select: {
        year: true,
        amount: true,
        period: true,
        badge: true,
        category: true,
      },
      orderBy: {
        year: "desc",
      },
    });

    // ⚡ Bolt: Use a nested Map for O(N) aggregation complexity, avoiding O(N*M) lookups with .find().
    const summaryMap = new Map<
      string,
      { badge: string; yearsMap: Map<number, BudgetByYear> }
    >();

    for (const budget of budgets) {
      const { year, amount, badge, period } = budget;
      const badgeCode = badge.code;
      const amountDecimal = amount as unknown as Prisma.Decimal;
      const yearlyAmount =
        period.name === "Monthly" ? amountDecimal.mul(12) : amountDecimal;

      // ⚡ Bolt: Single-pass Map lookup and initialization to avoid redundant .has() and .get() calls.
      let badgeGroup = summaryMap.get(badgeCode);
      if (!badgeGroup) {
        badgeGroup = {
          badge: badgeCode,
          yearsMap: new Map<number, BudgetByYear>(),
        };
        summaryMap.set(badgeCode, badgeGroup);
      }
      let yearGroup = badgeGroup.yearsMap.get(year);

      if (!yearGroup) {
        yearGroup = {
          year,
          incomes: ZERO_DECIMAL,
          expenses: ZERO_DECIMAL,
          utility: ZERO_DECIMAL,
          badge,
        };
        badgeGroup.yearsMap.set(year, yearGroup);
      }

      // Sumar según signo
      if (yearlyAmount.gte(0)) {
        yearGroup.incomes = yearGroup.incomes.add(yearlyAmount);
      } else {
        yearGroup.expenses = yearGroup.expenses.add(yearlyAmount);
      }

      // Calcular utilidad
      yearGroup.utility = yearGroup.incomes.add(yearGroup.expenses);
    }

    // Convert the Map to the desired response format and sort years
    const result: BudgetSummaryByBadge[] = Array.from(summaryMap.values()).map(
      (b) => ({
        badge: b.badge,
        years: Array.from(b.yearsMap.values()).sort((a, b) => b.year - a.year),
      })
    );

    return result;
  }
}
