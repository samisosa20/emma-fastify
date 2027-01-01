export type HeritageValuationMode = "comercial" | "legal";

export type AccountingParams = {
  userId: string;
  year?: number;
  badgeId?: string;
  heritageValuation?: HeritageValuationMode;
};

export type AccountingBadgeRef = {
  id: string;
  code: string;
  name: string;
  symbol: string | null;
  flag: string | null;
};

export type AccountingFxRateInfo = {
  badgeId: string;
  code: string;
  rate: number;
  isEstimated: boolean;
};

export type AccountingAccountLine = {
  id: string;
  name: string;
  accountType: string;
  badgeCode: string;
  badgeSymbol: string | null;
  originalBalance: number;
  balanceBase: number | null;
  fxRateUsed: number | null;
  isEstimated: boolean;
};

export type AccountingInvestmentLine = {
  id: string;
  name: string;
  badgeCode: string;
  badgeSymbol: string | null;
  valuationOriginal: number;
  valuationBase: number | null;
  valuationDate: string | null;
  fxRateUsed: number | null;
  isEstimated: boolean;
};

export type AccountingHeritageLine = {
  id: string;
  name: string;
  badgeCode: string;
  badgeSymbol: string | null;
  comercialAmount: number;
  legalAmount: number;
  selectedAmountOriginal: number;
  amountBase: number | null;
  fxRateUsed: number | null;
  isEstimated: boolean;
};

export type AccountingCategoryLine = {
  id: string;
  name: string;
  groupName: string;
  color: string;
  icon: string | null;
  amountBase: number;
  participation: number;
};

export type AccountingMonthlyLine = {
  month: number;
  label: string;
  incomeBase: number;
  fixedExpensesBase: number;
  variableExpensesBase: number;
  totalExpensesBase: number;
  operatingResultBase: number;
  savingsRate: number;
};

export type ReportAccountingMeta = {
  year: number;
  periodStart: string;
  cutoffDate: string;
  isYearInProgress: boolean;
  cutoffMonth: number;
  heritageValuation: HeritageValuationMode;
  baseBadge: AccountingBadgeRef;
  fxAsOfDate: string;
  hasEstimatedRates: boolean;
  missingFxBadges: string[];
  fxRatesUsed: AccountingFxRateInfo[];
};

export type ReportAccountingSummary = {
  totalAssetsBase: number;
  totalLiabilitiesBase: number;
  netWorthBase: number;
  totalIncomeBase: number;
  totalOperatingExpensesBase: number;
  operatingIncomeBase: number;
  realizedInvestmentReturnsBase: number;
  investmentValuationChangeBase: number;
  netIncomeBase: number;
  netInvestmentContributionsBase: number;
  savingsRate: number;
  debtToAssetRatio: number;
  liquidityBase: number;
};

export type ReportAccountingBalanceSheet = {
  currentAssets: AccountingAccountLine[];
  currentAssetsTotalBase: number;
  investments: AccountingInvestmentLine[];
  investmentsTotalBase: number;
  fixedAssets: AccountingHeritageLine[];
  fixedAssetsTotalBase: number;
  totalAssetsBase: number;
  liabilities: AccountingAccountLine[];
  totalLiabilitiesBase: number;
  netWorthBase: number;
};

export type ReportAccountingIncomeStatement = {
  incomeCategories: AccountingCategoryLine[];
  totalIncomeBase: number;
  fixedExpenseCategories: AccountingCategoryLine[];
  totalFixedExpensesBase: number;
  variableExpenseCategories: AccountingCategoryLine[];
  totalVariableExpensesBase: number;
  totalOperatingExpensesBase: number;
  operatingIncomeBase: number;
  realizedInvestmentReturnsBase: number;
  investmentValuationChangeBase: number;
  netIncomeBase: number;
  netInvestmentContributionsBase: number;
  monthlyBreakdown: AccountingMonthlyLine[];
};

export type ReportAccounting = {
  meta: ReportAccountingMeta;
  summary: ReportAccountingSummary;
  balanceSheet: ReportAccountingBalanceSheet;
  incomeStatement: ReportAccountingIncomeStatement;
};
