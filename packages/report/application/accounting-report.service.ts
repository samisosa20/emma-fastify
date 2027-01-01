import {
  AccountingAccountLine,
  AccountingBadgeRef,
  AccountingCategoryLine,
  AccountingFxRateInfo,
  AccountingHeritageLine,
  AccountingInvestmentLine,
  AccountingMonthlyLine,
  HeritageValuationMode,
  ReportAccounting,
} from "../domain/accounting";

const EPSILON = 0.0001;

const SPANISH_MONTH_LABELS = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
];

export type AccountingPeriod = {
  year: number;
  periodStart: Date;
  cutoffDate: Date;
  periodStartYmd: string;
  cutoffDateYmd: string;
  isYearInProgress: boolean;
  cutoffMonth: number;
};

export type AccountingFxRateLookupValue = {
  rate: number;
  isEstimated: boolean;
};

export type AccountingAccountInput = {
  id: string;
  name: string;
  accountType: string;
  badgeId: string;
  badgeCode: string;
  badgeSymbol: string | null;
  initAmount: number;
  movementSumAtCutoff: number;
};

export type AccountingInvestmentAppreciationInput = {
  amount: number;
  dateAppreciation: Date;
};

export type AccountingInvestmentMovementInput = {
  amount: number;
  datePurchase: Date;
};

export type AccountingInvestmentInput = {
  id: string;
  name: string;
  badgeId: string;
  badgeCode: string;
  badgeSymbol: string | null;
  initAmount: number;
  dateInvestment: Date;
  /** Ordered descending by dateAppreciation, createdAt */
  appreciations: AccountingInvestmentAppreciationInput[];
  /** Only capital movements (addWithdrawal = true) up to cutoffDate */
  capitalMovements: AccountingInvestmentMovementInput[];
};

export type AccountingHeritageInput = {
  id: string;
  name: string;
  badgeId: string;
  badgeCode: string;
  badgeSymbol: string | null;
  comercialAmount: number;
  legalAmount: number;
};

export type AccountingPeriodMovementInput = {
  amount: number;
  datePurchase: Date;
  badgeId: string;
  badgeCode: string;
  baseBadgeId: string | null;
  amountBase: number | null;
  fxRateUsed: number | null;
  transferId: string | null;
  investmentId: string | null;
  addWithdrawal: boolean;
  category: {
    id: string;
    name: string;
    color: string;
    icon: string | null;
    groupName: string;
  };
};

export type BuildAccountingReportInput = {
  period: AccountingPeriod;
  heritageValuation: HeritageValuationMode;
  baseBadge: AccountingBadgeRef;
  accounts: AccountingAccountInput[];
  investments: AccountingInvestmentInput[];
  heritages: AccountingHeritageInput[];
  periodMovements: AccountingPeriodMovementInput[];
  cutoffRateLookup: Map<string, AccountingFxRateLookupValue | null>;
  movementRateLookup: Map<string, AccountingFxRateLookupValue | null>;
};

function round2(value: number): number {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function formatAccountingDateYmd(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function resolveAccountingPeriod(
  year: number,
  now: Date = new Date()
): AccountingPeriod {
  const currentUtcYear = now.getUTCFullYear();
  const periodStart = new Date(Date.UTC(year, 0, 1, 0, 0, 0, 0));

  if (year === currentUtcYear) {
    const cutoffDate = new Date(
      Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate(),
        23,
        59,
        59,
        999
      )
    );
    return {
      year,
      periodStart,
      cutoffDate,
      periodStartYmd: formatAccountingDateYmd(periodStart),
      cutoffDateYmd: formatAccountingDateYmd(cutoffDate),
      isYearInProgress: true,
      cutoffMonth: now.getUTCMonth() + 1,
    };
  }

  const cutoffDate = new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999));
  return {
    year,
    periodStart,
    cutoffDate,
    periodStartYmd: formatAccountingDateYmd(periodStart),
    cutoffDateYmd: formatAccountingDateYmd(cutoffDate),
    isYearInProgress: false,
    cutoffMonth: 12,
  };
}

