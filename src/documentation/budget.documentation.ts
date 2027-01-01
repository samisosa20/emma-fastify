import { FastifySchema } from "fastify/types/schema";
import { defaultSuccesResponse, SchemaDefault } from "./components/pagination";
import { errorDocumentation } from "./components/error";
import { getBody, getProperties } from "./components/realtions";

const budgetObjectSchema: SchemaDefault[] = [
  { name: "id", type: "string", body: false, private: false },
  { name: "year", type: "number", body: ["create", "update"], private: false },
  {
    name: "badgeId",
    type: "string",
    body: ["create", "update"],
    private: false,
  },
  {
    name: "amount",
    type: "number",
    body: ["create", "update"],
    private: false,
  },
  {
    name: "periodId",
    type: "string",
    body: ["create", "update"],
    private: false,
  },
  {
    name: "isConsolidated",
    type: "boolean",
    body: ["create", "update"],
    private: false,
  },
  {
    name: "baseBadgeId",
    type: ["string", "null"],
    body: false,
    private: false,
  },
  {
    name: "amountBase",
    type: ["number", "null"],
    body: false,
    private: false,
  },
  {
    name: "fxRateUsed",
    type: ["number", "null"],
    body: ["create", "update"],
    private: false,
  },
  {
    name: "fxRateAt",
    type: ["string", "null"],
    body: false,
    private: false,
  },
  {
    name: "categoryId",
    type: "string",
    body: ["create", "update"],
    private: false,
  },
  {
    name: "badge",
    type: "object",
    body: false,
    private: false,
    properties: {
      id: { type: "string" },
      name: { type: "string" },
      code: { type: "string" },
      symbol: { type: "string" },
      flag: { type: "string" },
    },
  },
  {
    name: "category",
    type: "object",
    body: false,
    private: false,
    properties: {
      id: { type: "string" },
      name: { type: "string" },
      color: { type: "string" },
      icon: { type: "string" },
    },
  },
  { name: "createdAt", type: "string", body: false, private: false },
  { name: "updatedAt", type: "string", body: false, private: false },
];

const comparativeBudgetObjectSchema: SchemaDefault[] = [
  { name: "year", type: "number", body: false, private: false },
  { name: "id", type: "string", body: false, private: false },
  { name: "planned", type: "number", body: false, private: false },
  { name: "executed", type: "number", body: false, private: false },
  { name: "difference", type: "number", body: false, private: false },
  { name: "isConsolidated", type: "boolean", body: false, private: false },
  { name: "baseBadgeId", type: ["string", "null"], body: false, private: false },
  { name: "amountBase", type: ["number", "null"], body: false, private: false },
  { name: "fxRateUsed", type: ["number", "null"], body: false, private: false },
  { name: "fxRateAt", type: ["string", "null"], body: false, private: false },
  {
    name: "badge",
    type: "object",
    body: false,
    private: false,
    properties: {
      id: { type: "string" },
      name: { type: "string" },
      code: { type: "string" },
      symbol: { type: "string" },
      flag: { type: "string" },
    },
  },
  {
    name: "category",
    type: "object",
    body: false,
    private: false,
    properties: {
      id: { type: "string" },
      name: { type: "string" },
      color: { type: "string" },
      icon: { type: "string" },
    },
  },
  {
    name: "period",
    type: "object",
    body: false,
    private: false,
    properties: {
      id: { type: "string" },
      name: { type: "string" },
    },
  },
];

const yearsObjectSchema: SchemaDefault[] = [
  { name: "year", type: "number", body: false, private: false },
  { name: "incomes", type: "number", body: false, private: false },
  { name: "expenses", type: "number", body: false, private: false },
  { name: "utility", type: "number", body: false, private: false },
  {
    name: "badge",
    type: "object",
    body: false,
    private: false,
    properties: {
      id: { type: "string" },
      name: { type: "string" },
      code: { type: "string" },
      symbol: { type: "string" },
      flag: { type: "string" },
    },
  },
];

const budgetYearObjectSchema: SchemaDefault[] = [
  {
    name: "years",
    type: "array",
    body: false,
    private: false,
    items: {
      type: "object",
      properties: getProperties(yearsObjectSchema),
    },
  },
  { name: "badge", type: "string", body: false, private: false },
];

const budgetResponseSchema = defaultSuccesResponse(budgetObjectSchema);
const budgetYearResponseSchema = defaultSuccesResponse(budgetYearObjectSchema);
const comparativeBudgetResponseSchema = defaultSuccesResponse(
  comparativeBudgetObjectSchema
);

export const createBudgetDocumentation: FastifySchema = {
  description: "Crear un nuevo presupuesto",
  tags: ["Budget"],
  body: getBody(budgetObjectSchema, "create"),
  response: {
    200: budgetResponseSchema,
    ...errorDocumentation,
  },
};

