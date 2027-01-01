import { Event, CreateEvent, EventWithBalances } from "../domain/event";
import { IEventRepository } from "../domain/interfaces/event.interfaces";

import prisma from "packages/shared/settings/prisma.client";
import { CommonParamsPaginate, Paginate, ErrorMessage } from "packages/shared";
import { APIResponse } from "packages/badge/infrastructure/badge.repository";
import { Prisma } from "@prisma/client";
import { fxService } from "packages/fx/application/fx.service";
import {
  EventConsolidatedSummary,
  EventFxRateLookupValue,
  EventMovementInput,
  consolidateEventMovements,
  formatEventDateKey,
} from "../application/event-consolidation.service";

const ZERO_DECIMAL = new Prisma.Decimal(0); // ⚡ Bolt: Global constant to avoid redundant object allocations

type APIEventResponse = {
  name: string;
  end_event: string;
  created_at: string;
  updated_at: string;
};

export class EventPrismaRepository implements IEventRepository {
  public async addEvent(data: CreateEvent): Promise<Event | ErrorMessage> {
    try {
      const newEvent = await prisma.event.create({
        data: {
          name: data.name,
          type: data.type,
          userId: data.userId,
          endEvent: new Date(data.endEvent),
        },
      });
      return newEvent;
    } catch (error: any) {
      throw Object.assign(new Error("Validation Error"), {
        statusCode: 400,
        error: "Bad Request",
        message: `${error?.code} ${error?.meta?.field_name}`,
      });
    }
  }

