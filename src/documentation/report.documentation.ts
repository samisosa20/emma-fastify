import { FastifySchema } from "fastify/types/schema";
import { defaultSuccesResponse, SchemaDefault } from "./components/pagination";
import { errorDocumentation } from "./components/error";
import { getProperties } from "./components/realtions";

export const reportObjectSchema: SchemaDefault[] = [
  { name: "categoryId", type: "string", body: false, private: false },
  { name: "category", type: "string", body: false, private: false },
  { name: "amount", type: "number", body: false, private: false },
  { name: "participation", type: "number", body: false, private: false },
  { name: "color", type: "string", body: false, private: false },
  { name: "icon", type: "string", body: false, private: false },
  { name: "symbol", type: "string", body: false, private: false },
  { name: "flag", type: "string", body: false, private: false },
];

export const generalReportBalanceObjectSchema: SchemaDefault[] = [
  { name: "code", type: "string", body: false, private: false },
  { name: "symbol", type: "string", body: false, private: false },
  { name: "flag", type: "string", body: false, private: false },
  { name: "amount", type: "number", body: false, private: false },
];

export const accountReportBalanceObjectSchema: SchemaDefault[] = [
  { name: "code", type: "string", body: false, private: false },
  { name: "symbol", type: "string", body: false, private: false },
  { name: "flag", type: "string", body: false, private: false },
  { name: "yearlyAmount", type: "number", body: false, private: false },
  { name: "monthlyAmount", type: "number", body: false, private: false },
  { name: "totalAmount", type: "number", body: false, private: false },
];

export const categoryReportStatsObjectSchema: SchemaDefault[] = [
  { name: "code", type: "string", body: false, private: false },
  { name: "symbol", type: "string", body: false, private: false },
  { name: "flag", type: "string", body: false, private: false },
  { name: "avgMonthlyIncome", type: "number", body: false, private: false },
  { name: "incomeLowerLimit", type: "number", body: false, private: false },
  { name: "incomeUpperLimit", type: "number", body: false, private: false },
  { name: "avgMonthlyExpense", type: "number", body: false, private: false },
  { name: "expenseLowerLimit", type: "number", body: false, private: false },
  { name: "expenseUpperLimit", type: "number", body: false, private: false },
];

export const historyBalanceObjectSchema: SchemaDefault[] = [
  { name: "code", type: "string", body: false, private: false },
  { name: "symbol", type: "string", body: false, private: false },
  { name: "flag", type: "string", body: false, private: false },
  { name: "date", type: "string", body: false, private: false },
  { name: "dailyAmount", type: "number", body: false, private: false },
  { name: "cumulativeBalance", type: "number", body: false, private: false },
];

export const historyReportObjectSchema: SchemaDefault[] = [
  {
    name: "current",
    type: "array",
    body: false,
    private: false,
    items: {
      type: "object",
      properties: getProperties(historyBalanceObjectSchema),
    },
  },
  {
    name: "lastYear",
    type: "array",
    body: false,
    private: false,
    items: {
      type: "object",
      properties: getProperties(historyBalanceObjectSchema),
    },
  },
  {
    name: "previousPeriod",
    type: "array",
    body: false,
    private: false,
    items: {
      type: "object",
      properties: getProperties(historyBalanceObjectSchema),
    },
  },
];

const reportResponseSchema = defaultSuccesResponse(reportObjectSchema);
const accountReportBalanceSchema = defaultSuccesResponse(
  accountReportBalanceObjectSchema
);
const generalReportBalanceSchema = defaultSuccesResponse(
  generalReportBalanceObjectSchema
);
const categoryReportStatsSchema = defaultSuccesResponse(
  categoryReportStatsObjectSchema
);
const historyReportSchema = defaultSuccesResponse(historyReportObjectSchema);

