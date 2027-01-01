import test from "node:test";
import assert from "node:assert/strict";
import {
  AccountingFxRateLookupValue,
  buildAccountingReport,
  resolveAccountingPeriod,
} from "../packages/report/application/accounting-report.service";
import { AccountingBadgeRef } from "../packages/report/domain/accounting";

const COP_BADGE: AccountingBadgeRef = {
  id: "badge-cop",
  code: "COP",
  name: "Peso Colombiano",
  symbol: "$",
  flag: "🇨🇴",
};

test("1. resolveAccountingPeriod distinguishes closed year vs year in progress", () => {
  const now = new Date("2027-06-15T14:30:00.000Z");

  const closed = resolveAccountingPeriod(2026, now);
  assert.equal(closed.periodStartYmd, "2026-01-01");
  assert.equal(closed.cutoffDateYmd, "2026-12-31");
  assert.equal(closed.isYearInProgress, false);
  assert.equal(closed.cutoffMonth, 12);

  const inProgress = resolveAccountingPeriod(2027, now);
  assert.equal(inProgress.periodStartYmd, "2027-01-01");
  assert.equal(inProgress.cutoffDateYmd, "2027-06-15");
  assert.equal(inProgress.isYearInProgress, true);
  assert.equal(inProgress.cutoffMonth, 6);

  const future = resolveAccountingPeriod(2028, now);
  assert.equal(future.periodStartYmd, "2028-01-01");
  assert.equal(future.cutoffDateYmd, "2028-12-31");
  assert.equal(future.isYearInProgress, false);
  assert.equal(future.cutoffMonth, 12);
});

