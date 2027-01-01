import test from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import {
  calculateConsolidatedBudgets,
  NormalizedBudgetInput,
  NormalizedMovementInput,
} from "../packages/budget/application/budget-consolidation.service";
import type { BadgeRef, FxResolution, IFxService } from "../packages/fx/domain/fx";

const USD: BadgeRef = { id: "badge-usd", code: "USD", name: "US Dollar", symbol: "$", flag: "🇺🇸" };
const COP: BadgeRef = { id: "badge-cop", code: "COP", name: "Colombian Peso", symbol: "$", flag: "🇨🇴" };
const EUR: BadgeRef = { id: "badge-eur", code: "EUR", name: "Euro", symbol: "€", flag: "🇪🇺" };

const PERIOD_MONTHLY = { id: "period-monthly", name: "Monthly" };
const CAT_FOOD = { id: "cat-food", name: "Alimentación", color: "#10b981", icon: "restaurant" };
const CAT_TRAVEL = { id: "cat-travel", name: "Viaje Europa", color: "#f59e0b", icon: "flight" };
const CAT_FEE = { id: "cat-fee", name: "Comisiones", color: "#ef4444", icon: "receipt" };

function createMockFx(rates: Record<string, number>): Pick<IFxService, "getRate"> {
  return {
    async getRate(fromBadgeId: string, toBadgeId: string, date: Date = new Date()): Promise<FxResolution | null> {
      if (fromBadgeId === toBadgeId) {
        return { rate: new Prisma.Decimal(1), fxRateAt: date, source: "identity", isEstimated: false };
      }
      const key = `${fromBadgeId}->${toBadgeId}`;
      const r = rates[key];
      if (r === undefined) return null;
      return {
        rate: new Prisma.Decimal(r),
        fxRateAt: date,
        source: "db_exact",
        isEstimated: false,
      };
    },
  };
}

function makeBudget(overrides: Partial<NormalizedBudgetInput>): NormalizedBudgetInput {
  return {
    id: overrides.id ?? "b-1",
    userId: overrides.userId ?? "u-1",
    categoryId: overrides.categoryId ?? CAT_FOOD.id,
    periodId: overrides.periodId ?? PERIOD_MONTHLY.id,
    year: overrides.year ?? 2027,
    amount: overrides.amount ?? -500,
    badgeId: overrides.badgeId ?? USD.id,
    isConsolidated: overrides.isConsolidated ?? true,
    baseBadgeId: overrides.baseBadgeId ?? null,
    amountBase: overrides.amountBase ?? null,
    fxRateUsed: overrides.fxRateUsed ?? null,
    fxRateAt: overrides.fxRateAt ?? null,
    createdAt: overrides.createdAt ?? new Date("2027-01-01T00:00:00Z"),
    badge: overrides.badge ?? USD,
    period: overrides.period ?? PERIOD_MONTHLY,
    category: overrides.category ?? CAT_FOOD,
  };
}

function makeMovement(overrides: Partial<NormalizedMovementInput>): NormalizedMovementInput {
  return {
    id: overrides.id ?? "m-1",
    userId: overrides.userId ?? "u-1",
    categoryId: overrides.categoryId ?? CAT_FOOD.id,
    accountId: overrides.accountId ?? "acc-1",
    accountBadgeId: overrides.accountBadgeId ?? USD.id,
    accountBadge: overrides.accountBadge ?? USD,
    amount: overrides.amount ?? -100,
    baseBadgeId: overrides.baseBadgeId ?? null,
    amountBase: overrides.amountBase ?? null,
    fxRateUsed: overrides.fxRateUsed ?? null,
    fxRateAt: overrides.fxRateAt ?? null,
    datePurchase: overrides.datePurchase ?? new Date("2027-01-10T00:00:00Z"),
    transferId: overrides.transferId ?? null,
    groupCategoryName: overrides.groupCategoryName ?? "Gastos Fijos",
  };
}

