import { FastifyRequest, FastifyReply } from "fastify";

import { formatErrorMessage } from "@lib";

import { BudgetUseCase } from "packages/budget/application/budget.use-case";
import { BudgetPrismaRepository } from "packages/budget/infrastructure/budget.repository";
import { CreateBudget, ParamsBudget } from "packages/budget/domain/budget";
import { Prisma } from "@prisma/client";
import { fxService } from "packages/fx/application/fx.service";
import { isPeriodClosed } from "packages/budget/application/budget-consolidation.service";
import prisma from "packages/shared/settings/prisma.client";

const budgetRepository = new BudgetPrismaRepository();
const budgetUseCase = new BudgetUseCase(budgetRepository);

export class BudgetController {
  getAllBudgets = async (request: FastifyRequest, _reply: FastifyReply) => {
    const params = request.query as ParamsBudget;
    return await budgetUseCase.listBudget({
      ...params,
      userId: request.user.id,
    });
  };

  getConsolidatedBudgets = async (
    request: FastifyRequest,
    reply: FastifyReply
  ) => {
    const params = request.query as ParamsBudget;
    const result = await budgetUseCase.getConsolidatedBudgets({
      ...params,
      userId: request.user.id,
    });
    if ("statusCode" in result) {
      return reply.status(Number(result.statusCode)).send(result);
    }
    return result;
  };

  addBudget = async (request: FastifyRequest, reply: FastifyReply) => {
    const dataBudget = request.body as CreateBudget;

    try {
      return budgetUseCase.addBudget({
        ...dataBudget,
        userId: request.user.id,
      });
    } catch (error: any) {
      const detail = formatErrorMessage(error);
      return reply.status(400).send({
        statusCode: 400,
        error: "Budget creation failed",
        message: detail,
      });
    }
  };

  updateBudget = async (request: FastifyRequest, reply: FastifyReply) => {
    const dataBudget = request.body as Partial<CreateBudget>;
    const { id } = request.params as { id: string };

    try {
      return budgetUseCase.updateBudget(
        id,
        {
          ...dataBudget,
          userId: request.user.id,
        },
        request.user.id
      );
    } catch (error: any) {
      const detail = formatErrorMessage(error);
      return reply.status(400).send({
        statusCode: 400,
        error: "Budget update failed",
        message: detail,
      });
    }
  };

  detailBudget = async (request: FastifyRequest, _reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    return budgetUseCase.detailBudget(id, request.user.id);
  };