  public async listEvent(
    params: CommonParamsPaginate
  ): Promise<{ content: EventWithBalances[]; meta: Paginate }> {
    const { size, page: pageParam, userId } = params;

    if (!userId) {
      throw Object.assign(new Error("User ID is required"), {
        statusCode: 400,
        error: "Bad Request",
        message: "User ID is required to list events",
      });
    }

    const shouldPaginate = pageParam && Number(pageParam) > 0;

    let rawContent: Event[];
    let metaResult: Paginate;

    const where = {
      ...(userId && { userId }),
    };

    if (shouldPaginate) {
      const currentPage = Number(pageParam);
      const effectiveSize = size && Number(size) > 0 ? Number(size) : 10;

      // ⚡ Bolt: Initial fetch of paginated events without movements to avoid O(N*M) data bloat.
      const [content, metaFromPrisma] = await prisma.event
        .paginate({
          where,
          orderBy: {
            endEvent: "desc",
          },
        })
        .withPages({
          limit: effectiveSize,
          page: currentPage,
        });

      rawContent = content as Event[];
      metaResult = metaFromPrisma;
    } else {
      rawContent = (await prisma.event.findMany({
        where,
        orderBy: {
          endEvent: "desc",
        },
      })) as Event[];

      const totalCount = rawContent.length;
      const meta: Paginate = {
        isFirstPage: totalCount > 0,
        isLastPage: totalCount > 0,
        currentPage: totalCount > 0 ? 1 : 0,
        previousPage: null,
        nextPage: null,
        pageCount: totalCount > 0 ? 1 : 0,
        totalCount: totalCount,
      };

      metaResult = meta;
    }

    if (rawContent.length === 0) {
      return { content: [], meta: metaResult };
    }

    const eventIds = rawContent.map((event) => event.id);

    // ⚡ Bolt: Fetch raw movement fields for both native balances and FX snapshot consolidation
    // in parallel with user accounts and base badge resolution.
    const [eventMovements, userAccounts, baseBadge] = await Promise.all([
      prisma.movement.findMany({
        where: {
          eventId: { in: eventIds },
          userId,
        },
        select: {
          eventId: true,
          accountId: true,
          amount: true,
          baseBadgeId: true,
          amountBase: true,
          fxRateUsed: true,
          datePurchase: true,
        },
      }),
      prisma.account.findMany({
        where: { userId },
        select: {
          id: true,
          badge: {
            select: {
              id: true,
              code: true,
              flag: true,
              symbol: true,
            },
          },
        },
      }),
      fxService.resolveUserBaseBadge(userId),
    ]);

    // ⚡ Bolt: Build a Map for O(1) account -> badge info lookup using an indexed loop.
    const accountBadgeMap = new Map<
      string,
      { id: string; code: string; flag: string; symbol: string }
    >();
    for (let i = 0; i < userAccounts.length; i++) {
      const acc = userAccounts[i];
      accountBadgeMap.set(acc.id, {
        id: acc.badge.id,
        code: acc.badge.code,
        flag: String(acc.badge.flag),
        symbol: String(acc.badge.symbol),
      });
    }

    // Native balances per event (eventId -> badgeCode -> balance data)
    const eventBalancesMap = new Map<
      string,
      Map<string, { code: string; symbol: string; flag: string; balance: Prisma.Decimal }>
    >();
    // Movements grouped per event for FX consolidation
    const eventMovInputsMap = new Map<string, EventMovementInput[]>();
    // Unique FX lookups required (key -> { badgeId, date })
    const neededFxLookups = new Map<string, { badgeId: string; date: Date }>();

    for (let i = 0; i < eventMovements.length; i++) {
      const mov = eventMovements[i];
      const eventId = mov.eventId;
      if (!eventId) continue;

      const badgeInfo = accountBadgeMap.get(mov.accountId);
      if (!badgeInfo) continue;

      // Native balance accumulation
      let badgeBalances = eventBalancesMap.get(eventId);
      if (!badgeBalances) {
        badgeBalances = new Map();
        eventBalancesMap.set(eventId, badgeBalances);
      }

      const badgeCode = badgeInfo.code;
      let currentBalance = badgeBalances.get(badgeCode);
      if (!currentBalance) {
        currentBalance = {
          code: badgeInfo.code,
          symbol: badgeInfo.symbol,
          flag: badgeInfo.flag,
          balance: ZERO_DECIMAL,
        };
        badgeBalances.set(badgeCode, currentBalance);
      }
      currentBalance.balance = currentBalance.balance.add(
        (mov.amount as unknown as Prisma.Decimal) || ZERO_DECIMAL
      );

      // Prepare input for consolidation
      const dateKey = formatEventDateKey(mov.datePurchase);
      const amountNum = Number(mov.amount ?? 0);
      const amountBaseNum =
        mov.amountBase !== null && mov.amountBase !== undefined
          ? Number(mov.amountBase)
          : null;
      const fxRateUsedNum =
        mov.fxRateUsed !== null && mov.fxRateUsed !== undefined
          ? Number(mov.fxRateUsed)
          : null;

      let movInputs = eventMovInputsMap.get(eventId);
      if (!movInputs) {
        movInputs = [];
        eventMovInputsMap.set(eventId, movInputs);
      }

      movInputs.push({
        amount: amountNum,
        badgeId: badgeInfo.id,
        badgeCode: badgeInfo.code,
        badgeFlag: badgeInfo.flag,
        badgeSymbol: badgeInfo.symbol,
        baseBadgeId: mov.baseBadgeId ?? null,
        amountBase: amountBaseNum,
        fxRateUsed: fxRateUsedNum,
        dateKey,
      });

      if (
        baseBadge &&
        badgeInfo.id !== baseBadge.id &&
        !(mov.baseBadgeId === baseBadge.id && amountBaseNum !== null)
      ) {
        const fxKey = `${badgeInfo.id}:${dateKey}`;
        if (!neededFxLookups.has(fxKey)) {
          neededFxLookups.set(fxKey, {
            badgeId: badgeInfo.id,
            date: mov.datePurchase,
          });
        }
      }
    }

    const rateLookup = new Map<string, EventFxRateLookupValue | null>();
    if (baseBadge && neededFxLookups.size > 0) {
      await Promise.all(
        Array.from(neededFxLookups.entries()).map(
          async ([fxKey, { badgeId, date }]) => {
            const res = await fxService.getRate(badgeId, baseBadge.id, date, {
              allowEstimatedFallback: true,
            });
            rateLookup.set(
              fxKey,
              res
                ? { rate: res.rate.toNumber(), isEstimated: res.isEstimated }
                : null
            );
          }
        )
      );
    }

    // Assemble final response with both native balances and base-currency consolidated summary
    const contentWithBalances: EventWithBalances[] = new Array(rawContent.length);
    for (let i = 0; i < rawContent.length; i++) {
      const event = rawContent[i];
      const badgeBalancesMap = eventBalancesMap.get(event.id);
      const balances = badgeBalancesMap
        ? Array.from(badgeBalancesMap.values()).map((b) => ({
            code: b.code,
            symbol: b.symbol,
            flag: b.flag,
            balance: parseFloat(b.balance.toFixed(2)),
          }))
        : [];

      let consolidated: EventConsolidatedSummary | null = null;
      if (baseBadge) {
        const result = consolidateEventMovements({
          movements: eventMovInputsMap.get(event.id) || [],
          baseBadge,
          rateLookup,
        });
        consolidated = {
          baseBadge: result.baseBadge,
          totalExpensesBase: result.totalExpensesBase,
          totalIncomesBase: result.totalIncomesBase,
          netBalanceBase: result.netBalanceBase,
          missingFxBadges: result.missingFxBadges,
          hasEstimatedRates: result.hasEstimatedRates,
        };
      }

      contentWithBalances[i] = { ...event, balances, consolidated };
    }

    return {
      content: contentWithBalances,
      meta: metaResult,
    };
  }

