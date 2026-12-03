import {
  type BankingStream,
  type EOP_COLUMN_PLAN,
  type EopAccountType,
  type EopChildReportType,
  type EopPortfolio,
} from '../../../../shared/domain/hierarchy-policy';
import { type PerBranchMetrics } from '../../../../shared/domain/numeric.utils';

export const BASE_ACCOUNT_TYPES = ['CA', 'SA', 'HCS', 'TD'] as const;
export type BaseAccountType = (typeof BASE_ACCOUNT_TYPES)[number];

export type StoredPortfolio = Exclude<EopPortfolio, 'ALL'>;
export type StoredStream = Exclude<BankingStream, 'BOTH'>;

export type EopSheetKey = (typeof EOP_COLUMN_PLAN.sheetKeys)[number];

export type EopGrowthKey = 'odc' | 'mtd' | 'ytd' | 'variance' | 'mtdAvg' | 'ytdAvg';

export type EopFilterDropdownLevel =
  | 'RBH'
  | 'AREA_HEAD'
  | 'CLUSTER_MANAGER'
  | 'HUB_MANAGER'
  | 'SERVICE_CENTER';

export type EopListIdKey = '' | 'rbh_id' | 'area_id' | 'cluster_id' | 'branch_id';

export type EopAccordionId =
  | 'top_branches'
  | 'behind_base'
  | 'ntb'
  | 'ca_portfolio'
  | 'sa_portfolio';

export type EopAccordionValueType = 'amount' | 'count' | 'percent';

export type EopChartBasisId = 'eop' | 'mtd_avg' | 'ytd_avg';

/**
 * The 13 base linearly-additive balance columns retrieved from SQLite.
 * The remaining 7 movement columns (`odc`, `mtd`, `ytd`, `variance`,
 * `mtdAvg`, `ytdAvg`, `ytdAugAvg`) are derived deterministically in the domain layer.
 */
export interface BalanceBaseInputs {
  readonly dec25: number;
  readonly mar26: number;
  readonly jun26: number;
  readonly mstart: number;
  readonly lwd: number;
  readonly cur: number;
  readonly target: number;
  readonly spDec: number;
  readonly spAug: number;
  readonly ftmSep: number;
  readonly ftmOct: number;
  readonly ytdSep: number;
  readonly ytdOct: number;
}

/** All 20 canonical EOP balance columns matching Flutter's `EopColumnPlan.sheetKeys`. */
export interface BalanceVector20 extends BalanceBaseInputs {
  readonly odc: number;
  readonly mtd: number;
  readonly ytd: number;
  readonly variance: number;
  readonly mtdAvg: number;
  readonly ytdAvg: number;
  readonly ytdAugAvg: number;
}

export type ColumnLabelsMap = Readonly<Record<EopSheetKey, string>>;

export type GrowthPctMap = Readonly<Partial<Record<EopGrowthKey, number>>>;

export const DEFAULT_COLUMN_LABELS: ColumnLabelsMap = {
  dec25: 'Dec-25',
  mar26: 'Mar-26',
  jun26: 'Jun-26',
  mstart: 'Aug-26',
  lwd: '21-Sep-26',
  cur: '22-Sep-26',
  target: 'Target',
  odc: 'ODC',
  mtd: 'MTD',
  ytd: 'YTD',
  variance: 'Tgt Var',
  spDec: 'SP Avg Dec-25',
  spAug: 'SP Avg Jul-26',
  ftmSep: 'FTM Avg Aug',
  ftmOct: 'FTM Avg Sep',
  ytdSep: 'YTD Avg Aug',
  ytdOct: 'YTD Avg Sep',
  mtdAvg: 'MTD Avg',
  ytdAvg: 'YTD Avg',
  ytdAugAvg: 'YTD-Jul Avg',
};

export interface EopSnapshotRecord {
  readonly asOfDate: string;
  readonly isLatest: boolean;
  readonly columnLabels: ColumnLabelsMap;
  readonly ntbAsOfLabel: string;
  readonly casaSummaryDate: string;
}

export interface EopBranchRecord {
  readonly branchId: string;
  readonly code: string;
  readonly name: string;
  readonly portfolio: StoredPortfolio;
  readonly stream: StoredStream;
  readonly region: string;
  readonly rbhId: string;
  readonly rbhName: string;
  readonly areaId: string;
  readonly areaName: string;
  readonly areaHeadName: string;
  readonly clusterId: string;
  readonly clusterName: string;
  readonly sortOrder: number;
}

export interface EopBranchPerformanceRow {
  readonly branch: EopBranchRecord;
  readonly dec25: number;
  readonly cur: number;
  readonly ytd: number;
}

export interface EopPortfolioExtrasAggregate {
  readonly matchedBranchCount: number;
  readonly ntbDay: number;
  readonly ntbMtd: number;
  readonly ntbYtd: number;
  readonly ntbTargetYtd: number;
  readonly caEtb: number;
  readonly caNtb: number;
  readonly caYtdEtb: number;
  readonly caYtdNtb: number;
  readonly saEtb: number;
  readonly saNtb: number;
  readonly saYtdEtb: number;
  readonly saYtdNtb: number;
}

