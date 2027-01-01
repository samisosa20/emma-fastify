import { Prisma } from "@prisma/client";

export type FxRateSource =
  | "identity"
  | "db_exact"
  | "db_latest"
  | "frankfurter"
  | "open_er_api"
  | "manual";

export interface FxResolution {
  rate: Prisma.Decimal;
  fxRateAt: Date;
  source: FxRateSource;
  isEstimated: boolean;
}

export interface BadgeRef {
  id: string;
  code: string;
  name: string;
  symbol: string | null;
  flag: string | null;
}

export interface IFxService {
  getRate(
    fromBadgeId: string,
    toBadgeId: string,
    date?: Date,
    options?: { allowEstimatedFallback?: boolean; skipExternalFetch?: boolean }
  ): Promise<FxResolution | null>;
  resolveUserBaseBadge(userId: string): Promise<BadgeRef | null>;
  setManualRate(
    fromBadgeId: string,
    toBadgeId: string,
    rate: number | string | Prisma.Decimal,
    effectiveAt?: Date
  ): Promise<FxResolution>;
}