function resolveCutoffConversion(
  badgeId: string,
  badgeCode: string,
  originalAmount: number,
  baseBadge: AccountingBadgeRef,
  cutoffRateLookup: Map<string, AccountingFxRateLookupValue | null>,
  missingFxSet: Set<string>,
  fxRatesUsedMap: Map<string, AccountingFxRateInfo>
): {
  amountBase: number | null;
  fxRateUsed: number | null;
  isEstimated: boolean;
} {
  if (badgeId === baseBadge.id) {
    return {
      amountBase: round2(originalAmount),
      fxRateUsed: 1,
      isEstimated: false,
    };
  }

  const fx = cutoffRateLookup.get(badgeId) ?? null;
  if (!fx) {
    missingFxSet.add(badgeCode);
    return {
      amountBase: null,
      fxRateUsed: null,
      isEstimated: false,
    };
  }

  if (!fxRatesUsedMap.has(badgeId)) {
    fxRatesUsedMap.set(badgeId, {
      badgeId,
      code: badgeCode,
      rate: fx.rate,
      isEstimated: fx.isEstimated,
    });
  }

  return {
    amountBase: round2(originalAmount * fx.rate),
    fxRateUsed: fx.rate,
    isEstimated: fx.isEstimated,
  };
}

function computeInvestmentValuation(
  inv: AccountingInvestmentInput,
  periodStart: Date,
  cutoffDate: Date
): {
  valuationAtCutoff: number;
  valuationDate: string | null;
  valuationAtStart: number;
  netContributionsInPeriod: number;
} {
  const periodStartMs = periodStart.getTime();
  const cutoffMs = cutoffDate.getTime();

  let withdrawalsBeforeStart = 0;
  let withdrawalsInPeriod = 0;

  for (const mov of inv.capitalMovements) {
    const movMs = mov.datePurchase.getTime();
    if (movMs > cutoffMs) continue;
    if (movMs < periodStartMs) {
      withdrawalsBeforeStart += mov.amount;
    } else {
      withdrawalsInPeriod += mov.amount;
    }
  }

  // Latest appreciation on or before cutoffDate
  let latestAppreciation: AccountingInvestmentAppreciationInput | null = null;
  let startAppreciation: AccountingInvestmentAppreciationInput | null = null;

  for (const app of inv.appreciations) {
    const appMs = app.dateAppreciation.getTime();
    if (appMs > cutoffMs) continue;
    if (latestAppreciation === null) {
      latestAppreciation = app;
    }
    if (appMs < periodStartMs && startAppreciation === null) {
      startAppreciation = app;
    }
  }

  const totalWithdrawalsAtCutoff = withdrawalsBeforeStart + withdrawalsInPeriod;
  const fallbackCutoffValue = Math.max(
    0,
    inv.initAmount - totalWithdrawalsAtCutoff
  );

  const valuationAtCutoff = latestAppreciation
    ? latestAppreciation.amount
    : fallbackCutoffValue;
  const valuationDate = latestAppreciation
    ? formatAccountingDateYmd(latestAppreciation.dateAppreciation)
    : null;

  let valuationAtStart: number;
  if (inv.dateInvestment.getTime() >= periodStartMs) {
    valuationAtStart = inv.initAmount;
  } else if (startAppreciation) {
    valuationAtStart = startAppreciation.amount;
  } else {
    valuationAtStart = Math.max(0, inv.initAmount - withdrawalsBeforeStart);
  }

  // In Fiona, Movement.amount with addWithdrawal=true: negative = contribution, positive = withdrawal
  const netContributionsInPeriod = -withdrawalsInPeriod;

  return {
    valuationAtCutoff,
    valuationDate,
    valuationAtStart,
    netContributionsInPeriod,
  };
}

function buildCategoryLines(
  map: Map<
    string,
    {
      id: string;
      name: string;
      groupName: string;
      color: string;
      icon: string | null;
      amountBase: number;
    }
  >,
  totalBase: number
): AccountingCategoryLine[] {
  return Array.from(map.values())
    .map((item) => {
      const amountBase = round2(item.amountBase);
      const participation =
        totalBase > 0 ? round2((amountBase / totalBase) * 100) : 0;
      return {
        id: item.id,
        name: item.name,
        groupName: item.groupName,
        color: item.color,
        icon: item.icon,
        amountBase,
        participation,
      };
    })
    .sort((a, b) => b.amountBase - a.amountBase);
}

