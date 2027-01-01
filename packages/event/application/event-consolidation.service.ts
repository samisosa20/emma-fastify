export interface EventConsolidatedBadgeRef {
  id: string;
  code: string;
  name: string;
  symbol: string | null;
  flag: string | null;
}

export interface EventFxRateLookupValue {
  rate: number;
  isEstimated: boolean;
}

export interface EventMovementInput {
  amount: number;
  badgeId: string;
  badgeCode: string;
  badgeFlag: string | null;
  badgeSymbol: string | null;
  baseBadgeId: string | null;
  amountBase: number | null;
  fxRateUsed: number | null;
  dateKey: string;
  category?: {
    id: string;
    name: string;
    color: string | null;
    icon: string | null;
  } | null;
}

export interface EventBreakdownItem {
  badgeId: string;
  code: string;
  flag: string | null;
  symbol: string | null;
  expensesOriginal: number;
  incomesOriginal: number;
  netOriginal: number;
  expensesBase: number | null;
  incomesBase: number | null;
  netBase: number | null;
  fxRateUsed: number | null;
  isEstimated: boolean;
}

export interface EventConsolidatedCategory {
  id: string;
  name: string;
  color: string | null;
  icon: string | null;
  amountBase: number;
  percentage: number;
  type: "expense" | "income";
}

export interface EventConsolidatedSummary {
  baseBadge: EventConsolidatedBadgeRef;
  totalExpensesBase: number;
  totalIncomesBase: number;
  netBalanceBase: number;
  missingFxBadges: string[];
  hasEstimatedRates: boolean;
}

