import { BudgetController } from "@controllers";
import {
  createBudgetDocumentation,
  deleteBudgetDocumentation,
  getBudgetDocumentation,
  updateBudgetDocumentation,
  listBudgetsDocumentation,
  getBudgetYearDocumentation,
  getConsolidatedBudgetsDocumentation,
  getBudgetFxRateDocumentation,
  syncBudgetFxDocumentation,
} from "src/documentation";
import { FastifyPluginAsync } from "fastify";

import { validateBudgetCreate, validateBudgetUpdate } from "packages/shared";

const budgetsRoutes: FastifyPluginAsync = async (fastify) => {
  const budgetController = new BudgetController();

  fastify.get(
    "/",
    {
      preHandler: [fastify.authenticate],
      schema: listBudgetsDocumentation,
    },
    budgetController.getAllBudgets
  );

  fastify.get(
    "/consolidated",
    {
      preHandler: [fastify.authenticate],
      schema: getConsolidatedBudgetsDocumentation,
    },
    budgetController.getConsolidatedBudgets
  );

  fastify.get(
    "/fx-rate",
    {
      preHandler: [fastify.authenticate],
      schema: getBudgetFxRateDocumentation,
    },
    budgetController.getFxRate
  );

  fastify.post(
    "/sync-fx",
    {
      preHandler: [fastify.authenticate],
      schema: syncBudgetFxDocumentation,
    },
    budgetController.syncFx
  );

  fastify.post(
    "/",
    {
      preHandler: [fastify.authenticate, validateBudgetCreate],
      schema: createBudgetDocumentation,
    },
    budgetController.addBudget
  );

  fastify.get(
    "/:id",
    {
      preHandler: [fastify.authenticate],
      schema: getBudgetDocumentation,
    },
    budgetController.detailBudget
  );

  fastify.put(
    "/:id",
    {
      preHandler: [fastify.authenticate, validateBudgetUpdate],
      schema: updateBudgetDocumentation,
    },
    budgetController.updateBudget
  );

  fastify.delete(
    "/:id",
    {
      preHandler: [fastify.authenticate],
      schema: deleteBudgetDocumentation,
    },
    budgetController.deleteBudget
  );

  fastify.post(
    "/import-budgets",
    {
      preHandler: [fastify.authenticate],
    },
    budgetController.importBudgets
  );
  fastify.get(
    "/list-year",
    {
      preHandler: [fastify.authenticate],
      schema: getBudgetYearDocumentation,
    },
    budgetController.listBudgetByYear
  );
};

export default budgetsRoutes;