export function buildAccountingReport(
  input: BuildAccountingReportInput
): ReportAccounting {
  const {
    period,
    heritageValuation,
    baseBadge,
    accounts,
    investments,
    heritages,
    periodMovements,
    cutoffRateLookup,
    movementRateLookup,
  } = input;

  const missingFxSet = new Set<string>();
  const fxRatesUsedMap = new Map<string, AccountingFxRateInfo>();
  let hasEstimatedRates = false;

  // 1. Balance Sheet — Current Assets & Liabilities (from Accounts)
  const currentAssets: AccountingAccountLine[] = [];
  const liabilities: AccountingAccountLine[] = [];
  let currentAssetsTotalBase = 0;
  let totalLiabilitiesBase = 0;

  for (const acc of accounts) {
    const balance = acc.initAmount + acc.movementSumAtCutoff;
    if (Math.abs(balance) <= EPSILON) continue;

    const isLiability = balance < 0;
    const originalMagnitude = isLiability ? Math.abs(balance) : balance;

    const conv = resolveCutoffConversion(
      acc.badgeId,
      acc.badgeCode,
      originalMagnitude,
      baseBadge,
      cutoffRateLookup,
      missingFxSet,
      fxRatesUsedMap
    );

    if (conv.isEstimated) hasEstimatedRates = true;

    const line: AccountingAccountLine = {
      id: acc.id,
      name: acc.name,
      accountType: acc.accountType,
      badgeCode: acc.badgeCode,
      badgeSymbol: acc.badgeSymbol,
      originalBalance: round2(originalMagnitude),
      balanceBase: conv.amountBase,
      fxRateUsed: conv.fxRateUsed,
      isEstimated: conv.isEstimated,
    };

    if (isLiability) {
      liabilities.push(line);
      if (conv.amountBase !== null) totalLiabilitiesBase += conv.amountBase;
    } else {
      currentAssets.push(line);
      if (conv.amountBase !== null) currentAssetsTotalBase += conv.amountBase;
    }
  }

  currentAssets.sort((a, b) => (b.balanceBase ?? 0) - (a.balanceBase ?? 0));
  liabilities.sort((a, b) => (b.balanceBase ?? 0) - (a.balanceBase ?? 0));

  // 2. Balance Sheet — Investments & Period Valuation Change
  const investmentLines: AccountingInvestmentLine[] = [];
  let investmentsTotalBase = 0;
  let investmentValuationChangeBase = 0;

  for (const inv of investments) {
    const {
      valuationAtCutoff,
      valuationDate,
      valuationAtStart,
      netContributionsInPeriod,
    } = computeInvestmentValuation(inv, period.periodStart, period.cutoffDate);

    const valuationChangeOriginal =
      valuationAtCutoff - valuationAtStart - netContributionsInPeriod;

    const conv = resolveCutoffConversion(
      inv.badgeId,
      inv.badgeCode,
      valuationAtCutoff,
      baseBadge,
      cutoffRateLookup,
      missingFxSet,
      fxRatesUsedMap
    );

    if (conv.isEstimated) hasEstimatedRates = true;

    if (conv.amountBase !== null) {
      investmentsTotalBase += conv.amountBase;
      const rate = conv.fxRateUsed ?? 1;
      investmentValuationChangeBase += valuationChangeOriginal * rate;
    }

    if (Math.abs(valuationAtCutoff) > EPSILON) {
      investmentLines.push({
        id: inv.id,
        name: inv.name,
        badgeCode: inv.badgeCode,
        badgeSymbol: inv.badgeSymbol,
        valuationOriginal: round2(valuationAtCutoff),
        valuationBase: conv.amountBase,
        valuationDate,
        fxRateUsed: conv.fxRateUsed,
        isEstimated: conv.isEstimated,
      });
    }
  }

  investmentLines.sort(
    (a, b) => (b.valuationBase ?? 0) - (a.valuationBase ?? 0)
  );

  // 3. Balance Sheet — Fixed Assets (Heritage)
  const fixedAssets: AccountingHeritageLine[] = [];
  let fixedAssetsTotalBase = 0;

  for (const h of heritages) {
    const selectedAmountOriginal =
      heritageValuation === "legal" ? h.legalAmount : h.comercialAmount;
    if (Math.abs(selectedAmountOriginal) <= EPSILON) continue;

    const conv = resolveCutoffConversion(
      h.badgeId,
      h.badgeCode,
      selectedAmountOriginal,
      baseBadge,
      cutoffRateLookup,
      missingFxSet,
      fxRatesUsedMap
    );

    if (conv.isEstimated) hasEstimatedRates = true;
    if (conv.amountBase !== null) {
      fixedAssetsTotalBase += conv.amountBase;
    }

    fixedAssets.push({
      id: h.id,
      name: h.name,
      badgeCode: h.badgeCode,
      badgeSymbol: h.badgeSymbol,
      comercialAmount: round2(h.comercialAmount),
      legalAmount: round2(h.legalAmount),
      selectedAmountOriginal: round2(selectedAmountOriginal),
      amountBase: conv.amountBase,
      fxRateUsed: conv.fxRateUsed,
      isEstimated: conv.isEstimated,
    });
  }

  fixedAssets.sort((a, b) => (b.amountBase ?? 0) - (a.amountBase ?? 0));

  const roundedCurrentAssets = round2(currentAssetsTotalBase);
  const roundedInvestments = round2(investmentsTotalBase);
  const roundedFixedAssets = round2(fixedAssetsTotalBase);
  const totalAssetsBase = round2(
    roundedCurrentAssets + roundedInvestments + roundedFixedAssets
  );
  const roundedLiabilities = round2(totalLiabilitiesBase);
  const netWorthBase = round2(totalAssetsBase - roundedLiabilities);

  // 4. Income Statement (P&G)
  type CatAgg = {
    id: string;
    name: string;
    groupName: string;
    color: string;
    icon: string | null;
    amountBase: number;
  };

  const incomeCatMap = new Map<string, CatAgg>();
  const fixedExpenseCatMap = new Map<string, CatAgg>();
  const variableExpenseCatMap = new Map<string, CatAgg>();

  const monthlyIncome = new Array<number>(period.cutoffMonth).fill(0);
  const monthlyFixed = new Array<number>(period.cutoffMonth).fill(0);
  const monthlyVariable = new Array<number>(period.cutoffMonth).fill(0);

  let totalIncomeBase = 0;
  let totalFixedExpensesBase = 0;
  let totalVariableExpensesBase = 0;
  let realizedInvestmentReturnsBase = 0;
  let netInvestmentContributionsBase = 0;

  for (const mov of periodMovements) {
    // Exclude internal transfers from P&G
    if (mov.transferId !== null || mov.category.groupName === "Transferencia") {
      continue;
    }

    let amountBaseSigned: number | null = null;
    let isEstimated = false;

    if (mov.baseBadgeId === baseBadge.id && mov.amountBase !== null) {
      amountBaseSigned = mov.amountBase;
    } else if (mov.badgeId === baseBadge.id) {
      amountBaseSigned = mov.amount;
    } else {
      const dateKey = formatAccountingDateYmd(mov.datePurchase);
      const fx = movementRateLookup.get(`${mov.badgeId}:${dateKey}`) ?? null;
      if (fx) {
        amountBaseSigned = mov.amount * fx.rate;
        isEstimated = fx.isEstimated;
      } else {
        missingFxSet.add(mov.badgeCode);
        continue;
      }
    }

    if (isEstimated) hasEstimatedRates = true;

    // Investment-linked movements
    if (mov.investmentId !== null) {
      if (mov.addWithdrawal) {
        // Capital flow: negative movement = contribution to investment, positive = withdrawal
        netInvestmentContributionsBase += -amountBaseSigned;
      } else {
        // Realized return / dividend
        realizedInvestmentReturnsBase += amountBaseSigned;
      }
      continue;
    }

    const monthIndex = mov.datePurchase.getUTCMonth();
    const inMonthlyBounds =
      monthIndex >= 0 && monthIndex < period.cutoffMonth;

    if (amountBaseSigned > 0) {
      totalIncomeBase += amountBaseSigned;
      if (inMonthlyBounds) monthlyIncome[monthIndex] += amountBaseSigned;

      const existing = incomeCatMap.get(mov.category.id);
      if (existing) {
        existing.amountBase += amountBaseSigned;
      } else {
        incomeCatMap.set(mov.category.id, {
          id: mov.category.id,
          name: mov.category.name,
          groupName: mov.category.groupName,
          color: mov.category.color,
          icon: mov.category.icon,
          amountBase: amountBaseSigned,
        });
      }
    } else if (amountBaseSigned < 0) {
      const absExpense = Math.abs(amountBaseSigned);
      const isFixed = mov.category.groupName === "Gastos Fijos";
      const targetMap = isFixed ? fixedExpenseCatMap : variableExpenseCatMap;

      if (isFixed) {
        totalFixedExpensesBase += absExpense;
        if (inMonthlyBounds) monthlyFixed[monthIndex] += absExpense;
      } else {
        totalVariableExpensesBase += absExpense;
        if (inMonthlyBounds) monthlyVariable[monthIndex] += absExpense;
      }

      const existing = targetMap.get(mov.category.id);
      if (existing) {
        existing.amountBase += absExpense;
      } else {
        targetMap.set(mov.category.id, {
          id: mov.category.id,
          name: mov.category.name,
          groupName: mov.category.groupName,
          color: mov.category.color,
          icon: mov.category.icon,
          amountBase: absExpense,
        });
      }
    }
  }

  const roundedIncome = round2(totalIncomeBase);
  const roundedFixed = round2(totalFixedExpensesBase);
  const roundedVariable = round2(totalVariableExpensesBase);
  const totalOperatingExpensesBase = round2(roundedFixed + roundedVariable);
  const operatingIncomeBase = round2(roundedIncome - totalOperatingExpensesBase);
  const roundedRealizedReturns = round2(realizedInvestmentReturnsBase);
  const roundedValuationChange = round2(investmentValuationChangeBase);
  const netIncomeBase = round2(
    operatingIncomeBase + roundedRealizedReturns + roundedValuationChange
  );
  const roundedNetContributions = round2(netInvestmentContributionsBase);

  const incomeCategories = buildCategoryLines(incomeCatMap, roundedIncome);
  const fixedExpenseCategories = buildCategoryLines(
    fixedExpenseCatMap,
    totalOperatingExpensesBase
  );
  const variableExpenseCategories = buildCategoryLines(
    variableExpenseCatMap,
    totalOperatingExpensesBase
  );

  const monthlyBreakdown: AccountingMonthlyLine[] = [];
  for (let i = 0; i < period.cutoffMonth; i++) {
    const inc = round2(monthlyIncome[i]);
    const fix = round2(monthlyFixed[i]);
    const vari = round2(monthlyVariable[i]);
    const tot = round2(fix + vari);
    const op = round2(inc - tot);
    const sr = inc > 0 ? round2((op / inc) * 100) : 0;
    monthlyBreakdown.push({
      month: i + 1,
      label: SPANISH_MONTH_LABELS[i],
      incomeBase: inc,
      fixedExpensesBase: fix,
      variableExpensesBase: vari,
      totalExpensesBase: tot,
      operatingResultBase: op,
      savingsRate: sr,
    });
  }

  const savingsRate =
    roundedIncome > 0 ? round2((operatingIncomeBase / roundedIncome) * 100) : 0;
  const debtToAssetRatio =
    totalAssetsBase > 0
      ? round2((roundedLiabilities / totalAssetsBase) * 100)
      : 0;

  return {
    meta: {
      year: period.year,
      periodStart: period.periodStartYmd,
      cutoffDate: period.cutoffDateYmd,
      isYearInProgress: period.isYearInProgress,
      cutoffMonth: period.cutoffMonth,
      heritageValuation,
      baseBadge,
      fxAsOfDate: period.cutoffDateYmd,
      hasEstimatedRates,
      missingFxBadges: Array.from(missingFxSet),
      fxRatesUsed: Array.from(fxRatesUsedMap.values()),
    },
    summary: {
      totalAssetsBase,
      totalLiabilitiesBase: roundedLiabilities,
      netWorthBase,
      totalIncomeBase: roundedIncome,
      totalOperatingExpensesBase,
      operatingIncomeBase,
      realizedInvestmentReturnsBase: roundedRealizedReturns,
      investmentValuationChangeBase: roundedValuationChange,
      netIncomeBase,
      netInvestmentContributionsBase: roundedNetContributions,
      savingsRate,
      debtToAssetRatio,
      liquidityBase: roundedCurrentAssets,
    },
    balanceSheet: {
      currentAssets,
      currentAssetsTotalBase: roundedCurrentAssets,
      investments: investmentLines,
      investmentsTotalBase: roundedInvestments,
      fixedAssets,
      fixedAssetsTotalBase: roundedFixedAssets,
      totalAssetsBase,
      liabilities,
      totalLiabilitiesBase: roundedLiabilities,
      netWorthBase,
    },
    incomeStatement: {
      incomeCategories,
      totalIncomeBase: roundedIncome,
      fixedExpenseCategories,
      totalFixedExpensesBase: roundedFixed,
      variableExpenseCategories,
      totalVariableExpensesBase: roundedVariable,
      totalOperatingExpensesBase,
      operatingIncomeBase,
      realizedInvestmentReturnsBase: roundedRealizedReturns,
      investmentValuationChangeBase: roundedValuationChange,
      netIncomeBase,
      netInvestmentContributionsBase: roundedNetContributions,
      monthlyBreakdown,
    },
  };
}
