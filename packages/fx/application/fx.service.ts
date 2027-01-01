import { Prisma } from "@prisma/client";
import prisma from "packages/shared/settings/prisma.client";
import { BadgeRef, FxResolution, FxRateSource, IFxService } from "../domain/fx";

const CACHE_TTL_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 4000;
const ONE_DECIMAL = new Prisma.Decimal(1);

interface CacheEntry {
  value: FxResolution;
  expiresAt: number;
}

function toUtcDateOnly(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
}

function formatDateYMD(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isSameUtcDay(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}

export class FxService implements IFxService {
  private cache = new Map<string, CacheEntry>();

  public clearCache(): void {
    this.cache.clear();
  }

  public async resolveUserBaseBadge(userId: string): Promise<BadgeRef | null> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        badgeId: true,
        badge: {
          select: { id: true, code: true, name: true, symbol: true, flag: true },
        },
      },
    });

    if (user?.badge) {
      return user.badge;
    }

    // Fallback 1: USD badge
    const usdBadge = await prisma.badge.findFirst({
      where: { code: "USD" },
      select: { id: true, code: true, name: true, symbol: true, flag: true },
    });
    if (usdBadge) {
      return usdBadge;
    }

    // Fallback 2: first available badge in DB
    return prisma.badge.findFirst({
      orderBy: { createdAt: "asc" },
      select: { id: true, code: true, name: true, symbol: true, flag: true },
    });
  }

  public async setManualRate(
    fromBadgeId: string,
    toBadgeId: string,
    rate: number | string | Prisma.Decimal,
    effectiveAt: Date = new Date()
  ): Promise<FxResolution> {
    const dateOnly = toUtcDateOnly(effectiveAt);
    const decimalRate = new Prisma.Decimal(rate);

    await prisma.fxRate.upsert({
      where: {
        fromBadgeId_toBadgeId_effectiveAt: {
          fromBadgeId,
          toBadgeId,
          effectiveAt: dateOnly,
        },
      },
      create: {
        fromBadgeId,
        toBadgeId,
        rate: decimalRate,
        effectiveAt: dateOnly,
        source: "manual",
      },
      update: {
        rate: decimalRate,
        source: "manual",
      },
    });

    const resolution: FxResolution = {
      rate: decimalRate,
      fxRateAt: dateOnly,
      source: "manual",
      isEstimated: false,
    };

    const cacheKey = `${fromBadgeId}:${toBadgeId}:${formatDateYMD(dateOnly)}`;
    this.cache.set(cacheKey, {
      value: resolution,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    return resolution;
  }

  public async getRate(
    fromBadgeId: string,
    toBadgeId: string,
    date: Date = new Date(),
    options?: { allowEstimatedFallback?: boolean; skipExternalFetch?: boolean }
  ): Promise<FxResolution | null> {
    const dateOnly = toUtcDateOnly(date);

    if (fromBadgeId === toBadgeId) {
      return {
        rate: ONE_DECIMAL,
        fxRateAt: dateOnly,
        source: "identity",
        isEstimated: false,
      };
    }

    const allowEstimatedFallback = options?.allowEstimatedFallback ?? true;
    const skipExternalFetch = options?.skipExternalFetch ?? false;
    const dateKey = formatDateYMD(dateOnly);
    const cacheKey = `${fromBadgeId}:${toBadgeId}:${dateKey}`;

    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    // 1. Exact date lookup in DB
    const exact = await prisma.fxRate.findUnique({
      where: {
        fromBadgeId_toBadgeId_effectiveAt: {
          fromBadgeId,
          toBadgeId,
          effectiveAt: dateOnly,
        },
      },
    });

    if (exact) {
      const resolution: FxResolution = {
        rate: exact.rate,
        fxRateAt: exact.effectiveAt,
        source: exact.source === "manual" ? "manual" : "db_exact",
        isEstimated: false,
      };
      this.cache.set(cacheKey, {
        value: resolution,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });
      return resolution;
    }

    // 2. External free API lookup (Frankfurter primary, open.er-api fallback)
    if (!skipExternalFetch) {
      const fetched = await this.fetchAndPersistExternalRate(
        fromBadgeId,
        toBadgeId,
        dateOnly
      );
      if (fetched) {
        this.cache.set(cacheKey, {
          value: fetched,
          expiresAt: Date.now() + CACHE_TTL_MS,
        });
        return fetched;
      }
    }

    // 3. Nearest prior rate in DB (or latest overall if allowed)
    if (allowEstimatedFallback) {
      const prior = await prisma.fxRate.findFirst({
        where: {
          fromBadgeId,
          toBadgeId,
          effectiveAt: { lte: dateOnly },
        },
        orderBy: { effectiveAt: "desc" },
      });

      const fallbackRow =
        prior ??
        (await prisma.fxRate.findFirst({
          where: { fromBadgeId, toBadgeId },
          orderBy: { effectiveAt: "desc" },
        }));

      if (fallbackRow) {
        const resolution: FxResolution = {
          rate: fallbackRow.rate,
          fxRateAt: fallbackRow.effectiveAt,
          source: "db_latest",
          isEstimated: !isSameUtcDay(fallbackRow.effectiveAt, dateOnly),
        };
        this.cache.set(cacheKey, {
          value: resolution,
          expiresAt: Date.now() + Math.min(CACHE_TTL_MS, 60_000),
        });
        return resolution;
      }
    }

    return null;
  }

  private async fetchAndPersistExternalRate(
    fromBadgeId: string,
    toBadgeId: string,
    dateOnly: Date
  ): Promise<FxResolution | null> {
    const badges = await prisma.badge.findMany({
      where: { id: { in: [fromBadgeId, toBadgeId] } },
      select: { id: true, code: true },
    });

    const fromCode = badges.find((b) => b.id === fromBadgeId)?.code?.toUpperCase();
    const toCode = badges.find((b) => b.id === toBadgeId)?.code?.toUpperCase();
    if (!fromCode || !toCode) return null;
    if (fromCode === toCode) {
      return {
        rate: ONE_DECIMAL,
        fxRateAt: dateOnly,
        source: "identity",
        isEstimated: false,
      };
    }

    const todayOnly = toUtcDateOnly(new Date());
    const isHistorical = dateOnly.getTime() < todayOnly.getTime();
    const dateStr = formatDateYMD(dateOnly);

    // Primary: Frankfurter (supports historical dates for ECB currencies)
    const frankfurter = await this.fetchFromFrankfurter(
      fromCode,
      toCode,
      isHistorical ? dateStr : "latest"
    );
    if (frankfurter !== null) {
      const saved = await this.persistRate(
        fromBadgeId,
        toBadgeId,
        frankfurter,
        dateOnly,
        "frankfurter"
      );
      return saved;
    }

    // Fallback: open.er-api.com (covers COP and currencies outside Frankfurter/ECB)
    const openEr = await this.fetchFromOpenErApi(fromCode, toCode);
    if (openEr !== null) {
      const saved = await this.persistRate(
        fromBadgeId,
        toBadgeId,
        openEr,
        dateOnly,
        "open_er_api"
      );
      // Historical date fetched from latest spot endpoint is marked estimated
      return { ...saved, isEstimated: isHistorical };
    }

    return null;
  }

  private async fetchFromFrankfurter(
    fromCode: string,
    toCode: string,
    pathSegment: string
  ): Promise<Prisma.Decimal | null> {
    try {
      const url = `https://api.frankfurter.app/${pathSegment}?from=${encodeURIComponent(
        fromCode
      )}&to=${encodeURIComponent(toCode)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (!res.ok) return null;
      const json = (await res.json()) as { rates?: Record<string, number> };
      const value = json?.rates?.[toCode];
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        return null;
      }
      return new Prisma.Decimal(value);
    } catch {
      return null;
    }
  }

  private async fetchFromOpenErApi(
    fromCode: string,
    toCode: string
  ): Promise<Prisma.Decimal | null> {
    try {
      const url = `https://open.er-api.com/v6/latest/${encodeURIComponent(fromCode)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        result?: string;
        rates?: Record<string, number>;
      };
      const value = json?.rates?.[toCode];
      if (
        json?.result !== "success" ||
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        value <= 0
      ) {
        return null;
      }
      return new Prisma.Decimal(value);
    } catch {
      return null;
    }
  }

  private async persistRate(
    fromBadgeId: string,
    toBadgeId: string,
    rate: Prisma.Decimal,
    dateOnly: Date,
    source: FxRateSource
  ): Promise<FxResolution> {
    await prisma.fxRate.upsert({
      where: {
        fromBadgeId_toBadgeId_effectiveAt: {
          fromBadgeId,
          toBadgeId,
          effectiveAt: dateOnly,
        },
      },
      create: {
        fromBadgeId,
        toBadgeId,
        rate,
        effectiveAt: dateOnly,
        source,
      },
      update: {
        rate,
        source,
      },
    });

    return {
      rate,
      fxRateAt: dateOnly,
      source,
      isEstimated: false,
    };
  }
}

export const fxService = new FxService();