  public async updateEvent(
    id: string,
    userId: string,
    data: Partial<CreateEvent>
  ): Promise<Event | ErrorMessage> {
    try {
      const event = await prisma.event.findFirst({
        where: { id, userId },
      });

      if (!event) {
        throw Object.assign(new Error("Event not found"), {
          statusCode: 404,
          error: "Not Found",
          message: "Event not found or you don't have permission to update it",
        });
      }

      const updatedEvent = await prisma.event.update({
        where: {
          id,
        },
        data: {
          name: data.name,
          type: data.type,
          ...(data.endEvent && { endEvent: new Date(data.endEvent) }),
        },
      });
      return updatedEvent;
    } catch (error: any) {
      throw Object.assign(new Error("Validation Error"), {
        statusCode: 400,
        error: "Bad Request",
        message: `${error?.code} ${error?.meta?.field_name}`,
      });
    }
  }

  public async detailEvent(id: string, userId: string): Promise<any | null> {
    try {
      const [event, baseBadge] = await Promise.all([
        prisma.event.findFirst({
          where: { id, userId },
          include: {
            movements: {
              select: {
                amount: true,
                description: true,
                datePurchase: true,
                baseBadgeId: true,
                amountBase: true,
                fxRateUsed: true,
                fxRateAt: true,
                account: {
                  select: {
                    name: true,
                    badge: {
                      select: {
                        id: true,
                        code: true,
                        flag: true,
                        symbol: true,
                      },
                    },
                  },
                },
                category: {
                  select: {
                    id: true,
                    name: true,
                    color: true,
                    icon: true,
                  },
                },
              },
            },
          },
        }),
        fxService.resolveUserBaseBadge(userId),
      ]);

      if (!event) {
        return null;
      }

      const { movements, ...restOfEvent } = event;

      if (!movements || movements.length === 0) {
        return {
          ...restOfEvent,
          categories: [],
          movements: [],
          consolidated: baseBadge
            ? {
                baseBadge,
                totalExpensesBase: 0,
                totalIncomesBase: 0,
                netBalanceBase: 0,
                categories: [],
                breakdownByBadge: [],
                missingFxBadges: [],
                hasEstimatedRates: false,
              }
            : null,
        };
      }
      // ⚡ Bolt: Optimize in-memory movement grouping by reducing redundant Map lookups,
      // hoisting nested property access, and using a more efficient single-pass transformation.
      const groupedByBadge = new Map<
        string,
        {
          symbol: string;
          flag: string;
          total_amount: Prisma.Decimal;
          categories: Map<
            string,
            {
              id: string;
              name: string;
              color: string | null;
              icon: string | null;
              amount: Prisma.Decimal;
            }
          >;
        }
      >();

      const movInputs: EventMovementInput[] = [];
      const neededFxLookups = new Map<string, { badgeId: string; date: Date }>();

      for (let i = 0; i < movements.length; i++) {
        const movement = movements[i];
        const badgeInfo = movement.account?.badge;
        const badgeCode = badgeInfo?.code;
        const movCategory = movement.category;
        const categoryName = movCategory?.name;

        if (badgeCode && categoryName) {
          let badgeGroup = groupedByBadge.get(badgeCode);
          if (!badgeGroup) {
            badgeGroup = {
              symbol: String(badgeInfo.symbol ?? ""),
              flag: String(badgeInfo.flag ?? ""),
              total_amount: ZERO_DECIMAL,
              categories: new Map(),
            };
            groupedByBadge.set(badgeCode, badgeGroup);
          }

          const amount = (movement.amount as unknown as Prisma.Decimal) || ZERO_DECIMAL;
          badgeGroup.total_amount = badgeGroup.total_amount.add(amount);

          const categoryId = movCategory.id;
          if (categoryId) {
            let catData = badgeGroup.categories.get(categoryId);
            if (!catData) {
              catData = {
                id: categoryId,
                name: categoryName,
                color: movCategory.color,
                icon: movCategory.icon,
                amount: ZERO_DECIMAL,
              };
              badgeGroup.categories.set(categoryId, catData);
            }
            catData.amount = catData.amount.add(amount);
          }
        }

        if (badgeInfo?.id && badgeCode) {
          const dateKey = formatEventDateKey(movement.datePurchase);
          const amountBaseNum =
            movement.amountBase !== null && movement.amountBase !== undefined
              ? Number(movement.amountBase)
              : null;
          const fxRateUsedNum =
            movement.fxRateUsed !== null && movement.fxRateUsed !== undefined
              ? Number(movement.fxRateUsed)
              : null;

          movInputs.push({
            amount: Number(movement.amount ?? 0),
            badgeId: badgeInfo.id,
            badgeCode,
            badgeFlag: String(badgeInfo.flag ?? ""),
            badgeSymbol: String(badgeInfo.symbol ?? ""),
            baseBadgeId: movement.baseBadgeId ?? null,
            amountBase: amountBaseNum,
            fxRateUsed: fxRateUsedNum,
            dateKey,
            category: movCategory
              ? {
                  id: movCategory.id,
                  name: movCategory.name,
                  color: movCategory.color,
                  icon: movCategory.icon,
                }
              : null,
          });

          if (
            baseBadge &&
            badgeInfo.id !== baseBadge.id &&
            !(movement.baseBadgeId === baseBadge.id && amountBaseNum !== null)
          ) {
            const fxKey = `${badgeInfo.id}:${dateKey}`;
            if (!neededFxLookups.has(fxKey)) {
              neededFxLookups.set(fxKey, {
                badgeId: badgeInfo.id,
                date: movement.datePurchase,
              });
            }
          }
        }
      }

      const categories = [];
      for (const [badgeCode, data] of groupedByBadge) {
        const categoriesList = [];
        const totalAmount = data.total_amount;
        const isTotalZero = totalAmount.isZero();

        for (const cat of data.categories.values()) {
          categoriesList.push({
            id: cat.id,
            name: cat.name,
            color: cat.color,
            icon: cat.icon,
            amount: cat.amount.toNumber(),
            percentage: isTotalZero
              ? 0
              : cat.amount
                  .div(totalAmount)
                  .mul(100)
                  .toDecimalPlaces(2)
                  .toNumber(),
          });
        }

        categories.push({
          code: badgeCode,
          flag: data.flag,
          symbol: data.symbol,
          categories: categoriesList,
        });
      }

      const rateLookup = new Map<string, EventFxRateLookupValue | null>();
      if (baseBadge && neededFxLookups.size > 0) {
        await Promise.all(
          Array.from(neededFxLookups.entries()).map(
            async ([fxKey, { badgeId, date }]) => {
              const res = await fxService.getRate(badgeId, baseBadge.id, date, {
                allowEstimatedFallback: true,
              });
              rateLookup.set(
                fxKey,
                res
                  ? { rate: res.rate.toNumber(), isEstimated: res.isEstimated }
                  : null
              );
            }
          )
        );
      }

      const consolidated = baseBadge
        ? consolidateEventMovements({
            movements: movInputs,
            baseBadge,
            rateLookup,
          })
        : null;

      return { ...restOfEvent, categories, movements, consolidated };
    } catch (error: any) {
      throw Object.assign(new Error("Validation Error"), {
        statusCode: 400,
        error: "Bad Request",
        message: `${error?.code} ${error?.meta?.field_name}`,
      });
    }
  }