test("1. Category with expenses in multiple badgeId consolidates into base currency with breakdown", async () => {
  const fx = createMockFx({
    [`${COP.id}->${USD.id}`]: 0.00025, // 4000 COP = 1 USD
  });

  const budgets: NormalizedBudgetInput[] = [
    makeBudget({ id: "b-usd", badgeId: USD.id, badge: USD, amount: -500, baseBadgeId: USD.id, amountBase: -500, fxRateUsed: 1 }),
    makeBudget({ id: "b-cop", badgeId: COP.id, badge: COP, amount: -2000000, baseBadgeId: USD.id, amountBase: -500, fxRateUsed: 0.00025 }),
  ];

  const movements: NormalizedMovementInput[] = [
    makeMovement({ id: "m-usd", accountBadgeId: USD.id, accountBadge: USD, amount: -200, baseBadgeId: USD.id, amountBase: -200, fxRateUsed: 1 }),
    makeMovement({ id: "m-cop", accountBadgeId: COP.id, accountBadge: COP, amount: -1600000, baseBadgeId: USD.id, amountBase: -400, fxRateUsed: 0.00025 }),
  ];

  const res = await calculateConsolidatedBudgets({
    budgets,
    movements,
    baseBadge: USD,
    year: 2027,
    month: 1,
    fxService: fx,
    now: new Date("2027-01-15T12:00:00Z"),
  });

  assert.equal(res.consolidated.length, 1);
  const food = res.consolidated[0];
  assert.equal(food.type, "expense");
  assert.equal(food.consolidatedBudgetBase, 1000); // 500 + 500
  assert.equal(food.consolidatedSpentBase, 600); // 200 + 400
  assert.equal(food.percentage, 60);
  assert.equal(food.status, "ok");
  assert.equal(food.breakdownByBadge.length, 2);
  assert.equal(res.summary.totalPlannedExpensesBase, 1000);
  assert.equal(res.summary.totalSpentExpensesBase, 600);

  const copRow = food.breakdownByBadge.find((b) => b.badgeCode === "COP");
  assert.ok(copRow);
  assert.equal(copRow.plannedOriginal, -2000000);
  assert.equal(copRow.spentOriginal, -1600000);
  assert.equal(copRow.plannedBase, -500);
  assert.equal(copRow.spentBase, -400);
});

test("2. Closed month uses historical snapshot and does NOT change when live FX fluctuates", async () => {
  // Live FX moved wildly (EUR->USD = 2.5 instead of historical 1.1)
  const volatileFx = createMockFx({
    [`${EUR.id}->${USD.id}`]: 2.5,
  });

  const closedBudgets = [
    makeBudget({
      id: "b-closed",
      year: 2026,
      badgeId: EUR.id,
      badge: EUR,
      amount: -100,
      baseBadgeId: USD.id,
      amountBase: -110,
      fxRateUsed: 1.1,
      fxRateAt: new Date("2026-12-01T00:00:00Z"),
    }),
  ];

  const closedMovements = [
    makeMovement({
      id: "m-closed",
      accountBadgeId: EUR.id,
      accountBadge: EUR,
      amount: -50,
      baseBadgeId: USD.id,
      amountBase: -55,
      fxRateUsed: 1.1,
      fxRateAt: new Date("2026-12-10T00:00:00Z"),
      datePurchase: new Date("2026-12-10T00:00:00Z"),
    }),
  ];

  const res = await calculateConsolidatedBudgets({
    budgets: closedBudgets,
    movements: closedMovements,
    baseBadge: USD,
    year: 2026,
    month: 12,
    fxService: volatileFx,
    now: new Date("2027-01-15T12:00:00Z"),
  });

  assert.equal(res.isClosedPeriod, true);
  assert.equal(res.fxMetadata.rateType, "historical");
  assert.equal(res.consolidated[0].consolidatedBudgetBase, 110);
  assert.equal(res.consolidated[0].consolidatedSpentBase, 55);
  assert.equal(res.consolidated[0].percentage, 50);
});

