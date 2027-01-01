import { Prisma } from "@prisma/client";
import { BadgeRef, IFxService } from "packages/fx/domain/fx";

export type BudgetStatus = "ok" | "warning" | "within_fx_tolerance" | "exceeded";
export type FxRateType = "historical" | "locked" | "estimated";
export type BudgetFlowType = "expense" | "income";

export interface NormalizedBudgetInput {
  id: string;
  userId: string;
  categoryId: string;
  periodId: string;
  year: number;
  amount: Prisma.Decimal | number | string;
  badgeId: string;
  isConsolidated: boolean;
  baseBadgeId: string | null;
  amountBase: Prisma.Decimal | number | string | null;
  fxRateUsed: Prisma.Decimal | number | string | null;
  fxRateAt: Date | null;
  createdAt: Date;
  badge: BadgeRef;
  period: { id: string; name: string };
  category: {
    id: string;
    name: string;
    color: string;
    icon: string | null;
  };
}

export interface NormalizedMovementInput {
  id: string;
  userId: string;
  categoryId: string;
  accountId: string;
  accountBadgeId: string;
  accountBadge: BadgeRef;
  amount: Prisma.Decimal | number | string;
  baseBadgeId: string | null;
  amountBase: Prisma.Decimal | number | string | null;
  fxRateUsed: Prisma.Decimal | number | string | null;
  fxRateAt: Date | null;
  datePurchase: Date;
  transferId: string | null;
  groupCategoryName: string | null;
}

export interface FxMetadata {
  rateType: FxRateType;
  isClosedPeriod: boolean;
  asOfDate: string;
  tolerancePct: number;
  missingFxBadges: string[];
}

export interface BadgeBreakdownItem {
  budgetId: string | null;
  badgeId: string;
  badgeCode: string;
  badgeSymbol: string | null;
  badgeFlag: string | null;
  plannedOriginal: number;
  spentOriginal: number;
  plannedBase: number;
  spentBase: number;
  fxRateUsed: number | null;
  fxRateAt: string | null;
  isEstimated: boolean;
}

export interface ConsolidatedBudgetItem {
  key: string;
  budgetIds: string[];
  year: number;
  month: number | null;
  categoryId: string;
  periodId: string;
  category: {
    id: string;
    name: string;
    color: string;
    icon: string | null;
  };
  period: { id: string; name: string };
  baseBadgeId: string;
  baseBadge: BadgeRef;
  isConsolidated: true;
  type: BudgetFlowType;
  consolidatedBudgetBase: number;
  consolidatedSpentBase: number;
  differenceBase: number;
  percentage: number;
  status: BudgetStatus;
  breakdownByBadge: BadgeBreakdownItem[];
  fxMetadata: FxMetadata;
}

export interface IsolatedBudgetItem {
  id: string;
  year: number;
  month: number | null;
  categoryId: string;
  periodId: string;
  category: {
    id: string;
    name: string;
    color: string;
    icon: string | null;
  };
  period: { id: string; name: string };
  badgeId: string;
  badge: BadgeRef;
  baseBadgeId: string;
  isConsolidated: false;
  type: BudgetFlowType;
  plannedOriginal: number;
  spentOriginal: number;
  differenceOriginal: number;
  plannedBase: number | null;
  spentBase: number | null;
  fxRateUsed: number | null;
  fxRateAt: string | null;
  percentage: number;
  status: BudgetStatus;
}

export interface ConsolidatedBudgetsSummary {
  totalPlannedExpensesBase: number;
  totalSpentExpensesBase: number;
  totalPlannedIncomesBase: number;
  totalEarnedIncomesBase: number;
  netPlannedBase: number;
  netActualBase: number;
  expenseExecutionPct: number;
  status: BudgetStatus;
}

export interface ConsolidatedBudgetsResponse {
  baseBadgeId: string;
  baseBadge: BadgeRef;
  year: number;
  month: number | null;
  periodMode: "monthly" | "yearly";
  isClosedPeriod: boolean;
  fxTolerancePct: number;
  summary: ConsolidatedBudgetsSummary;
  consolidated: ConsolidatedBudgetItem[];
  isolated: IsolatedBudgetItem[];
  fxMetadata: FxMetadata;
}