export const listBudgetsDocumentation: FastifySchema = {
  description: "Listar todos los presupuestos con paginación",
  tags: ["Budget"],
  querystring: {
    type: "object",
    properties: {
      year: {
        type: "number",
        description: "Año del presupuesto",
      },
      badgeId: {
        type: "string",
        description: "id de la moneda",
      },
    },
  },
  response: {
    200: {
      type: "array",
      items: comparativeBudgetResponseSchema,
    },
    ...errorDocumentation,
  },
};

export const getBudgetDocumentation: FastifySchema = {
  description: "Obtener detalles de un presupuesto por ID",
  tags: ["Budget"],
  params: {
    type: "object",
    required: ["id"],
    properties: {
      id: { type: "string", description: "ID del Presupuesto" },
    },
  },
  response: {
    200: budgetResponseSchema,
    ...errorDocumentation,
  },
};

export const updateBudgetDocumentation: FastifySchema = {
  description: "Actualizar un presupuesto existente por ID",
  tags: ["Budget"],
  params: {
    type: "object",
    required: ["id"],
    properties: {
      id: { type: "string", description: "ID del Presupuesto" },
    },
  },
  body: getBody(budgetObjectSchema, "update"),
  response: {
    200: budgetResponseSchema,
    ...errorDocumentation,
  },
};

export const deleteBudgetDocumentation: FastifySchema = {
  description: "Eliminar un presupuesto por ID",
  tags: ["Budget"],
  params: {
    type: "object",
    required: ["id"],
    properties: {
      id: { type: "string", description: "ID del Presupuesto" },
    },
  },
  response: {
    200: budgetResponseSchema,
    ...errorDocumentation,
  },
};

export const getBudgetYearDocumentation: FastifySchema = {
  description: "Obtener el listado por años de los presupuestos",
  tags: ["Budget"],
  querystring: {
    type: "object",
    properties: {
      year: {
        type: "number",
        description: "Año del presupuesto (opcional)",
      },
    },
  },
  response: {
    200: {
      type: "array",
      items: budgetYearResponseSchema,
    },
    ...errorDocumentation,
  },
};

const badgeRefSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    code: { type: "string" },
    name: { type: "string" },
    symbol: { type: ["string", "null"] },
    flag: { type: ["string", "null"] },
  },
  required: ["id", "code", "name"],
};

const fxMetadataSchema = {
  type: "object",
  properties: {
    rateType: { type: "string", enum: ["historical", "locked", "estimated"] },
    isClosedPeriod: { type: "boolean" },
    asOfDate: { type: "string" },
    tolerancePct: { type: "number" },
    missingFxBadges: { type: "array", items: { type: "string" } },
  },
  required: ["rateType", "isClosedPeriod", "asOfDate", "tolerancePct", "missingFxBadges"],
};

