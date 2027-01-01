import "dotenv/config";
import { Prisma } from "@prisma/client";
import prisma from "../packages/shared/settings/prisma.client";
import { fxService } from "../packages/fx/application/fx.service";

const BATCH_SIZE = 200;

interface DuplicateGroup {
  key: string;
  count: number;
  badges?: string[];
  ids: string[];
}

async function runDiagnostic() {
  const budgets = await prisma.budget.findMany({
    select: {
      id: true,
      userId: true,
      categoryId: true,
      periodId: true,
      year: true,
      badgeId: true,
      amountBase: true,
      badge: { select: { code: true } },
    },
  });

  const multiCurrencyMap = new Map<
    string,
    { ids: string[]; badges: Set<string> }
  >();
  const exactDuplicateMap = new Map<string, string[]>();

  for (const b of budgets) {
    const groupKey = `${b.userId}|${b.categoryId}|${b.periodId}|${b.year}`;
    const existingGroup = multiCurrencyMap.get(groupKey) ?? {
      ids: [],
      badges: new Set<string>(),
    };
    existingGroup.ids.push(b.id);
    existingGroup.badges.add(b.badge.code);
    multiCurrencyMap.set(groupKey, existingGroup);

    const exactKey = `${groupKey}|${b.badgeId}`;
    const exactIds = exactDuplicateMap.get(exactKey) ?? [];
    exactIds.push(b.id);
    exactDuplicateMap.set(exactKey, exactIds);
  }

  const multiCurrencyGroups: DuplicateGroup[] = [];
  for (const [key, val] of multiCurrencyMap.entries()) {
    if (val.badges.size > 1) {
      multiCurrencyGroups.push({
        key,
        count: val.ids.length,
        badges: Array.from(val.badges),
        ids: val.ids,
      });
    }
  }

  const exactDuplicates: DuplicateGroup[] = [];
  for (const [key, ids] of exactDuplicateMap.entries()) {
    if (ids.length > 1) {
      exactDuplicates.push({ key, count: ids.length, ids });
    }
  }

  const pendingBudgets = await prisma.budget.count({
    where: { amountBase: null },
  });
  const pendingMovements = await prisma.movement.count({
    where: { amountBase: null },
  });

  return {
    totalBudgets: budgets.length,
    pendingBudgets,
    pendingMovements,
    multiCurrencyGroups,
    exactDuplicates,
  };
}

async function backfillBudgets() {
  let processed = 0;
  let skippedMissingFx = 0;
  const userBaseCache = new Map<string, string | null>();

  while (true) {
    const batch = await prisma.budget.findMany({
      where: { amountBase: null },
      take: BATCH_SIZE,
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        userId: true,
        badgeId: true,
        amount: true,
        createdAt: true,
      },
    });

    if (batch.length === 0) break;

    let updatedInBatch = 0;
    for (const budget of batch) {
      let baseBadgeId = userBaseCache.get(budget.userId);
      if (baseBadgeId === undefined) {
        const base = await fxService.resolveUserBaseBadge(budget.userId);
        baseBadgeId = base?.id ?? null;
        userBaseCache.set(budget.userId, baseBadgeId);
      }

      if (!baseBadgeId) {
        skippedMissingFx++;
        continue;
      }

      const fx = await fxService.getRate(
        budget.badgeId,
        baseBadgeId,
        budget.createdAt
      );
      if (!fx) {
        skippedMissingFx++;
        console.warn(
          `[backfill] Missing FX rate for Budget ${budget.id} (${budget.badgeId} -> ${baseBadgeId})`
        );
        continue;
      }

      const amountBase = new Prisma.Decimal(budget.amount)
        .mul(fx.rate)
        .toDecimalPlaces(2);

      await prisma.budget.update({
        where: { id: budget.id },
        data: {
          baseBadgeId,
          amountBase,
          fxRateUsed: fx.rate,
          fxRateAt: fx.fxRateAt,
        },
      });
      processed++;
      updatedInBatch++;
    }

    if (updatedInBatch === 0) break;
  }

  return { processed, skippedMissingFx };
}

async function backfillMovements() {
  let processed = 0;
  let skippedMissingFx = 0;
  const userBaseCache = new Map<string, string | null>();

  while (true) {
    const batch = await prisma.movement.findMany({
      where: { amountBase: null },
      take: BATCH_SIZE,
      orderBy: { datePurchase: "asc" },
      select: {
        id: true,
        userId: true,
        amount: true,
        datePurchase: true,
        account: { select: { badgeId: true } },
      },
    });

    if (batch.length === 0) break;

    let updatedInBatch = 0;
    for (const movement of batch) {
      let baseBadgeId = userBaseCache.get(movement.userId);
      if (baseBadgeId === undefined) {
        const base = await fxService.resolveUserBaseBadge(movement.userId);
        baseBadgeId = base?.id ?? null;
        userBaseCache.set(movement.userId, baseBadgeId);
      }

      if (!baseBadgeId) {
        skippedMissingFx++;
        continue;
      }

      const fx = await fxService.getRate(
        movement.account.badgeId,
        baseBadgeId,
        movement.datePurchase
      );
      if (!fx) {
        skippedMissingFx++;
        console.warn(
          `[backfill] Missing FX rate for Movement ${movement.id} (${movement.account.badgeId} -> ${baseBadgeId})`
        );
        continue;
      }

      const amountBase = new Prisma.Decimal(movement.amount)
        .mul(fx.rate)
        .toDecimalPlaces(2);

      await prisma.movement.update({
        where: { id: movement.id },
        data: {
          baseBadgeId,
          amountBase,
          fxRateUsed: fx.rate,
          fxRateAt: fx.fxRateAt,
        },
      });
      processed++;
      updatedInBatch++;
    }

    if (updatedInBatch === 0) break;
  }

  return { processed, skippedMissingFx };
}

async function main() {
  const apply = process.argv.includes("--apply");
  console.log(
    `=== Budget & Movement FX Backfill (${apply ? "APPLY" : "DRY-RUN"}) ===`
  );

  const diagnostic = await runDiagnostic();
  console.log(JSON.stringify(diagnostic, null, 2));

  if (diagnostic.exactDuplicates.length > 0) {
    console.warn(
      `WARNING: Found ${diagnostic.exactDuplicates.length} exact duplicate (userId, categoryId, periodId, year, badgeId) groups. Resolve them before enforcing unique index.`
    );
  }

  if (diagnostic.multiCurrencyGroups.length > 0) {
    console.log(
      `INFO: Found ${diagnostic.multiCurrencyGroups.length} multi-currency (userId, categoryId, periodId, year) groups. Per Decision 2A, all remain isConsolidated=true and are consolidated in the calculation engine.`
    );
  }

  if (!apply) {
    console.log("Dry-run complete. Re-run with --apply to populate snapshots.");
    return;
  }

  const budgetResult = await backfillBudgets();
  const movementResult = await backfillMovements();
  console.log("Backfill complete:", { budgetResult, movementResult });
}

main()
  .catch((err) => {
    console.error("Backfill failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
