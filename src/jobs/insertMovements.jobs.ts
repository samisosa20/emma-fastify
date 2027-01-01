import cron from "node-cron";
import { Prisma } from "@prisma/client";
import prisma from "packages/shared/settings/prisma.client";
import { fxService } from "packages/fx/application/fx.service";

// Ejecutar todos los días a las 05:00 AM
cron.schedule("0 5 * * *", async () => {
  console.log("🕒 Ejecutando tarea diaria: generar movimientos automáticos...");

  try {
    // Obtener el día actual
    const today = new Date();
    const currentDay = today.getDate();

    // 1️⃣ Buscar los PlannedPayments que coinciden con la regla
    const plannedPayments = await prisma.plannedPayment.findMany({
      where: {
        specificDay: currentDay,
        OR: [{ endDate: null }, { endDate: { gte: today } }],
      },
      include: {
        account: { select: { badgeId: true } },
      },
    });

    if (!plannedPayments.length) {
      console.log("ℹ️ No hay pagos planificados para hoy.");
      return;
    }

    console.log(
      `📋 Se encontraron ${plannedPayments.length} pagos planificados.`
    );

    // 2️⃣ Mapearlos a nuevos movimientos con snapshot FX
    const userBaseCache = new Map<string, string | null>();
    const newMovements = await Promise.all(
      plannedPayments.map(async (pp: any) => {
        let baseBadgeId = userBaseCache.get(pp.userId);
        if (baseBadgeId === undefined) {
          const base = await fxService.resolveUserBaseBadge(pp.userId);
          baseBadgeId = base?.id ?? null;
          userBaseCache.set(pp.userId, baseBadgeId);
        }

        const fx =
          baseBadgeId && pp.account?.badgeId
            ? await fxService.getRate(pp.account.badgeId, baseBadgeId, today)
            : null;

        return {
          accountId: pp.accountId,
          categoryId: pp.categoryId,
          description: pp.description,
          amount: pp.amount,
          trm: 1,
          baseBadgeId: baseBadgeId && fx ? baseBadgeId : null,
          amountBase:
            baseBadgeId && fx
              ? new Prisma.Decimal(pp.amount).mul(fx.rate).toDecimalPlaces(2)
              : null,
          fxRateUsed: fx ? fx.rate : null,
          fxRateAt: fx ? fx.fxRateAt : null,
          datePurchase: today,
          userId: pp.userId,
          investmentId: pp.investmentId ?? null,
          addWithdrawal: Boolean(pp.addWithdrawal),
        };
      })
    );

    // 3️⃣ Insertar todos los movimientos
    await prisma.movement.createMany({
      data: newMovements,
    });

    console.log(
      `✅ ${newMovements.length} movimientos insertados correctamente.`
    );
  } catch (error) {
    console.error("❌ Error al insertar movimientos:", error);
  }
});