  deleteBudget = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    const result = await budgetUseCase.deleteBudget(id, request.user.id);
    if (result === null) {
      return reply.status(404).send({ message: "Budget not found" });
    }
    return result;
  };

  importBudgets = async (request: FastifyRequest, _reply: FastifyReply) => {
    return budgetUseCase.importBudgets(request.user.id);
  };

  listBudgetByYear = async (request: FastifyRequest, _reply: FastifyReply) => {
    const params = request.query as ParamsBudget;
    return budgetUseCase.listBudgetByYear({
      ...params,
      userId: request.user.id,
    });
  };

  getFxRate = async (request: FastifyRequest, reply: FastifyReply) => {
    const { fromBadgeId, toBadgeId, date } = request.query as {
      fromBadgeId: string;
      toBadgeId?: string;
      date?: string;
    };

    const [fromBadge, resolvedToBadge] = await Promise.all([
      prisma.badge.findUnique({
        where: { id: fromBadgeId },
        select: { id: true, code: true },
      }),
      toBadgeId
        ? prisma.badge.findUnique({
            where: { id: toBadgeId },
            select: { id: true, code: true },
          })
        : fxService.resolveUserBaseBadge(request.user.id),
    ]);

    if (!fromBadge || !resolvedToBadge) {
      return reply.status(404).send({
        statusCode: 404,
        error: "Not Found",
        message: "Currency badge not found",
      });
    }

    const parsedDate = date ? new Date(date) : new Date();
    const targetDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
    const fx = await fxService.getRate(fromBadge.id, resolvedToBadge.id, targetDate);

    return {
      fromBadgeId: fromBadge.id,
      toBadgeId: resolvedToBadge.id,
      fromCode: fromBadge.code,
      toCode: resolvedToBadge.code,
      rate: fx ? Number(fx.rate.toDecimalPlaces(8).toString()) : null,
      fxRateAt: fx ? fx.fxRateAt.toISOString() : null,
      source: fx ? fx.source : null,
      isEstimated: fx ? fx.isEstimated : true,
    };
  };

  syncFx = async (request: FastifyRequest, reply: FastifyReply) => {
    const {
      year,
      month = null,
      badgeId,
      rate,
    } = request.body as {
      year: number;
      month?: number | null;
      badgeId?: string;
      rate?: number;
    };

    const userId = request.user.id;
    const baseBadge = await fxService.resolveUserBaseBadge(userId);
    if (!baseBadge) {
      return reply.status(404).send({
        statusCode: 404,
        error: "Not Found",
        message: "Base currency badge not found",
      });
    }

    const startDate =
      month !== null
        ? new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0))
        : new Date(Date.UTC(year, 0, 1, 0, 0, 0, 0));
    const endDate =
      month !== null
        ? new Date(Date.UTC(year, month, 0, 23, 59, 59, 999))
        : new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999));

    const closed = isPeriodClosed(year, month, new Date());
    const asOfDate = closed
      ? new Date(Date.UTC(year, month !== null ? month : 12, 0))
      : new Date();

    const hasManualRate =
      typeof badgeId === "string" &&
      badgeId.length > 0 &&
      typeof rate === "number" &&
      Number.isFinite(rate) &&
      rate > 0;

    let manualResolution: {
      rate: Prisma.Decimal;
      fxRateAt: Date;
    } | null = null;

    if (hasManualRate && badgeId !== baseBadge.id) {
      const saved = await fxService.setManualRate(
        badgeId,
        baseBadge.id,
        rate,
        asOfDate
      );
      manualResolution = { rate: saved.rate, fxRateAt: saved.fxRateAt };
    }

    const [budgets, movements] = await Promise.all([
      prisma.budget.findMany({
        where: {
          userId,
          year,
          ...(badgeId ? { badgeId } : { badgeId: { not: baseBadge.id } }),
        },
        select: {
          id: true,
          badgeId: true,
          amount: true,
          baseBadgeId: true,
          amountBase: true,
          fxRateUsed: true,
          badge: { select: { code: true } },
        },
      }),
      prisma.movement.findMany({
        where: {
          userId,
          datePurchase: { gte: startDate, lte: endDate },
          ...(badgeId
            ? { account: { badgeId } }
            : { account: { badgeId: { not: baseBadge.id } } }),
        },
        select: {
          id: true,
          amount: true,
          baseBadgeId: true,
          amountBase: true,
          fxRateUsed: true,
          account: {
            select: {
              badgeId: true,
              badge: { select: { code: true } },
            },
          },
        },
      }),
    ]);

    const budgetsToUpdate = budgets.filter((b) => {
      if (b.badgeId === baseBadge.id) return false;
      if (hasManualRate) return true;
      return (
        b.baseBadgeId !== baseBadge.id ||
        b.amountBase === null ||
        b.fxRateUsed === null
      );
    });

    const movementsToUpdate = movements.filter((m) => {
      if (m.account.badgeId === baseBadge.id) return false;
      if (hasManualRate) return true;
      return (
        m.baseBadgeId !== baseBadge.id ||
        m.amountBase === null ||
        m.fxRateUsed === null
      );
    });

    const badgeCodeMap = new Map<string, string>();
    for (const b of budgetsToUpdate) {
      badgeCodeMap.set(b.badgeId, b.badge.code);
    }
    for (const m of movementsToUpdate) {
      badgeCodeMap.set(m.account.badgeId, m.account.badge.code);
    }

    const rateByBadge = new Map<
      string,
      { rate: Prisma.Decimal; fxRateAt: Date } | null
    >();
    const missingFxSet = new Set<string>();

    await Promise.all(
      Array.from(badgeCodeMap.entries()).map(async ([bId, code]) => {
        if (hasManualRate && badgeId === bId && manualResolution) {
          rateByBadge.set(bId, manualResolution);
          return;
        }
        const fx = await fxService.getRate(bId, baseBadge.id, asOfDate, {
          allowEstimatedFallback: true,
        });
        if (!fx) {
          rateByBadge.set(bId, null);
          missingFxSet.add(code);
          return;
        }
        rateByBadge.set(bId, { rate: fx.rate, fxRateAt: fx.fxRateAt });
      })
    );

    let updatedBudgets = 0;
    const budgetPromises = budgetsToUpdate
      .map((b) => {
        const fx = rateByBadge.get(b.badgeId);
        if (!fx) return null;
        updatedBudgets += 1;
        return prisma.budget.update({
          where: { id: b.id },
          data: {
            baseBadgeId: baseBadge.id,
            fxRateUsed: fx.rate,
            fxRateAt: fx.fxRateAt,
            amountBase: new Prisma.Decimal(b.amount)
              .mul(fx.rate)
              .toDecimalPlaces(2),
          },
        });
      })
      .filter((p): p is NonNullable<typeof p> => p !== null);

    let updatedMovements = 0;
    const movementPromises = movementsToUpdate
      .map((m) => {
        const fx = rateByBadge.get(m.account.badgeId);
        if (!fx) return null;
        updatedMovements += 1;
        return prisma.movement.update({
          where: { id: m.id },
          data: {
            baseBadgeId: baseBadge.id,
            fxRateUsed: fx.rate,
            fxRateAt: fx.fxRateAt,
            amountBase: new Prisma.Decimal(m.amount)
              .mul(fx.rate)
              .toDecimalPlaces(2),
          },
        });
      })
      .filter((p): p is NonNullable<typeof p> => p !== null);

    const BATCH_SIZE = 25;
    for (let i = 0; i < budgetPromises.length; i += BATCH_SIZE) {
      await Promise.all(budgetPromises.slice(i, i + BATCH_SIZE));
    }
    for (let i = 0; i < movementPromises.length; i += BATCH_SIZE) {
      await Promise.all(movementPromises.slice(i, i + BATCH_SIZE));
    }

    return {
      baseBadgeId: baseBadge.id,
      baseBadgeCode: baseBadge.code,
      updatedBudgets,
      updatedMovements,
      missingFxBadges: Array.from(missingFxSet),
    };
  };
}