test("3. Internal multi-currency transfer is excluded from budgeted spent, explicit fee is included", async () => {
  const fx = createMockFx({ [`${COP.id}->${USD.id}`]: 0.00025 });

  const budgets = [
    makeBudget({ id: "b-fee", categoryId: CAT_FEE.id, category: CAT_FEE, amount: -50, badgeId: USD.id, badge: USD }),
  ];

  const movements = [
    // Internal transfer leg (excluded)
    makeMovement({
      id: "m-tr-out",
      categoryId: CAT_FEE.id,
      accountBadgeId: USD.id,
      accountBadge: USD,
      amount: -500,
      transferId: "m-tr-in",
      groupCategoryName: "Transferencia",
    }),
    // Explicit bank FX fee (included)
    makeMovement({
      id: "m-fee",
      categoryId: CAT_FEE.id,
      accountBadgeId: USD.id,
      accountBadge: USD,
      amount: -15,
      transferId: null,
      groupCategoryName: "Gastos Personales",
    }),
  ];

  const res = await calculateConsolidatedBudgets({
    budgets,
    movements,
    baseBadge: USD,
    year: 2027,
    month: 1,
    fxService: fx,
    now: new Date("2027-01-15T12:00:00Z"),
  });

  assert.equal(res.consolidated[0].consolidatedSpentBase, 15);
  assert.equal(res.consolidated[0].percentage, 30);
});

test("4. Budget with isConsolidated=false is excluded from global totals and returned in isolated", async () => {
  const fx = createMockFx({ [`${EUR.id}->${USD.id}`]: 1.1 });

  const budgets = [
    makeBudget({ id: "b-global", categoryId: CAT_FOOD.id, category: CAT_FOOD, amount: -400, isConsolidated: true }),
    makeBudget({ id: "b-isolated", categoryId: CAT_TRAVEL.id, category: CAT_TRAVEL, badgeId: EUR.id, badge: EUR, amount: -1000, isConsolidated: false }),
  ];

  const movements = [
    makeMovement({ id: "m-global", categoryId: CAT_FOOD.id, amount: -100 }),
    makeMovement({ id: "m-travel", categoryId: CAT_TRAVEL.id, accountBadgeId: EUR.id, accountBadge: EUR, amount: -250 }),
  ];

  const res = await calculateConsolidatedBudgets({
    budgets,
    movements,
    baseBadge: USD,
    year: 2027,
    month: 1,
    fxService: fx,
    now: new Date("2027-01-15T12:00:00Z"),
  });

  assert.equal(res.summary.totalPlannedExpensesBase, 400);
  assert.equal(res.summary.totalSpentExpensesBase, 100);
  assert.equal(res.consolidated.length, 1);
  assert.equal(res.isolated.length, 1);
  assert.equal(res.isolated[0].isConsolidated, false);
  assert.equal(res.isolated[0].plannedOriginal, 1000);
  assert.equal(res.isolated[0].spentOriginal, 250);
  assert.equal(res.isolated[0].percentage, 25);
});

test("5. FX tolerance threshold (2%) and missing FX rate warning", async () => {
  // Missing EUR->USD rate must be reported in missingFxBadges (never fabricated as 1)
  const fx = createMockFx({});

  const budgets = [
    makeBudget({ id: "b-tol", categoryId: CAT_FOOD.id, category: CAT_FOOD, amount: -100 }),
    makeBudget({ id: "b-miss", categoryId: CAT_TRAVEL.id, category: CAT_TRAVEL, badgeId: EUR.id, badge: EUR, amount: -200 }),
  ];

  const movements = [
    makeMovement({ id: "m-tol", categoryId: CAT_FOOD.id, amount: -101.5 }), // 101.5% -> within_fx_tolerance
  ];

  const res = await calculateConsolidatedBudgets({
    budgets,
    movements,
    baseBadge: USD,
    year: 2027,
    month: 1,
    fxTolerancePct: 2,
    fxService: fx,
    now: new Date("2027-01-15T12:00:00Z"),
  });

  const food = res.consolidated.find((c) => c.categoryId === CAT_FOOD.id);
  assert.ok(food);
  assert.equal(food.status, "within_fx_tolerance");

  assert.ok(res.fxMetadata.missingFxBadges.includes("EUR"));
});