const ZERO = new Prisma.Decimal(0);

function toDecimal(val: Prisma.Decimal | number | string | null | undefined): Prisma.Decimal {
  if (val === null || val === undefined) return ZERO;
  if (val instanceof Prisma.Decimal) return val;
  return new Prisma.Decimal(val);
}

function round2(val: Prisma.Decimal): number {
  return Number(val.toDecimalPlaces(2).toString());
}

/**
 * Determines whether a budget period is closed relative to `now`.
 * - Monthly mode: closed if before the current calendar month (UTC).
 * - Yearly mode: closed if before the current calendar year (UTC).
 */
export function isPeriodClosed(
  year: number,
  month?: number | null,
  now: Date = new Date()
): boolean {
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth() + 1;

  if (month !== undefined && month !== null) {
    return year < currentYear || (year === currentYear && month < currentMonth);
  }
  return year < currentYear;
}

export function scaleBudgetAmount(
  amount: Prisma.Decimal,
  periodName: string,
  month?: number | null
): Prisma.Decimal {
  const isMonthlyBudget = periodName === "Monthly";
  if (month !== undefined && month !== null) {
    // Monthly evaluation: Monthly stays as-is, Yearly is divided by 12
    return isMonthlyBudget ? amount : amount.div(12);
  }
  // Yearly evaluation: Monthly is multiplied by 12, Yearly stays as-is
  return isMonthlyBudget ? amount.mul(12) : amount;
}

export function computeBudgetStatus(
  percentage: number,
  tolerancePct: number
): BudgetStatus {
  if (percentage > 100 + tolerancePct) return "exceeded";
  if (percentage > 100) return "within_fx_tolerance";
  if (percentage > 80) return "warning";
  return "ok";
}

export function isInternalTransferMovement(m: NormalizedMovementInput): boolean {
  return m.transferId !== null || m.groupCategoryName === "Transferencia";
}

export interface CalculateConsolidatedBudgetsParams {
  budgets: NormalizedBudgetInput[];
  movements: NormalizedMovementInput[];
  baseBadge: BadgeRef;
  year: number;
  month?: number | null;
  fxTolerancePct?: number;
  includeIsolated?: boolean;
  fxService: Pick<IFxService, "getRate">;
  now?: Date;
}

/**
 * Pure consolidation engine for hybrid multi-currency budgets.
 * - Closed periods read strictly from persisted snapshots (amountBase, fxRateUsed, fxRateAt).
 * - Open periods prefer persisted snapshots on movements and fetch/estimate live FX only when needed.
 * - Internal transfers are always excluded from budgeted spent.
 * - Isolated budgets (isConsolidated=false) are excluded from global consolidated totals.
 * - Output magnitudes (consolidatedBudgetBase, consolidatedSpentBase) are positive with explicit `type`.
 */