export const movementReportDocumentation: FastifySchema = {
  description: "Reporte de movimientos por periodo",
  tags: ["Report"],
  params: {
    type: "object",
    required: ["type", "period"],
    properties: {
      type: {
        type: "string",
        enum: ["income", "expensive"],
        description: "Tipo de reporte (income o expensive)",
      },
      period: {
        type: "string",
        enum: ["daily", "weekly", "monthly", "yearly"],
        description: "Periodo de reporte (daily, weekly, monthly, yearly)",
      },
    },
  },
  querystring: {
    type: "object",
    properties: {
      date: {
        type: "string",
        format: "date",
        description: "Fecha de inicio del período",
      },
      badgeId: {
        type: "string",
        description: "ID del badge para filtrar los movimientos",
      },
      year: {
        type: "integer",
        description: "Año para filtrar los movimientos",
      },
      month: {
        type: "integer",
        description: "Mes para filtrar los movimientos",
      },
      week: {
        type: "integer",
        description: "Semana para filtrar los movimientos",
      },
    },
  },
  response: {
    200: {
      type: "array",
      items: reportResponseSchema,
    },
    ...errorDocumentation,
  },
};
export const accountReportBalanceDocumentation: FastifySchema = {
  description: "Balance de una cuenta",
  tags: ["Report"],
  params: {
    type: "object",
    required: ["id"],
    properties: {
      id: {
        type: "string",
        description: "Id de la cuenta",
      },
    },
  },
  response: {
    200: accountReportBalanceSchema,
    ...errorDocumentation,
  },
};
export const generalReportBalanceDocumentation: FastifySchema = {
  description: "Balance general del usuario",
  tags: ["Report"],
  response: {
    200: {
      type: "array",
      items: generalReportBalanceSchema,
    },
    ...errorDocumentation,
  },
};
export const categoryReportDocumentation: FastifySchema = {
  description:
    "Reporte para obtener el promedio y los limites de una categoria",
  tags: ["Report"],
  params: {
    type: "object",
    required: ["id"],
    properties: {
      id: {
        type: "string",
        description: "Id de la category",
      },
    },
  },
  response: {
    200: {
      type: "array",
      items: categoryReportStatsSchema,
    },
    ...errorDocumentation,
  },
};
export const historyReportDocumentation: FastifySchema = {
  description: "Balance historico",
  tags: ["Report"],
  querystring: {
    type: "object",
    required: ["startDate", "endDate"],
    properties: {
      badgeId: {
        type: "string",
        description: "moneda",
      },
      startDate: {
        type: "string",
        description: "Fecha inicio",
      },
      endDate: {
        type: "string",
        description: "Fecha final",
      },
    },
  },
  response: {
    200: historyReportSchema,
    ...errorDocumentation,
  },
};

const distributionSummarySchema = {
  type: "object",
  properties: {
    targetPercentage: { type: "number" },
    targetAmount: { type: "number" },
    actualAmount: { type: "number" },
    actualPercentage: { type: "number" },
  },
  required: ["targetPercentage", "targetAmount", "actualAmount", "actualPercentage"],
};

export const incomeDistributionReportSchema = {
  type: "object",
  properties: {
    badgeId: { type: "string" },
    badgeCode: { type: "string" },
    badgeSymbol: { type: "string" },
    totalIncome: { type: "number" },
    totalExpenses: { type: "number" },
    fijos: distributionSummarySchema,
    personales: distributionSummarySchema,
    ahorros: distributionSummarySchema,
    categories: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          color: { type: "string" },
          icon: { type: ["string", "null"] },
          groupName: { type: "string" },
          ruleGroup: { type: "string" },
          amount: { type: "number" },
          participation: { type: "number" },
        },
        required: ["id", "name", "color", "groupName", "ruleGroup", "amount", "participation"],
      },
    },
  },
  required: [
    "badgeId",
    "badgeCode",
    "badgeSymbol",
    "totalIncome",
    "totalExpenses",
    "fijos",
    "personales",
    "ahorros",
    "categories"
  ],
};

export const incomeDistributionReportDocumentation: FastifySchema = {
  description: "Reporte de distribución de ingresos basado en la regla 50/30/20",
  tags: ["Report"],
  querystring: {
    type: "object",
    properties: {
      period: {
        type: "string",
        enum: ["monthly", "yearly"],
        description: "Periodo de análisis (monthly o yearly)",
      },
      badgeId: {
        type: "string",
        description: "Id de la divisa (insignia/badge). Si no se envía se usa la predeterminada del usuario.",
      },
      year: {
        type: "integer",
        description: "Año a filtrar.",
      },
      month: {
        type: "integer",
        description: "Mes a filtrar (1-12).",
      },
    },
  },
  response: {
    200: incomeDistributionReportSchema,
    ...errorDocumentation,
  },
};

const accountingBadgeRefSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    code: { type: "string" },
    name: { type: "string" },
    symbol: { type: ["string", "null"] },
    flag: { type: ["string", "null"] },
  },
  required: ["id", "code", "name", "symbol", "flag"],
};

const accountingFxRateInfoSchema = {
  type: "object",
  properties: {
    badgeId: { type: "string" },
    code: { type: "string" },
    rate: { type: "number" },
    isEstimated: { type: "boolean" },
  },
  required: ["badgeId", "code", "rate", "isEstimated"],
};

const accountingAccountLineSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    accountType: { type: "string" },
    badgeCode: { type: "string" },
    badgeSymbol: { type: ["string", "null"] },
    originalBalance: { type: "number" },
    balanceBase: { type: ["number", "null"] },
    fxRateUsed: { type: ["number", "null"] },
    isEstimated: { type: "boolean" },
  },
  required: [
    "id",
    "name",
    "accountType",
    "badgeCode",
    "badgeSymbol",
    "originalBalance",
    "balanceBase",
    "fxRateUsed",
    "isEstimated",
  ],
};

const accountingInvestmentLineSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    badgeCode: { type: "string" },
    badgeSymbol: { type: ["string", "null"] },
    valuationOriginal: { type: "number" },
    valuationBase: { type: ["number", "null"] },
    valuationDate: { type: ["string", "null"] },
    fxRateUsed: { type: ["number", "null"] },
    isEstimated: { type: "boolean" },
  },
  required: [
    "id",
    "name",
    "badgeCode",
    "badgeSymbol",
    "valuationOriginal",
    "valuationBase",
    "valuationDate",
    "fxRateUsed",
    "isEstimated",
  ],
};

const accountingHeritageLineSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    badgeCode: { type: "string" },
    badgeSymbol: { type: ["string", "null"] },
    comercialAmount: { type: "number" },
    legalAmount: { type: "number" },
    selectedAmountOriginal: { type: "number" },
    amountBase: { type: ["number", "null"] },
    fxRateUsed: { type: ["number", "null"] },
    isEstimated: { type: "boolean" },
  },
  required: [
    "id",
    "name",
    "badgeCode",
    "badgeSymbol",
    "comercialAmount",
    "legalAmount",
    "selectedAmountOriginal",
    "amountBase",
    "fxRateUsed",
    "isEstimated",
  ],
};

const accountingCategoryLineSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    groupName: { type: "string" },
    color: { type: "string" },
    icon: { type: ["string", "null"] },
    amountBase: { type: "number" },
    participation: { type: "number" },
  },
  required: ["id", "name", "groupName", "color", "icon", "amountBase", "participation"],
};

const accountingMonthlyLineSchema = {
  type: "object",
  properties: {
    month: { type: "integer" },
    label: { type: "string" },
    incomeBase: { type: "number" },
    fixedExpensesBase: { type: "number" },
    variableExpensesBase: { type: "number" },
    totalExpensesBase: { type: "number" },
    operatingResultBase: { type: "number" },
    savingsRate: { type: "number" },
  },
  required: [
    "month",
    "label",
    "incomeBase",
    "fixedExpensesBase",
    "variableExpensesBase",
    "totalExpensesBase",
    "operatingResultBase",
    "savingsRate",
  ],
};