test("2. Balance sheet classifies assets, liabilities, investment fallbacks, and heritage mode", () => {
  const period = resolveAccountingPeriod(
    2026,
    new Date("2027-01-01T12:00:00.000Z")
  );
  const cutoffRates = new Map<string, AccountingFxRateLookupValue | null>([
    ["badge-usd", { rate: 4000, isEstimated: false }],
  ]);

  const reportComercial = buildAccountingReport({
    period,
    heritageValuation: "comercial",
    baseBadge: COP_BADGE,
    accounts: [
      {
        id: "acc-bank",
        name: "Cuenta Ahorros",
        accountType: "Ahorros",
        badgeId: "badge-cop",
        badgeCode: "COP",
        badgeSymbol: "$",
        initAmount: 1_000_000,
        movementSumAtCutoff: 4_000_000,
      },
      {
        id: "acc-card",
        name: "Tarjeta Crédito",
        accountType: "Crédito",
        badgeId: "badge-cop",
        badgeCode: "COP",
        badgeSymbol: "$",
        initAmount: 0,
        movementSumAtCutoff: -1_500_000,
      },
      {
        id: "acc-zero",
        name: "Cuenta Vacía",
        accountType: "Efectivo",
        badgeId: "badge-cop",
        badgeCode: "COP",
        badgeSymbol: "$",
        initAmount: 0,
        movementSumAtCutoff: 0,
      },
    ],
    investments: [
      {
        id: "inv-app",
        name: "ETF Global",
        badgeId: "badge-usd",
        badgeCode: "USD",
        badgeSymbol: "$",
        initAmount: 1000,
        dateInvestment: new Date("2025-05-01T00:00:00.000Z"),
        // Ordered descending
        appreciations: [
          {
            amount: 1500,
            dateAppreciation: new Date("2026-12-20T00:00:00.000Z"),
          },
          {
            amount: 1100,
            dateAppreciation: new Date("2025-12-28T00:00:00.000Z"),
          },
        ],
        capitalMovements: [
          {
            amount: -200, // contribution in 2026
            datePurchase: new Date("2026-03-10T00:00:00.000Z"),
          },
        ],
      },
      {
        id: "inv-fallback",
        name: "CDT Local",
        badgeId: "badge-cop",
        badgeCode: "COP",
        badgeSymbol: "$",
        initAmount: 2_000_000,
        dateInvestment: new Date("2026-02-01T00:00:00.000Z"),
        appreciations: [],
        capitalMovements: [
          {
            amount: -500_000, // contribution -> fallback becomes 2,500,000
            datePurchase: new Date("2026-06-01T00:00:00.000Z"),
          },
        ],
      },
    ],
    heritages: [
      {
        id: "her-apt",
        name: "Apartamento",
        badgeId: "badge-cop",
        badgeCode: "COP",
        badgeSymbol: "$",
        comercialAmount: 300_000_000,
        legalAmount: 180_000_000,
      },
    ],
    periodMovements: [],
    cutoffRateLookup: cutoffRates,
    movementRateLookup: new Map(),
  });

  // Assets: 5,000,000 (bank) + (1500*4000=6,000,000 + 2,500,000 = 8,500,000) + 300,000,000 = 313,500,000
  assert.equal(reportComercial.balanceSheet.currentAssetsTotalBase, 5_000_000);
  assert.equal(reportComercial.balanceSheet.currentAssets.length, 1);
  assert.equal(reportComercial.balanceSheet.investmentsTotalBase, 8_500_000);
  assert.equal(reportComercial.balanceSheet.fixedAssetsTotalBase, 300_000_000);
  assert.equal(reportComercial.balanceSheet.totalAssetsBase, 313_500_000);
  assert.equal(reportComercial.balanceSheet.liabilities.length, 1);
  assert.equal(reportComercial.balanceSheet.totalLiabilitiesBase, 1_500_000);
  assert.equal(reportComercial.balanceSheet.netWorthBase, 312_000_000);
  assert.equal(
    reportComercial.balanceSheet.totalAssetsBase -
      reportComercial.balanceSheet.totalLiabilitiesBase,
    reportComercial.balanceSheet.netWorthBase
  );

  // Valuation change for ETF Global: 1500 - 1100 - 200 = 200 USD * 4000 = 800,000 COP
  // Valuation change for CDT Local: fallback 2,500,000 - init 2,000,000 - contribution 500,000 = 0 COP
  assert.equal(
    reportComercial.incomeStatement.investmentValuationChangeBase,
    800_000
  );

  // Now check legal valuation mode
  const reportLegal = buildAccountingReport({
    period,
    heritageValuation: "legal",
    baseBadge: COP_BADGE,
    accounts: [],
    investments: [],
    heritages: [
      {
        id: "her-apt",
        name: "Apartamento",
        badgeId: "badge-cop",
        badgeCode: "COP",
        badgeSymbol: "$",
        comercialAmount: 300_000_000,
        legalAmount: 180_000_000,
      },
    ],
    periodMovements: [],
    cutoffRateLookup: new Map(),
    movementRateLookup: new Map(),
  });

  assert.equal(reportLegal.balanceSheet.fixedAssetsTotalBase, 180_000_000);
  assert.equal(reportLegal.meta.heritageValuation, "legal");
});