export async function calculateConsolidatedBudgets(
  params: CalculateConsolidatedBudgetsParams
): Promise<ConsolidatedBudgetsResponse> {
  const {
    budgets,
    movements,
    baseBadge,
    year,
    month = null,
    fxTolerancePct = 2,
    includeIsolated = true,
    fxService,
    now = new Date(),
  } = params;

  const periodMode: "monthly" | "yearly" = month !== null ? "monthly" : "yearly";
  const closed = isPeriodClosed(year, month, now);
  const asOfDate = closed
    ? new Date(
        Date.UTC(year, month !== null ? month : 12, 0, 23, 59, 59, 999)
      ).toISOString()
    : now.toISOString();

  const globalMissingFx = new Set<string>();
  let globalHasEstimated = false;

  // Exclude internal transfers before grouping
  const eligibleMovements = movements.filter(
    (m) => !isInternalTransferMovement(m)
  );

  // Index eligible movements by categoryId for O(1) lookup
  const movementsByCategory = new Map<string, NormalizedMovementInput[]>();
  for (const m of eligibleMovements) {
    const arr = movementsByCategory.get(m.categoryId) ?? [];
    arr.push(m);
    movementsByCategory.set(m.categoryId, arr);
  }

  // Split budgets into consolidated vs isolated
  const consolidatedGroups = new Map<string, NormalizedBudgetInput[]>();
  const isolatedBudgets: NormalizedBudgetInput[] = [];

  for (const b of budgets) {
    if (!b.isConsolidated) {
      isolatedBudgets.push(b);
      continue;
    }
    const key = `${b.userId}|${b.categoryId}|${b.periodId}|${b.year}`;
    const arr = consolidatedGroups.get(key) ?? [];
    arr.push(b);
    consolidatedGroups.set(key, arr);
  }

  // Resolve a single budget's base value (respecting closed period immutability)
  const resolveBudgetBase = async (
    b: NormalizedBudgetInput
  ): Promise<{
    scaledOriginal: Prisma.Decimal;
    scaledBase: Prisma.Decimal | null;
    fxRateUsed: Prisma.Decimal | null;
    fxRateAt: Date | null;
    isEstimated: boolean;
    missingCode: string | null;
  }> => {
    const rawAmount = toDecimal(b.amount);
    const scaledOriginal = scaleBudgetAmount(rawAmount, b.period.name, month);

    // Same currency as target base -> exact identity
    if (b.badgeId === baseBadge.id) {
      return {
        scaledOriginal,
        scaledBase: scaledOriginal,
        fxRateUsed: new Prisma.Decimal(1),
        fxRateAt: b.fxRateAt ?? b.createdAt,
        isEstimated: false,
        missingCode: null,
      };
    }

    // Closed period: strictly use persisted snapshot matching baseBadge (never live FX)
    if (closed) {
      if (b.amountBase !== null && b.baseBadgeId === baseBadge.id) {
        const scaledBase = scaleBudgetAmount(
          toDecimal(b.amountBase),
          b.period.name,
          month
        );
        return {
          scaledOriginal,
          scaledBase,
          fxRateUsed: b.fxRateUsed !== null ? toDecimal(b.fxRateUsed) : null,
          fxRateAt: b.fxRateAt,
          isEstimated: false,
          missingCode: null,
        };
      }
      // If snapshot exists for a different base or is missing on a closed period, flag it rather than mutating with live FX
      return {
        scaledOriginal,
        scaledBase: null,
        fxRateUsed: null,
        fxRateAt: null,
        isEstimated: false,
        missingCode: b.badge.code,
      };
    }

    // Open period: reuse locked snapshot if base matches, otherwise resolve FX
    if (b.amountBase !== null && b.baseBadgeId === baseBadge.id && b.fxRateUsed !== null) {
      const scaledBase = scaleBudgetAmount(
        toDecimal(b.amountBase),
        b.period.name,
        month
      );
      return {
        scaledOriginal,
        scaledBase,
        fxRateUsed: toDecimal(b.fxRateUsed),
        fxRateAt: b.fxRateAt,
        isEstimated: false,
        missingCode: null,
      };
    }

    const fx = await fxService.getRate(b.badgeId, baseBadge.id, now, {
      allowEstimatedFallback: true,
    });
    if (!fx) {
      return {
        scaledOriginal,
        scaledBase: null,
        fxRateUsed: null,
        fxRateAt: null,
        isEstimated: true,
        missingCode: b.badge.code,
      };
    }

    return {
      scaledOriginal,
      scaledBase: scaledOriginal.mul(fx.rate),
      fxRateUsed: fx.rate,
      fxRateAt: fx.fxRateAt,
      isEstimated: fx.isEstimated || fx.source !== "identity",
      missingCode: null,
    };
  };

  // Resolve a single movement's base value (respecting closed period immutability)
  const resolveMovementBase = async (
    m: NormalizedMovementInput
  ): Promise<{
    amountOriginal: Prisma.Decimal;
    amountBase: Prisma.Decimal | null;
    fxRateUsed: Prisma.Decimal | null;
    fxRateAt: Date | null;
    isEstimated: boolean;
    missingCode: string | null;
  }> => {
    const amountOriginal = toDecimal(m.amount);

    if (m.accountBadgeId === baseBadge.id) {
      return {
        amountOriginal,
        amountBase: amountOriginal,
        fxRateUsed: new Prisma.Decimal(1),
        fxRateAt: m.fxRateAt ?? m.datePurchase,
        isEstimated: false,
        missingCode: null,
      };
    }

    // Use persisted snapshot whenever it matches the requested baseBadge (mandatory for closed periods)
    if (m.amountBase !== null && m.baseBadgeId === baseBadge.id) {
      return {
        amountOriginal,
        amountBase: toDecimal(m.amountBase),
        fxRateUsed: m.fxRateUsed !== null ? toDecimal(m.fxRateUsed) : null,
        fxRateAt: m.fxRateAt,
        isEstimated: false,
        missingCode: null,
      };
    }

    // Closed period must NOT recalculate with live FX
    if (closed) {
      return {
        amountOriginal,
        amountBase: null,
        fxRateUsed: null,
        fxRateAt: null,
        isEstimated: false,
        missingCode: m.accountBadge.code,
      };
    }

    // Open period fallback: fetch live/estimated rate
    const fx = await fxService.getRate(m.accountBadgeId, baseBadge.id, m.datePurchase, {
      allowEstimatedFallback: true,
    });
    if (!fx) {
      return {
        amountOriginal,
        amountBase: null,
        fxRateUsed: null,
        fxRateAt: null,
        isEstimated: true,
        missingCode: m.accountBadge.code,
      };
    }

    return {
      amountOriginal,
      amountBase: amountOriginal.mul(fx.rate),
      fxRateUsed: fx.rate,
      fxRateAt: fx.fxRateAt,
      isEstimated: fx.isEstimated || fx.source !== "identity",
      missingCode: null,
    };
  };

  let totalPlannedExpenses = ZERO;
  let totalSpentExpenses = ZERO;
  let totalPlannedIncomes = ZERO;
  let totalEarnedIncomes = ZERO;

  const consolidated: ConsolidatedBudgetItem[] = [];

  for (const [key, groupBudgets] of consolidatedGroups.entries()) {
    const first = groupBudgets[0];
    const groupMissingFx = new Set<string>();
    let groupHasEstimated = false;

    const breakdownMap = new Map<
      string,
      {
        budgetId: string | null;
        badge: BadgeRef;
        plannedOriginal: Prisma.Decimal;
        spentOriginal: Prisma.Decimal;
        plannedBase: Prisma.Decimal;
        spentBase: Prisma.Decimal;
        fxRateUsed: Prisma.Decimal | null;
        fxRateAt: Date | null;
        isEstimated: boolean;
      }
    >();

    let signedPlannedBaseTotal = ZERO;
    let signedSpentBaseTotal = ZERO;

    const ensureBadgeEntry = (badge: BadgeRef) => {
      let entry = breakdownMap.get(badge.id);
      if (!entry) {
        entry = {
          budgetId: null,
          badge,
          plannedOriginal: ZERO,
          spentOriginal: ZERO,
          plannedBase: ZERO,
          spentBase: ZERO,
          fxRateUsed: null,
          fxRateAt: null,
          isEstimated: false,
        };
        breakdownMap.set(badge.id, entry);
      }
      return entry;
    };

    for (const b of groupBudgets) {
      const resolved = await resolveBudgetBase(b);
      const entry = ensureBadgeEntry(b.badge);
      entry.budgetId = b.id;
      entry.plannedOriginal = entry.plannedOriginal.add(resolved.scaledOriginal);

      if (resolved.missingCode) {
        groupMissingFx.add(resolved.missingCode);
        globalMissingFx.add(resolved.missingCode);
      }
      if (resolved.scaledBase !== null) {
        entry.plannedBase = entry.plannedBase.add(resolved.scaledBase);
        signedPlannedBaseTotal = signedPlannedBaseTotal.add(resolved.scaledBase);
      }
      if (resolved.fxRateUsed !== null) {
        entry.fxRateUsed = resolved.fxRateUsed;
      }
      if (resolved.fxRateAt !== null) {
        entry.fxRateAt = resolved.fxRateAt;
      }
      if (resolved.isEstimated) {
        entry.isEstimated = true;
        groupHasEstimated = true;
        globalHasEstimated = true;
      }
    }

    // Aggregate eligible movements for this category (across all currencies!)
    const catMovements = movementsByCategory.get(first.categoryId) ?? [];
    for (const m of catMovements) {
      const resolved = await resolveMovementBase(m);
      const entry = ensureBadgeEntry(m.accountBadge);
      entry.spentOriginal = entry.spentOriginal.add(resolved.amountOriginal);

      if (resolved.missingCode) {
        groupMissingFx.add(resolved.missingCode);
        globalMissingFx.add(resolved.missingCode);
      }
      if (resolved.amountBase !== null) {
        entry.spentBase = entry.spentBase.add(resolved.amountBase);
        signedSpentBaseTotal = signedSpentBaseTotal.add(resolved.amountBase);
      }
      if (entry.fxRateUsed === null && resolved.fxRateUsed !== null) {
        entry.fxRateUsed = resolved.fxRateUsed;
      }
      if (entry.fxRateAt === null && resolved.fxRateAt !== null) {
        entry.fxRateAt = resolved.fxRateAt;
      }
      if (resolved.isEstimated) {
        entry.isEstimated = true;
        groupHasEstimated = true;
        globalHasEstimated = true;
      }
    }

    // Decision 4: determine flow type from sign, return positive magnitudes
    const isIncome = signedPlannedBaseTotal.gt(0);
    const type: BudgetFlowType = isIncome ? "income" : "expense";
    const consolidatedBudgetBaseDec = signedPlannedBaseTotal.abs();
    const consolidatedSpentBaseDec = signedSpentBaseTotal.abs();
    const differenceBaseDec = consolidatedBudgetBaseDec.sub(
      consolidatedSpentBaseDec
    );

    const percentage = consolidatedBudgetBaseDec.gt(0)
      ? Number(
          consolidatedSpentBaseDec
            .div(consolidatedBudgetBaseDec)
            .mul(100)
            .toFixed(2)
        )
      : 0;

    const status = computeBudgetStatus(percentage, fxTolerancePct);

    if (type === "expense") {
      totalPlannedExpenses = totalPlannedExpenses.add(consolidatedBudgetBaseDec);
      totalSpentExpenses = totalSpentExpenses.add(consolidatedSpentBaseDec);
    } else {
      totalPlannedIncomes = totalPlannedIncomes.add(consolidatedBudgetBaseDec);
      totalEarnedIncomes = totalEarnedIncomes.add(consolidatedSpentBaseDec);
    }

    const rateType: FxRateType = closed
      ? "historical"
      : groupHasEstimated
        ? "estimated"
        : "locked";

    const breakdownByBadge: BadgeBreakdownItem[] = Array.from(
      breakdownMap.values()
    ).map((entry) => ({
      budgetId: entry.budgetId,
      badgeId: entry.badge.id,
      badgeCode: entry.badge.code,
      badgeSymbol: entry.badge.symbol,
      badgeFlag: entry.badge.flag,
      plannedOriginal: round2(entry.plannedOriginal),
      spentOriginal: round2(entry.spentOriginal),
      plannedBase: round2(entry.plannedBase),
      spentBase: round2(entry.spentBase),
      fxRateUsed:
        entry.fxRateUsed !== null
          ? Number(entry.fxRateUsed.toDecimalPlaces(8).toString())
          : null,
      fxRateAt: entry.fxRateAt ? entry.fxRateAt.toISOString() : null,
      isEstimated: entry.isEstimated,
    }));

    consolidated.push({
      key,
      budgetIds: groupBudgets.map((b) => b.id),
      year: first.year,
      month,
      categoryId: first.categoryId,
      periodId: first.periodId,
      category: first.category,
      period: first.period,
      baseBadgeId: baseBadge.id,
      baseBadge,
      isConsolidated: true,
      type,
      consolidatedBudgetBase: round2(consolidatedBudgetBaseDec),
      consolidatedSpentBase: round2(consolidatedSpentBaseDec),
      differenceBase: round2(differenceBaseDec),
      percentage,
      status,
      breakdownByBadge,
      fxMetadata: {
        rateType,
        isClosedPeriod: closed,
        asOfDate,
        tolerancePct: fxTolerancePct,
        missingFxBadges: Array.from(groupMissingFx),
      },
    });
  }

  // Isolated budgets (isConsolidated = false): excluded from global totals
  const isolated: IsolatedBudgetItem[] = [];
  if (includeIsolated) {
    for (const b of isolatedBudgets) {
      const scaledPlannedOriginal = scaleBudgetAmount(
        toDecimal(b.amount),
        b.period.name,
        month
      );
      const catMovements = (movementsByCategory.get(b.categoryId) ?? []).filter(
        (m) => m.accountBadgeId === b.badgeId
      );

      let spentOriginalDec = ZERO;
      for (const m of catMovements) {
        spentOriginalDec = spentOriginalDec.add(toDecimal(m.amount));
      }

      const type: BudgetFlowType = scaledPlannedOriginal.gt(0)
        ? "income"
        : "expense";
      const plannedAbs = scaledPlannedOriginal.abs();
      const spentAbs = spentOriginalDec.abs();
      const percentage = plannedAbs.gt(0)
        ? Number(spentAbs.div(plannedAbs).mul(100).toFixed(2))
        : 0;

      const resolvedBudget = await resolveBudgetBase(b);
      const spentBase =
        resolvedBudget.fxRateUsed !== null
          ? round2(spentAbs.mul(resolvedBudget.fxRateUsed))
          : null;

      isolated.push({
        id: b.id,
        year: b.year,
        month,
        categoryId: b.categoryId,
        periodId: b.periodId,
        category: b.category,
        period: b.period,
        badgeId: b.badgeId,
        badge: b.badge,
        baseBadgeId: baseBadge.id,
        isConsolidated: false,
        type,
        plannedOriginal: round2(plannedAbs),
        spentOriginal: round2(spentAbs),
        differenceOriginal: round2(plannedAbs.sub(spentAbs)),
        plannedBase:
          resolvedBudget.scaledBase !== null
            ? round2(resolvedBudget.scaledBase.abs())
            : null,
        spentBase,
        fxRateUsed:
          resolvedBudget.fxRateUsed !== null
            ? Number(resolvedBudget.fxRateUsed.toDecimalPlaces(8).toString())
            : null,
        fxRateAt: resolvedBudget.fxRateAt
          ? resolvedBudget.fxRateAt.toISOString()
          : null,
        percentage,
        status: computeBudgetStatus(percentage, fxTolerancePct),
      });
    }
  }

  const expenseExecutionPct = totalPlannedExpenses.gt(0)
    ? Number(
        totalSpentExpenses.div(totalPlannedExpenses).mul(100).toFixed(2)
      )
    : 0;

  const netPlanned = totalPlannedIncomes.sub(totalPlannedExpenses);
  const netActual = totalEarnedIncomes.sub(totalSpentExpenses);

  const globalRateType: FxRateType = closed
    ? "historical"
    : globalHasEstimated
      ? "estimated"
      : "locked";

  return {
    baseBadgeId: baseBadge.id,
    baseBadge,
    year,
    month,
    periodMode,
    isClosedPeriod: closed,
    fxTolerancePct,
    summary: {
      totalPlannedExpensesBase: round2(totalPlannedExpenses),
      totalSpentExpensesBase: round2(totalSpentExpenses),
      totalPlannedIncomesBase: round2(totalPlannedIncomes),
      totalEarnedIncomesBase: round2(totalEarnedIncomes),
      netPlannedBase: round2(netPlanned),
      netActualBase: round2(netActual),
      expenseExecutionPct,
      status: computeBudgetStatus(expenseExecutionPct, fxTolerancePct),
    },
    consolidated,
    isolated,
    fxMetadata: {
      rateType: globalRateType,
      isClosedPeriod: closed,
      asOfDate,
      tolerancePct: fxTolerancePct,
      missingFxBadges: Array.from(globalMissingFx),
    },
  };
}