export const accountingReportSchema = {
  type: "object",
  properties: {
    meta: {
      type: "object",
      properties: {
        year: { type: "integer" },
        periodStart: { type: "string" },
        cutoffDate: { type: "string" },
        isYearInProgress: { type: "boolean" },
        cutoffMonth: { type: "integer" },
        heritageValuation: { type: "string", enum: ["comercial", "legal"] },
        baseBadge: accountingBadgeRefSchema,
        fxAsOfDate: { type: "string" },
        hasEstimatedRates: { type: "boolean" },
        missingFxBadges: { type: "array", items: { type: "string" } },
        fxRatesUsed: { type: "array", items: accountingFxRateInfoSchema },
      },
      required: [
        "year",
        "periodStart",
        "cutoffDate",
        "isYearInProgress",
        "cutoffMonth",
        "heritageValuation",
        "baseBadge",
        "fxAsOfDate",
        "hasEstimatedRates",
        "missingFxBadges",
        "fxRatesUsed",
      ],
    },
    summary: {
      type: "object",
      properties: {
        totalAssetsBase: { type: "number" },
        totalLiabilitiesBase: { type: "number" },
        netWorthBase: { type: "number" },
        totalIncomeBase: { type: "number" },
        totalOperatingExpensesBase: { type: "number" },
        operatingIncomeBase: { type: "number" },
        realizedInvestmentReturnsBase: { type: "number" },
        investmentValuationChangeBase: { type: "number" },
        netIncomeBase: { type: "number" },
        netInvestmentContributionsBase: { type: "number" },
        savingsRate: { type: "number" },
        debtToAssetRatio: { type: "number" },
        liquidityBase: { type: "number" },
      },
      required: [
        "totalAssetsBase",
        "totalLiabilitiesBase",
        "netWorthBase",
        "totalIncomeBase",
        "totalOperatingExpensesBase",
        "operatingIncomeBase",
        "realizedInvestmentReturnsBase",
        "investmentValuationChangeBase",
        "netIncomeBase",
        "netInvestmentContributionsBase",
        "savingsRate",
        "debtToAssetRatio",
        "liquidityBase",
      ],
    },
    balanceSheet: {
      type: "object",
      properties: {
        currentAssets: { type: "array", items: accountingAccountLineSchema },
        currentAssetsTotalBase: { type: "number" },
        investments: { type: "array", items: accountingInvestmentLineSchema },
        investmentsTotalBase: { type: "number" },
        fixedAssets: { type: "array", items: accountingHeritageLineSchema },
        fixedAssetsTotalBase: { type: "number" },
        totalAssetsBase: { type: "number" },
        liabilities: { type: "array", items: accountingAccountLineSchema },
        totalLiabilitiesBase: { type: "number" },
        netWorthBase: { type: "number" },
      },
      required: [
        "currentAssets",
        "currentAssetsTotalBase",
        "investments",
        "investmentsTotalBase",
        "fixedAssets",
        "fixedAssetsTotalBase",
        "totalAssetsBase",
        "liabilities",
        "totalLiabilitiesBase",
        "netWorthBase",
      ],
    },
    incomeStatement: {
      type: "object",
      properties: {
        incomeCategories: { type: "array", items: accountingCategoryLineSchema },
        totalIncomeBase: { type: "number" },
        fixedExpenseCategories: { type: "array", items: accountingCategoryLineSchema },
        totalFixedExpensesBase: { type: "number" },
        variableExpenseCategories: { type: "array", items: accountingCategoryLineSchema },
        totalVariableExpensesBase: { type: "number" },
        totalOperatingExpensesBase: { type: "number" },
        operatingIncomeBase: { type: "number" },
        realizedInvestmentReturnsBase: { type: "number" },
        investmentValuationChangeBase: { type: "number" },
        netIncomeBase: { type: "number" },
        netInvestmentContributionsBase: { type: "number" },
        monthlyBreakdown: { type: "array", items: accountingMonthlyLineSchema },
      },
      required: [
        "incomeCategories",
        "totalIncomeBase",
        "fixedExpenseCategories",
        "totalFixedExpensesBase",
        "variableExpenseCategories",
        "totalVariableExpensesBase",
        "totalOperatingExpensesBase",
        "operatingIncomeBase",
        "realizedInvestmentReturnsBase",
        "investmentValuationChangeBase",
        "netIncomeBase",
        "netInvestmentContributionsBase",
        "monthlyBreakdown",
      ],
    },
  },
  required: ["meta", "summary", "balanceSheet", "incomeStatement"],
};

export const accountingReportDocumentation: FastifySchema = {
  description:
    "Estados financieros anuales consolidados (Balance General y Estado de Resultados / P&G)",
  tags: ["Report"],
  querystring: {
    type: "object",
    properties: {
      year: {
        type: "integer",
        description:
          "Año fiscal a consultar. Si es el año en curso, calcula acumulado a la fecha (YTD).",
      },
      badgeId: {
        type: "string",
        description:
          "ID de la divisa de presentación. Si no se envía se usa la divisa base del usuario.",
      },
      heritageValuation: {
        type: "string",
        enum: ["comercial", "legal"],
        description: "Base de valoración de activos patrimoniales (por defecto comercial).",
      },
    },
  },
  response: {
    200: accountingReportSchema,
    ...errorDocumentation,
  },
};
