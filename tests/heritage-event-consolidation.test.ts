import test from "node:test";
import assert from "node:assert/strict";
import {
  consolidateHeritageBalances,
  consolidateHeritageDetail,
  resolveHeritageFxDate,
  ConsolidatedBadgeRef,
  FxRateLookupValue,
} from "../packages/heritage/application/heritage-consolidation.service";
import {
  consolidateEventMovements,
  EventFxRateLookupValue,
} from "../packages/event/application/event-consolidation.service";

const EUR_BADGE: ConsolidatedBadgeRef = {
  id: "badge-eur",
  code: "EUR",
  name: "Euro",
  symbol: "€",
  flag: "https://flagcdn.com/w320/eu.png",
};

test("Heritage multi-currency consolidation sums accounts, investments, and commercial heritage in base currency", () => {
  const rates = new Map<string, FxRateLookupValue | null>([
    ["badge-usd", { rate: 0.9, isEstimated: false }],
    ["badge-cop", { rate: 0.00025, isEstimated: true }],
  ]);
  const asOfDate = new Date("2026-12-31T00:00:00.000Z");

  const yearConsolidated = consolidateHeritageBalances({
    balances: [
      { badgeId: "badge-eur", code: "EUR", flag: null, symbol: "€", amount: 1000 },
      { badgeId: "badge-usd", code: "USD", flag: null, symbol: "$", amount: 2000 },
      { badgeId: "badge-cop", code: "COP", flag: null, symbol: "$", amount: 4000000 },
    ],
    baseBadge: EUR_BADGE,
    rateLookup: rates,
    fxAsOfDate: asOfDate,
  });

  // 1000 EUR + (2000 * 0.9 = 1800) + (4,000,000 * 0.00025 = 1000) = 3800
  assert.equal(yearConsolidated.totalBase, 3800);
  assert.equal(yearConsolidated.hasEstimatedRates, true);
  assert.deepEqual(yearConsolidated.missingFxBadges, []);
  assert.equal(yearConsolidated.fxAsOfDate, "2026-12-31");
  assert.equal(yearConsolidated.breakdownByBadge.length, 3);

  const detailConsolidated = consolidateHeritageDetail({
    balances: [{ badgeId: "badge-eur", code: "EUR", flag: null, symbol: "€", amount: 500 }],
    investments: [{ badgeId: "badge-usd", code: "USD", flag: null, symbol: "$", amount: 1000 }],
    heritagesComercial: [{ badgeId: "badge-cop", code: "COP", flag: null, symbol: "$", amount: 8000000 }],
    heritagesLegal: [{ badgeId: "badge-cop", code: "COP", flag: null, symbol: "$", amount: 4000000 }],
    baseBadge: EUR_BADGE,
    rateLookup: rates,
    fxAsOfDate: asOfDate,
  });

  assert.equal(detailConsolidated.balancesTotalBase, 500);
  assert.equal(detailConsolidated.investmentsTotalBase, 900);
  assert.equal(detailConsolidated.heritagesComercialTotalBase, 2000);
  assert.equal(detailConsolidated.heritagesLegalTotalBase, 1000);
  assert.equal(detailConsolidated.totalNetWorthBase, 3400);
  assert.equal(detailConsolidated.hasEstimatedRates, true);
  assert.deepEqual(detailConsolidated.missingFxBadges, []);
});

test("resolveHeritageFxDate uses Dec 31 for closed years and current date for open year", () => {
  const now = new Date("2027-06-15T12:00:00.000Z");
  const closed = resolveHeritageFxDate(2025, now);
  const current = resolveHeritageFxDate(2027, now);

  assert.equal(closed.toISOString(), "2025-12-31T00:00:00.000Z");
  assert.equal(current.toISOString(), now.toISOString());
});

test("Heritage consolidation reports missingFxBadges without failing other currencies", () => {
  const rates = new Map<string, FxRateLookupValue | null>([
    ["badge-usd", { rate: 0.9, isEstimated: false }],
    ["badge-ars", null],
  ]);

  const result = consolidateHeritageBalances({
    balances: [
      { badgeId: "badge-usd", code: "USD", flag: null, symbol: "$", amount: 100 },
      { badgeId: "badge-ars", code: "ARS", flag: null, symbol: "$", amount: 50000 },
    ],
    baseBadge: EUR_BADGE,
    rateLookup: rates,
    fxAsOfDate: new Date("2026-12-31T00:00:00.000Z"),
  });

  assert.equal(result.totalBase, 90);
  assert.deepEqual(result.missingFxBadges, ["ARS"]);
  assert.equal(result.hasEstimatedRates, false);
  const arsRow = result.breakdownByBadge.find((b) => b.code === "ARS");
  assert.equal(arsRow?.amountBase, null);
  assert.equal(arsRow?.fxRateUsed, null);
});

test("Event consolidation preserves persisted amountBase snapshot and converts missing snapshots via FX lookup", () => {
  const rateLookup = new Map<string, EventFxRateLookupValue | null>([
    ["badge-usd:2026-10-05", { rate: 0.85, isEstimated: true }],
    ["badge-usd:2026-10-01", { rate: 0.99, isEstimated: true }], // Should NOT be used because snapshot exists
  ]);

  const result = consolidateEventMovements({
    baseBadge: EUR_BADGE,
    rateLookup,
    movements: [
      // Historical snapshot saved in EUR — must remain -80 EUR even though lookup says 0.99
      {
        amount: -100,
        badgeId: "badge-usd",
        badgeCode: "USD",
        badgeFlag: null,
        badgeSymbol: "$",
        baseBadgeId: "badge-eur",
        amountBase: -80,
        fxRateUsed: 0.8,
        dateKey: "2026-10-01",
        category: { id: "cat-food", name: "Comida", color: "#ff0000", icon: "restaurant" },
      },
      // No snapshot — must use lookup rate 0.85 -> -170 EUR
      {
        amount: -200,
        badgeId: "badge-usd",
        badgeCode: "USD",
        badgeFlag: null,
        badgeSymbol: "$",
        baseBadgeId: null,
        amountBase: null,
        fxRateUsed: null,
        dateKey: "2026-10-05",
        category: { id: "cat-hotel", name: "Hotel", color: "#0000ff", icon: "hotel" },
      },
      // Native EUR income
      {
        amount: 500,
        badgeId: "badge-eur",
        badgeCode: "EUR",
        badgeFlag: null,
        badgeSymbol: "€",
        baseBadgeId: "badge-eur",
        amountBase: 500,
        fxRateUsed: 1,
        dateKey: "2026-10-02",
        category: { id: "cat-refund", name: "Reembolso", color: "#00ff00", icon: "payments" },
      },
    ],
  });

  assert.equal(result.totalExpensesBase, 250); // 80 + 170
  assert.equal(result.totalIncomesBase, 500);
  assert.equal(result.netBalanceBase, 250); // 500 - 250
  assert.equal(result.hasEstimatedRates, true);
  assert.deepEqual(result.missingFxBadges, []);

  const hotelCat = result.categories.find((c) => c.id === "cat-hotel");
  const foodCat = result.categories.find((c) => c.id === "cat-food");
  const refundCat = result.categories.find((c) => c.id === "cat-refund");

  assert.equal(hotelCat?.type, "expense");
  assert.equal(hotelCat?.amountBase, 170);
  assert.equal(hotelCat?.percentage, 68);
  assert.equal(foodCat?.amountBase, 80);
  assert.equal(foodCat?.percentage, 32);
  assert.equal(refundCat?.type, "income");
  assert.equal(refundCat?.percentage, 100);
});