  public async deleteEvent(id: string, userId: string): Promise<Event | null> {
    const event = await prisma.event.findFirst({
      where: { id, userId },
    });
    if (!event) {
      return null;
    }
    return await prisma.event.delete({
      where: { id },
    });
  }

  public async importEvents(userId: string): Promise<{
    eventCount: number;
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
          message: "API_PROD, API_EMAIL, API_PASSWORD, or userId are not set.",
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
        console.error(
          `API login failed: ${loginResponse.status} ${loginResponse.statusText}`,
          errorText
        );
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

      // 2. Obtener los eventos de la API externa
      const eventsResponse = await fetch(`${apiProd}/events`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(5000), // Security: Prevent hanging process
      });

      if (!eventsResponse.ok) {
        const errorText = await eventsResponse.text();
        throw Object.assign(
          new Error(`API events fetch failed: ${eventsResponse.statusText}`),
          {
            statusCode: eventsResponse.status,
            error: "API Error",
            message: `Failed to fetch events from API: ${
              eventsResponse.status
            } ${eventsResponse.statusText}. ${errorText || ""}`.trim(),
          }
        );
      }

      const rawApiResponse: APIEventResponse[] = await eventsResponse.json();
      const oldEvents = rawApiResponse;

      const eventsToCreate = oldEvents.map((event) => {
        return {
          name: event.name,
          type: null,
          endEvent: new Date(event.end_event),
          userId: userId,
          createdAt: new Date(event.created_at),
          updatedAt: new Date(event.updated_at),
        } as CreateEvent;
      });

      // 4. Insertar los eventos en la base de datos
      const result = await prisma.event.createMany({
        data: eventsToCreate,
        skipDuplicates: true,
      });

      return {
        eventCount: result.count,
      };
    } catch (error: unknown) {
      console.error("Error importing events:", error);
      throw error; // Re-lanzar el error para que sea manejado por el controlador
    }
  }
}