export interface EventDetailConsolidated extends EventConsolidatedSummary {
  categories: EventConsolidatedCategory[];
  breakdownByBadge: EventBreakdownItem[];
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatEventDateKey(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function consolidateEventMovements(params: {
  movements: EventMovementInput[];
  baseBadge: EventConsolidatedBadgeRef;
  rateLookup: Map<string, EventFxRateLookupValue | null>;
}): EventDetailConsolidated {
  const { movements, baseBadge, rateLookup } = params;

  let totalExpensesBase = 0;
  let totalIncomesBase = 0;
  let hasEstimatedRates = false;
  const missingFxSet = new Set<string>();

  const badgeAggMap = new Map<
    string,
    {
      badgeId: string;
      code: string;
      flag: string | null;
      symbol: string | null;
      expensesOriginal: number;
      incomesOriginal: number;
      netOriginal: number;
      expensesBase: number;
      incomesBase: number;
      netBase: number;
      hasValidBase: boolean;
      hasMissingFx: boolean;
      lastFxRateUsed: number | null;
      isEstimated: boolean;
    }
  >();

  const expenseCatMap = new Map<
    string,
    { id: string; name: string; color: string | null; icon: string | null; amountBase: number }
  >();
  const incomeCatMap = new Map<
    string,
    { id: string; name: string; color: string | null; icon: string | null; amountBase: number }
  >();

  for (const mov of movements) {
    const isExpense = mov.amount < 0;
    const absOriginal = Math.abs(mov.amount);

    let badgeAgg = badgeAggMap.get(mov.badgeId);
    if (!badgeAgg) {
      badgeAgg = {
        badgeId: mov.badgeId,
        code: mov.badgeCode,
        flag: mov.badgeFlag,
        symbol: mov.badgeSymbol,
        expensesOriginal: 0,
        incomesOriginal: 0,
        netOriginal: 0,
        expensesBase: 0,
        incomesBase: 0,
        netBase: 0,
        hasValidBase: false,
        hasMissingFx: false,
        lastFxRateUsed: null,
        isEstimated: false,
      };
      badgeAggMap.set(mov.badgeId, badgeAgg);
    }

    if (isExpense) {
      badgeAgg.expensesOriginal += absOriginal;
    } else {
      badgeAgg.incomesOriginal += absOriginal;
    }
    badgeAgg.netOriginal += mov.amount;

    let amountBaseSigned: number | null = null;
    let fxRateUsed: number | null = null;
    let isEstimated = false;

    // 1. Historical snapshot rule: if saved for current baseBadge, preserve it verbatim
    if (mov.baseBadgeId === baseBadge.id && mov.amountBase !== null) {
      amountBaseSigned = mov.amountBase;
      fxRateUsed = mov.fxRateUsed;
      isEstimated = false;
    } else if (mov.badgeId === baseBadge.id) {
      // 2. Identity conversion
      amountBaseSigned = mov.amount;
      fxRateUsed = 1;
      isEstimated = false;
    } else {
      // 3. Fallback to resolved FX lookup by badgeId:dateKey
      const key = `${mov.badgeId}:${mov.dateKey}`;
      const fx = rateLookup.get(key) ?? null;
      if (fx) {
        amountBaseSigned = mov.amount * fx.rate;
        fxRateUsed = fx.rate;
        isEstimated = fx.isEstimated;
      }
    }

    if (amountBaseSigned === null) {
      missingFxSet.add(mov.badgeCode);
      badgeAgg.hasMissingFx = true;
      continue;
    }

    badgeAgg.hasValidBase = true;
    badgeAgg.lastFxRateUsed = fxRateUsed;
    if (isEstimated) {
      badgeAgg.isEstimated = true;
      hasEstimatedRates = true;
    }

    const absBase = Math.abs(amountBaseSigned);
    if (isExpense) {
      totalExpensesBase += absBase;
      badgeAgg.expensesBase += absBase;
    } else {
      totalIncomesBase += absBase;
      badgeAgg.incomesBase += absBase;
    }
    badgeAgg.netBase += amountBaseSigned;

    if (mov.category?.id) {
      const targetMap = isExpense ? expenseCatMap : incomeCatMap;
      const existing = targetMap.get(mov.category.id);
      if (existing) {
        existing.amountBase += absBase;
      } else {
        targetMap.set(mov.category.id, {
          id: mov.category.id,
          name: mov.category.name,
          color: mov.category.color,
          icon: mov.category.icon,
          amountBase: absBase,
        });
      }
    }
  }

  const roundedExpenses = round2(totalExpensesBase);
  const roundedIncomes = round2(totalIncomesBase);
  const netBalanceBase = round2(roundedIncomes - roundedExpenses);

  const categories: EventConsolidatedCategory[] = [];

  for (const cat of expenseCatMap.values()) {
    const amountBase = round2(cat.amountBase);
    categories.push({
      id: cat.id,
      name: cat.name,
      color: cat.color,
      icon: cat.icon,
      amountBase,
      percentage:
        roundedExpenses > 0 ? round2((amountBase / roundedExpenses) * 100) : 0,
      type: "expense",
    });
  }

  for (const cat of incomeCatMap.values()) {
    const amountBase = round2(cat.amountBase);
    categories.push({
      id: cat.id,
      name: cat.name,
      color: cat.color,
      icon: cat.icon,
      amountBase,
      percentage:
        roundedIncomes > 0 ? round2((amountBase / roundedIncomes) * 100) : 0,
      type: "income",
    });
  }

  categories.sort((a, b) => b.amountBase - a.amountBase);

  const breakdownByBadge: EventBreakdownItem[] = Array.from(
    badgeAggMap.values()
  ).map((b) => ({
    badgeId: b.badgeId,
    code: b.code,
    flag: b.flag,
    symbol: b.symbol,
    expensesOriginal: round2(b.expensesOriginal),
    incomesOriginal: round2(b.incomesOriginal),
    netOriginal: round2(b.netOriginal),
    expensesBase: b.hasValidBase ? round2(b.expensesBase) : null,
    incomesBase: b.hasValidBase ? round2(b.incomesBase) : null,
    netBase: b.hasValidBase ? round2(b.netBase) : null,
    fxRateUsed: b.hasMissingFx && !b.hasValidBase ? null : b.lastFxRateUsed,
    isEstimated: b.isEstimated,
  }));

  return {
    baseBadge,
    totalExpensesBase: roundedExpenses,
    totalIncomesBase: roundedIncomes,
    netBalanceBase,
    categories,
    breakdownByBadge,
    missingFxBadges: Array.from(missingFxSet),
    hasEstimatedRates,
  };
}