export interface EopChildRowAggregate {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly portfolio: StoredPortfolio;
  readonly branchCount: number;
  readonly balances: BalanceBaseInputs;
  /** Populated only for leaf Service Center / RSM rows. */
  readonly leafBranch?: EopBranchRecord;
}

export interface EopSummaryRawData {
  readonly branchCount: number;
  readonly books: Readonly<Record<BaseAccountType, BalanceBaseInputs>>;
}

export interface EopBreakdownItem {
  readonly id: 'ca' | 'sa' | 'hcs' | 'td';
  readonly name: 'CA' | 'SA' | 'HCS' | 'TD';
  readonly sharePct: number;
}

export interface EopChildReportSummaryItem {
  readonly id: EopChildReportType;
  readonly name: string;
  readonly description: string;
}

export interface EopGraphSeries {
  readonly name: string;
  readonly color?: string;
  readonly target?: number;
  readonly values: readonly number[];
}

export interface EopGraphChart {
  readonly id: EopChartBasisId;
  readonly name: 'EOP' | 'MTD Avg' | 'YTD Avg';
  readonly labels: readonly string[];
  readonly data: readonly EopGraphSeries[];
}

export interface EopSummaryGraph {
  readonly tabs: readonly string[];
  readonly charts: readonly EopGraphChart[];
}

export interface EopAccountSummaryItem {
  readonly id: 'ca' | 'sa' | 'hcs' | 'td' | 'casa';
  readonly name: string;
  readonly eop: number;
  readonly target: number;
  readonly achievementPct: number;
  readonly odc: number;
  readonly odcPct?: number;
  readonly mtd: number;
  readonly mtdPct?: number;
  readonly ytd: number;
  readonly ytdPct?: number;
  readonly variance: number;
  readonly variancePct?: number;
}

export interface EopTotalDepositSummary {
  readonly eop: number;
  readonly target: number;
  readonly achievementPct: number;
  readonly odc: number;
  readonly odcPct?: number;
  readonly mtd: number;
  readonly mtdPct?: number;
  readonly ytd: number;
  readonly ytdPct?: number;
  readonly variance: number;
  readonly variancePct?: number;
  readonly perBranch?: PerBranchMetrics;
  readonly breakdown: readonly EopBreakdownItem[];
}

export interface EopSummaryResult {
  readonly asOfDate: string;
  readonly totalDeposit: EopTotalDepositSummary;
  readonly childReports: readonly EopChildReportSummaryItem[];
  readonly graph: EopSummaryGraph;
  readonly accounts: readonly EopAccountSummaryItem[];
}

export interface EopFilterOption {
  readonly id: string;
  readonly name: string;
}

export interface EopFilterGroup {
  readonly level: EopFilterDropdownLevel;
  readonly label: string;
  readonly allLabel: string;
  readonly selectedId: string;
  readonly options: readonly EopFilterOption[];
}

export interface EopFilterMainCard {
  readonly subtitle: string;
  readonly branchCount: number;
  readonly achievementPct: number;
  readonly perBranch?: PerBranchMetrics;
  readonly values: BalanceVector20;
  readonly growthPct: GrowthPctMap;
}

export interface EopLevelGraph {
  readonly title: string;
  readonly charts: readonly EopGraphChart[];
}

export interface EopAccordionRow {
  readonly name: string;
  readonly subtitle: string;
  readonly value: number;
  readonly type?: EopAccordionValueType;
  readonly negTone?: boolean;
  readonly tip?: string;
}

export interface EopAccordion {
  readonly id: EopAccordionId;
  readonly title: string;
  readonly subtitle: string;
  readonly value: number;
  readonly caption: string;
  readonly type?: EopAccordionValueType;
  readonly negTone?: boolean;
  readonly footer?: string;
  readonly rows: readonly EopAccordionRow[];
}

export interface EopListItem {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly hasChildren: boolean;
  readonly branchCount: number;
  readonly tip?: string;
  readonly perBranch?: PerBranchMetrics;
  readonly values: BalanceVector20;
  readonly growthPct: GrowthPctMap;
}

export interface EopListSection {
  readonly idKey: EopListIdKey;
  readonly items: readonly EopListItem[];
}

export interface EopFilterResult {
  readonly asOfDate: string;
  readonly columnLabels: ColumnLabelsMap;
  readonly filters: readonly EopFilterGroup[];
  readonly mainCard: EopFilterMainCard;
  readonly graph: EopLevelGraph;
  readonly accordions: readonly EopAccordion[];
  readonly list: EopListSection;
}

export const ZERO_BALANCE_BASE: BalanceBaseInputs = {
  dec25: 0,
  mar26: 0,
  jun26: 0,
  mstart: 0,
  lwd: 0,
  cur: 0,
  target: 0,
  spDec: 0,
  spAug: 0,
  ftmSep: 0,
  ftmOct: 0,
  ytdSep: 0,
  ytdOct: 0,
};

export const EOP_ACCOUNT_GROUP_LABELS: Readonly<Record<EopAccountType, string>> = {
  TOTAL: 'TOTAL DEPOSITS',
  CA: 'CURRENT ACCOUNT',
  SA: 'SAVING ACCOUNT',
  HCS: 'HCS',
  TD: 'TERM DEPOSITS',
  CASA: 'TOTAL CASA',
};