test("3. Income statement excludes transfers, separates capital flows from returns, and computes monthly breakdown", () => {
  const period = resolveAccountingPeriod(
    2027,
    new Date("2027-03-20T12:00:00.000Z")
  );

  const report = buildAccountingReport({
    period,
    heritageValuation: "comercial",
    baseBadge: COP_BADGE,
    accounts: [],
    investments: [],
    heritages: [],
    periodMovements: [
      // Income Jan
      {
        amount: 10_000_000,
        datePurchase: new Date("2027-01-15T12:00:00.000Z"),
        badgeId: "badge-cop",
        badgeCode: "COP",
        baseBadgeId: "badge-cop",
        amountBase: 10_000_000,
        fxRateUsed: 1,
        transferId: null,
        investmentId: null,
        addWithdrawal: false,
        category: {
          id: "cat-salary",
          name: "Salario",
          color: "#10B981",
          icon: "payments",
          groupName: "Ingresos",
        },
      },
      // Fixed Expense Jan
      {
        amount: -3_000_000,
        datePurchase: new Date("2027-01-20T12:00:00.000Z"),
        badgeId: "badge-cop",
        badgeCode: "COP",
        baseBadgeId: "badge-cop",
        amountBase: -3_000_000,
        fxRateUsed: 1,
        transferId: null,
        investmentId: null,
        addWithdrawal: false,
        category: {
          id: "cat-rent",
          name: "Arriendo",
          color: "#3B82F6",
          icon: "home",
          groupName: "Gastos Fijos",
        },
      },
      // Variable Expense Feb
      {
        amount: -1_000_000,
        datePurchase: new Date("2027-02-05T12:00:00.000Z"),
        badgeId: "badge-cop",
        badgeCode: "COP",
        baseBadgeId: "badge-cop",
        amountBase: -1_000_000,
        fxRateUsed: 1,
        transferId: null,
        investmentId: null,
        addWithdrawal: false,
        category: {
          id: "cat-dining",
          name: "Restaurantes",
          color: "#F59E0B",
          icon: "restaurant",
          groupName: "Gastos Personales",
        },
      },
      // Internal Transfer (must be excluded)
      {
        amount: -5_000_000,
        datePurchase: new Date("2027-02-10T12:00:00.000Z"),
        badgeId: "badge-cop",
        badgeCode: "COP",
        baseBadgeId: "badge-cop",
        amountBase: -5_000_000,
        fxRateUsed: 1,
        transferId: "pair-1",
        investmentId: null,
        addWithdrawal: false,
        category: {
          id: "cat-transfer",
          name: "Transferencia",
          color: "#64748B",
          icon: "swap_horiz",
          groupName: "Transferencia",
        },
      },
      // Capital contribution to investment (addWithdrawal = true, negative)
      {
        amount: -2_000_000,
        datePurchase: new Date("2027-02-15T12:00:00.000Z"),
        badgeId: "badge-cop",
        badgeCode: "COP",
        baseBadgeId: "badge-cop",
        amountBase: -2_000_000,
        fxRateUsed: 1,
        transferId: null,
        investmentId: "inv-1",
        addWithdrawal: true,
        category: {
          id: "cat-inv",
          name: "Inversión",
          color: "#6366F1",
          icon: "trending_up",
          groupName: "Ahorros",
        },
      },
      // Realized dividend/yield (addWithdrawal = false, positive)
      {
        amount: 400_000,
        datePurchase: new Date("2027-03-01T12:00:00.000Z"),
        badgeId: "badge-cop",
        badgeCode: "COP",
        baseBadgeId: "badge-cop",
        amountBase: 400_000,
        fxRateUsed: 1,
        transferId: null,
        investmentId: "inv-1",
        addWithdrawal: false,
        category: {
          id: "cat-yield",
          name: "Dividendos",
          color: "#22C55E",
          icon: "savings",
          groupName: "Ingresos",
        },
      },
    ],
    cutoffRateLookup: new Map(),
    movementRateLookup: new Map(),
  });

  const { incomeStatement, summary } = report;
  assert.equal(incomeStatement.totalIncomeBase, 10_000_000);
  assert.equal(incomeStatement.totalFixedExpensesBase, 3_000_000);
  assert.equal(incomeStatement.totalVariableExpensesBase, 1_000_000);
  assert.equal(incomeStatement.totalOperatingExpensesBase, 4_000_000);
  assert.equal(incomeStatement.operatingIncomeBase, 6_000_000);
  assert.equal(incomeStatement.netInvestmentContributionsBase, 2_000_000);
  assert.equal(incomeStatement.realizedInvestmentReturnsBase, 400_000);
  assert.equal(incomeStatement.netIncomeBase, 6_400_000);
  assert.equal(summary.savingsRate, 60);

  // Cutoff is March 2027 -> 3 months
  assert.equal(incomeStatement.monthlyBreakdown.length, 3);
  assert.equal(incomeStatement.monthlyBreakdown[0].label, "Ene");
  assert.equal(incomeStatement.monthlyBreakdown[0].incomeBase, 10_000_000);
  assert.equal(incomeStatement.monthlyBreakdown[0].fixedExpensesBase, 3_000_000);
  assert.equal(incomeStatement.monthlyBreakdown[1].label, "Feb");
  assert.equal(
    incomeStatement.monthlyBreakdown[1].variableExpensesBase,
    1_000_000
  );
  assert.equal(incomeStatement.monthlyBreakdown[2].label, "Mar");

  // Monthly sums match annual totals
  const sumMonthlyIncome = incomeStatement.monthlyBreakdown.reduce(
    (acc, m) => acc + m.incomeBase,
    0
  );
  const sumMonthlyExpenses = incomeStatement.monthlyBreakdown.reduce(
    (acc, m) => acc + m.totalExpensesBase,
    0
  );
  assert.equal(sumMonthlyIncome, incomeStatement.totalIncomeBase);
  assert.equal(sumMonthlyExpenses, incomeStatement.totalOperatingExpensesBase);
});

