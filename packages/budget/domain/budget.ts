import { Prisma } from "@prisma/client";
import type { ConsolidatedBudgetsResponse } from "../application/budget-consolidation.service";

export type Budget = {
  id: string;
  categoryId: string;
  amount: Prisma.Decimal | number;
  badgeId: string;
  isConsolidated?: boolean;
  baseBadgeId?: string | null;
  amountBase?: Prisma.Decimal | number | null;
  fxRateUsed?: Prisma.Decimal | number | null;
  fxRateAt?: Date | string | null;
  periodId: string;
  year: number;
  userId: string;
  createdAt: Date;
  updatedAt: Date;
};

export type CreateBudget = Omit<
  Budget,
  "id" | "createdAt" | "updatedAt" | "baseBadgeId" | "amountBase" | "fxRateAt"
> & {
  isConsolidated?: boolean;
  fxRateUsed?: number;
};

export type ParamsBudget = {
  year?: number;
  month?: number;
  userId?: string;
  badgeId?: string;
  fxTolerancePct?: number;
  includeIsolated?: boolean;
};

export type BudgetByYear = {
  year: number;
  incomes: Prisma.Decimal;
  expenses: Prisma.Decimal;
  utility: Prisma.Decimal;
  badge: {
    flag: string | null;
    name: string;
    code: string;
    symbol: string | null;
  };
};

export type BudgetSummaryByBadge = {
  badge: string;
  years: BudgetByYear[];
};

export type BudgetCompare = {
  id: string;
  category: any;
  badge: any;
  period?: any;
  year: number;
  isConsolidated: boolean;
  baseBadgeId?: string | null;
  amountBase?: Prisma.Decimal | number | null;
  fxRateUsed?: Prisma.Decimal | number | null;
  fxRateAt?: Date | string | null;
  planned: Prisma.Decimal | number;
  executed: Prisma.Decimal | number;
  difference: Prisma.Decimal | number;
};

export type { ConsolidatedBudgetsResponse };
