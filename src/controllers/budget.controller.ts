import { FastifyRequest, FastifyReply } from "fastify";

import { formatErrorMessage } from "@lib";

import { BudgetUseCase } from "packages/budget/application/budget.use-case";
import { BudgetPrismaRepository } from "packages/budget/infrastructure/budget.repository";
import { CreateBudget, ParamsBudget } from "packages/budget/domain/budget";
import { fxService } from "packages/fx/application/fx.service";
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
}
