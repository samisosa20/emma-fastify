export interface ConsolidatedBadgeRef {
  id: string;
  code: string;
  name: string;
  symbol: string | null;
  flag: string | null;
}

export interface FxRateLookupValue {
  rate: number;
  isEstimated: boolean;
}

export interface HeritageBalanceInput {
  badgeId: string;
  code: string | null;
  flag: string | null;
  symbol: string | null;
  amount: number;
}

export interface HeritageBreakdownItem {
  badgeId: string;
  code: string;
  flag: string | null;
  symbol: string | null;
  amountOriginal: number;
  amountBase: number | null;
  fxRateUsed: number | null;
  isEstimated: boolean;
}

export interface HeritageYearConsolidated {
  baseBadge: ConsolidatedBadgeRef;
  totalBase: number;
  breakdownByBadge: HeritageBreakdownItem[];
  missingFxBadges: string[];
  fxAsOfDate: string;
  hasEstimatedRates: boolean;
}

export interface HeritageDetailConsolidated {
  baseBadge: ConsolidatedBadgeRef;
  balancesTotalBase: number;
  investmentsTotalBase: number;
  heritagesComercialTotalBase: number;
  heritagesLegalTotalBase: number;
  totalNetWorthBase: number;
  breakdownByBadge: HeritageBreakdownItem[];
  missingFxBadges: string[];
  fxAsOfDate: string;
  hasEstimatedRates: boolean;
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatUtcDateYMD(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function resolveHeritageFxDate(
  year: number,
  now: Date = new Date()
): Date {
  if (year < now.getUTCFullYear()) {
    return new Date(Date.UTC(year, 11, 31));
  }
  return now;
}

function convertAmount(
  badgeId: string,
  amount: number,
  baseBadge: ConsolidatedBadgeRef,
  rateLookup: Map<string, FxRateLookupValue | null>
): { amountBase: number | null; fxRateUsed: number | null; isEstimated: boolean } {
  if (badgeId === baseBadge.id) {
    return { amountBase: round2(amount), fxRateUsed: 1, isEstimated: false };
  }

  const fx = rateLookup.get(badgeId) ?? null;
  if (!fx) {
    return { amountBase: null, fxRateUsed: null, isEstimated: false };
  }

  return {
    amountBase: round2(amount * fx.rate),
    fxRateUsed: fx.rate,
    isEstimated: fx.isEstimated,
  };
}

export function consolidateHeritageBalances(params: {
  balances: HeritageBalanceInput[];
  baseBadge: ConsolidatedBadgeRef;
  rateLookup: Map<string, FxRateLookupValue | null>;
  fxAsOfDate: Date;
}): HeritageYearConsolidated {
  const { balances, baseBadge, rateLookup, fxAsOfDate } = params;

  let totalBase = 0;
  let hasEstimatedRates = false;
  const missingFxSet = new Set<string>();
  const breakdownByBadge: HeritageBreakdownItem[] = [];

  for (const item of balances) {
    if (Math.abs(item.amount) <= 0.0001) continue;

    const code = item.code || item.badgeId;
    const converted = convertAmount(
      item.badgeId,
      item.amount,
      baseBadge,
      rateLookup
    );

    if (converted.amountBase !== null) {
      totalBase += converted.amountBase;
      if (converted.isEstimated) {
        hasEstimatedRates = true;
      }
    } else {
      missingFxSet.add(code);
    }

    breakdownByBadge.push({
      badgeId: item.badgeId,
      code,
      flag: item.flag,
      symbol: item.symbol,
      amountOriginal: round2(item.amount),
      amountBase: converted.amountBase,
      fxRateUsed: converted.fxRateUsed,
      isEstimated: converted.isEstimated,
    });
  }

  return {
    baseBadge,
    totalBase: round2(totalBase),
    breakdownByBadge,
    missingFxBadges: Array.from(missingFxSet),
    fxAsOfDate: formatUtcDateYMD(fxAsOfDate),
    hasEstimatedRates,
  };
}

export function consolidateHeritageDetail(params: {
  balances: HeritageBalanceInput[];
  investments: HeritageBalanceInput[];
  heritagesComercial: HeritageBalanceInput[];
  heritagesLegal: HeritageBalanceInput[];
  baseBadge: ConsolidatedBadgeRef;
  rateLookup: Map<string, FxRateLookupValue | null>;
  fxAsOfDate: Date;
}): HeritageDetailConsolidated {
  const {
    balances,
    investments,
    heritagesComercial,
    heritagesLegal,
    baseBadge,
    rateLookup,
    fxAsOfDate,
  } = params;

  const missingFxSet = new Set<string>();
  let hasEstimatedRates = false;

  const sumGroup = (items: HeritageBalanceInput[]): number => {
    let total = 0;
    for (const item of items) {
      if (Math.abs(item.amount) <= 0.0001) continue;
      const converted = convertAmount(
        item.badgeId,
        item.amount,
        baseBadge,
        rateLookup
      );
      if (converted.amountBase !== null) {
        total += converted.amountBase;
        if (converted.isEstimated) {
          hasEstimatedRates = true;
        }
      } else {
        missingFxSet.add(item.code || item.badgeId);
      }
    }
    return round2(total);
  };

  const balancesTotalBase = sumGroup(balances);
  const investmentsTotalBase = sumGroup(investments);
  const heritagesComercialTotalBase = sumGroup(heritagesComercial);
  const heritagesLegalTotalBase = sumGroup(heritagesLegal);
  const totalNetWorthBase = round2(
    balancesTotalBase + investmentsTotalBase + heritagesComercialTotalBase
  );

  // Combined breakdown by badge for Net Worth (accounts + investments + comercial heritage)
  const combinedByBadge = new Map<string, HeritageBalanceInput>();
  const addToCombined = (items: HeritageBalanceInput[]) => {
    for (const item of items) {
      if (Math.abs(item.amount) <= 0.0001) continue;
      const existing = combinedByBadge.get(item.badgeId);
      if (existing) {
        existing.amount += item.amount;
      } else {
        combinedByBadge.set(item.badgeId, { ...item });
      }
    }
  };

  addToCombined(balances);
  addToCombined(investments);
  addToCombined(heritagesComercial);

  const combinedConsolidated = consolidateHeritageBalances({
    balances: Array.from(combinedByBadge.values()),
    baseBadge,
    rateLookup,
    fxAsOfDate,
  });

  for (const code of combinedConsolidated.missingFxBadges) {
    missingFxSet.add(code);
  }

  return {
    baseBadge,
    balancesTotalBase,
    investmentsTotalBase,
    heritagesComercialTotalBase,
    heritagesLegalTotalBase,
    totalNetWorthBase,
    breakdownByBadge: combinedConsolidated.breakdownByBadge,
    missingFxBadges: Array.from(missingFxSet),
    fxAsOfDate: formatUtcDateYMD(fxAsOfDate),
    hasEstimatedRates:
      hasEstimatedRates || combinedConsolidated.hasEstimatedRates,
  };
}