export const getConsolidatedBudgetsDocumentation: FastifySchema = {
  description: "Obtener presupuestos consolidados en divisa base y bolsas aisladas",
  tags: ["Budget"],
  querystring: {
    type: "object",
    properties: {
      year: { type: "integer", description: "Año a consultar" },
      month: { type: "integer", minimum: 1, maximum: 12, description: "Mes a consultar (opcional)" },
      fxTolerancePct: { type: "number", minimum: 0, maximum: 50, description: "Tolerancia FX en % (default 2)" },
      includeIsolated: { type: "boolean", description: "Incluir presupuestos con isConsolidated=false" },
    },
  },
  response: {
    200: {
      type: "object",
      properties: {
        baseBadgeId: { type: "string" },
        baseBadge: badgeRefSchema,
        year: { type: "integer" },
        month: { type: ["integer", "null"] },
        periodMode: { type: "string", enum: ["monthly", "yearly"] },
        isClosedPeriod: { type: "boolean" },
        fxTolerancePct: { type: "number" },
        summary: {
          type: "object",
          properties: {
            totalPlannedExpensesBase: { type: "number" },
            totalSpentExpensesBase: { type: "number" },
            totalPlannedIncomesBase: { type: "number" },
            totalEarnedIncomesBase: { type: "number" },
            netPlannedBase: { type: "number" },
            netActualBase: { type: "number" },
            expenseExecutionPct: { type: "number" },
            status: { type: "string", enum: ["ok", "warning", "within_fx_tolerance", "exceeded"] },
          },
        },
        consolidated: {
          type: "array",
          items: {
            type: "object",
            properties: {
              key: { type: "string" },
              budgetIds: { type: "array", items: { type: "string" } },
              year: { type: "integer" },
              month: { type: ["integer", "null"] },
              categoryId: { type: "string" },
              periodId: { type: "string" },
              category: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  name: { type: "string" },
                  color: { type: "string" },
                  icon: { type: ["string", "null"] },
                },
              },
              period: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  name: { type: "string" },
                },
              },
              baseBadgeId: { type: "string" },
              baseBadge: badgeRefSchema,
              isConsolidated: { type: "boolean" },
              type: { type: "string", enum: ["expense", "income"] },
              consolidatedBudgetBase: { type: "number" },
              consolidatedSpentBase: { type: "number" },
              differenceBase: { type: "number" },
              percentage: { type: "number" },
              status: { type: "string", enum: ["ok", "warning", "within_fx_tolerance", "exceeded"] },
              breakdownByBadge: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    budgetId: { type: ["string", "null"] },
                    badgeId: { type: "string" },
                    badgeCode: { type: "string" },
                    badgeSymbol: { type: ["string", "null"] },
                    badgeFlag: { type: ["string", "null"] },
                    plannedOriginal: { type: "number" },
                    spentOriginal: { type: "number" },
                    plannedBase: { type: "number" },
                    spentBase: { type: "number" },
                    fxRateUsed: { type: ["number", "null"] },
                    fxRateAt: { type: ["string", "null"] },
                    isEstimated: { type: "boolean" },
                  },
                },
              },
              fxMetadata: fxMetadataSchema,
            },
          },
        },
        isolated: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              year: { type: "integer" },
              month: { type: ["integer", "null"] },
              categoryId: { type: "string" },
              periodId: { type: "string" },
              category: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  name: { type: "string" },
                  color: { type: "string" },
                  icon: { type: ["string", "null"] },
                },
              },
              period: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  name: { type: "string" },
                },
              },
              badgeId: { type: "string" },
              badge: badgeRefSchema,
              baseBadgeId: { type: "string" },
              isConsolidated: { type: "boolean" },
              type: { type: "string", enum: ["expense", "income"] },
              plannedOriginal: { type: "number" },
              spentOriginal: { type: "number" },
              differenceOriginal: { type: "number" },
              plannedBase: { type: ["number", "null"] },
              spentBase: { type: ["number", "null"] },
              fxRateUsed: { type: ["number", "null"] },
              fxRateAt: { type: ["string", "null"] },
              percentage: { type: "number" },
              status: { type: "string", enum: ["ok", "warning", "within_fx_tolerance", "exceeded"] },
            },
          },
        },
        fxMetadata: fxMetadataSchema,
      },
    },
    ...errorDocumentation,
  },
};

export const getBudgetFxRateDocumentation: FastifySchema = {
  description:
    "Consultar automáticamente la tasa FX entre una moneda de presupuesto y la divisa base del usuario",
  tags: ["Budget"],
  querystring: {
    type: "object",
    required: ["fromBadgeId"],
    properties: {
      fromBadgeId: { type: "string", description: "ID de la divisa origen" },
      toBadgeId: {
        type: "string",
        description: "ID de la divisa destino (opcional, default divisa base del usuario o USD)",
      },
      date: {
        type: "string",
        description: "Fecha opcional ISO (YYYY-MM-DD) para consulta histórica",
      },
    },
  },
  response: {
    200: {
      type: "object",
      properties: {
        fromBadgeId: { type: "string" },
        toBadgeId: { type: "string" },
        fromCode: { type: "string" },
        toCode: { type: "string" },
        rate: { type: ["number", "null"] },
        fxRateAt: { type: ["string", "null"] },
        source: { type: ["string", "null"] },
        isEstimated: { type: "boolean" },
      },
      required: [
        "fromBadgeId",
        "toBadgeId",
        "fromCode",
        "toCode",
        "rate",
        "fxRateAt",
        "source",
        "isEstimated",
      ],
    },
    ...errorDocumentation,
  },
};

export const syncBudgetFxDocumentation: FastifySchema = {
  description:
    "Sincronizar o definir manualmente las tasas FX de presupuestos y movimientos de un periodo hacia la divisa base del usuario",
  tags: ["Budget"],
  body: {
    type: "object",
    required: ["year"],
    properties: {
      year: { type: "integer", description: "Año del periodo" },
      month: {
        type: ["integer", "null"],
        minimum: 1,
        maximum: 12,
        description: "Mes del periodo (opcional; null para anual)",
      },
      badgeId: {
        type: "string",
        description: "ID de divisa específica a sincronizar o ajustar (opcional)",
      },
      rate: {
        type: "number",
        exclusiveMinimum: 0,
        description: "Tasa manual hacia la divisa base (requiere badgeId)",
      },
    },
  },
  response: {
    200: {
      type: "object",
      properties: {
        baseBadgeId: { type: "string" },
        baseBadgeCode: { type: "string" },
        updatedBudgets: { type: "integer" },
        updatedMovements: { type: "integer" },
        missingFxBadges: { type: "array", items: { type: "string" } },
      },
      required: [
        "baseBadgeId",
        "baseBadgeCode",
        "updatedBudgets",
        "updatedMovements",
        "missingFxBadges",
      ],
    },
    ...errorDocumentation,
  },
};