test("4. Multi-currency preserves historical snapshot and reports missing/estimated FX rates", () => {
  const period = resolveAccountingPeriod(
    2026,
    new Date("2027-01-01T12:00:00.000Z")
  );
  const cutoffRates = new Map<string, AccountingFxRateLookupValue | null>([
    ["badge-usd", { rate: 4100, isEstimated: true }],
    ["badge-ars", null],
  ]);
  const movementRates = new Map<string, AccountingFxRateLookupValue | null>([
    ["badge-usd:2026-05-10", { rate: 4200, isEstimated: true }],
    ["badge-usd:2026-04-01", { rate: 9999, isEstimated: true }], // must be ignored due to snapshot
  ]);

  const report = buildAccountingReport({
    period,
    heritageValuation: "comercial",
    baseBadge: COP_BADGE,
    accounts: [
      {
        id: "acc-usd",
        name: "Cuenta USD",
        accountType: "Ahorros",
        badgeId: "badge-usd",
        badgeCode: "USD",
        badgeSymbol: "$",
        initAmount: 100,
        movementSumAtCutoff: 0,
      },
      {
        id: "acc-ars",
        name: "Cuenta ARS",
        accountType: "Efectivo",
        badgeId: "badge-ars",
        badgeCode: "ARS",
        badgeSymbol: "$",
        initAmount: 5000,
        movementSumAtCutoff: 0,
      },
    ],
    investments: [],
    heritages: [],
    periodMovements: [
      // Historical snapshot must win (390,000 COP instead of 999,900 COP)
      {
        amount: -100,
        datePurchase: new Date("2026-04-01T12:00:00.000Z"),
        badgeId: "badge-usd",
        badgeCode: "USD",
        baseBadgeId: "badge-cop",
        amountBase: -390_000,
        fxRateUsed: 3900,
        transferId: null,
        investmentId: null,
        addWithdrawal: false,
        category: {
          id: "cat-soft",
          name: "Software",
          color: "#0EA5E9",
          icon: "computer",
          groupName: "Gastos Personales",
        },
      },
      // No snapshot -> uses movementRates lookup (50 * 4200 = 210,000)
      {
        amount: -50,
        datePurchase: new Date("2026-05-10T12:00:00.000Z"),
        badgeId: "badge-usd",
        badgeCode: "USD",
        baseBadgeId: null,
        amountBase: null,
        fxRateUsed: null,
        transferId: null,
        investmentId: null,
        addWithdrawal: false,
        category: {
          id: "cat-soft",
          name: "Software",
          color: "#0EA5E9",
          icon: "computer",
          groupName: "Gastos Personales",
        },
      },
    ],
    cutoffRateLookup: cutoffRates,
    movementRateLookup: movementRates,
  });

  assert.equal(report.balanceSheet.currentAssetsTotalBase, 410_000);
  assert.equal(report.incomeStatement.totalVariableExpensesBase, 600_000);
  assert.equal(report.meta.hasEstimatedRates, true);
  assert.deepEqual(report.meta.missingFxBadges, ["ARS"]);
  assert.equal(report.meta.fxRatesUsed.length, 1);
  assert.equal(report.meta.fxRatesUsed[0].code, "USD");
  assert.equal(report.meta.fxRatesUsed[0].rate, 4100);
});
