export const NTB_PORTFOLIOS = ['ALL', 'RETAIL', 'SME', 'DIRECT_SALES'] as const;
export type NtbPortfolio = (typeof NTB_PORTFOLIOS)[number];

export const NTB_STREAMS = ['BOTH', 'CONVENTIONAL', 'ISLAMIC'] as const;
export type NtbStream = (typeof NTB_STREAMS)[number];

export type NtbSheetStream = '' | 'Conventional Banking' | 'Islamic Banking';

export const NTB_MEASURES = ['OPENED', 'FUNDED'] as const;
export type NtbMeasure = (typeof NTB_MEASURES)[number];

export const NTB_ROLE_KEYS = [
  'Branch',
  'Total',
  'AH',
  'CM',
  'RM',
  'SRM',
  'BM',
  'HM',
  'SBBM',
  'BBM',
  'BSM',
  'RO',
  'Un-Assigned',
] as const;
export type NtbRoleKey = (typeof NTB_ROLE_KEYS)[number];

export type NtbPortfolioBook = 'All' | 'Retail' | 'SME';

export type NtbLevel =
  | 'RBH'
  | 'RBH_SME'
  | 'RBH_ANY'
  | 'AREA_HEAD'
  | 'CLUSTER_MANAGER'
  | 'HUB_MANAGER'
  | 'SERVICE_CENTER'
  | 'RSM'
  | 'RO';

export type NtbWireLevel =
  | 'RBH'
  | 'AREA_HEAD'
  | 'CLUSTER_MANAGER'
  | 'HUB_MANAGER'
  | 'SERVICE_CENTER'
  | 'RSM'
  | 'RO';

export const NTB_ID_KEYS = [
  'rbh_id',
  'area_id',
  'cluster_id',
  'branch_id',
  'rsm_id',
  'ro_id',
] as const;
export type NtbIdKey = (typeof NTB_ID_KEYS)[number];

export type NtbAuthRoleCode =
  | 'GE_RETAIL'
  | 'RBH_RETAIL'
  | 'RBH_SME'
  | 'AREA_HEAD'
  | 'CLUSTER_MANAGER'
  | 'HUB_MANAGER'
  | 'BRANCH';

export interface NtbScopeContext {
  readonly roleCode: NtbAuthRoleCode;
  readonly person: string;
  readonly isWholeBookLogin: boolean;
}

export type NtbHierarchyIds = Partial<Record<NtbIdKey, string>>;

/** 10 base count/variance keys (never null). */
export interface RawNtbMetrics {
  readonly day: number;
  readonly mtd: number;
  readonly ytd: number;
  readonly fday: number;
  readonly fmtd: number;
  readonly fytd: number;
  readonly tmtd: number;
  readonly tytd: number;
  readonly vmtd: number;
  readonly vytd: number;
}

/** Full 14-key backend-calculated metrics object (never null). */
export interface ComputedNtbMetrics extends RawNtbMetrics {
  readonly amtd: number;
  readonly aytd: number;
  readonly mtd_ach_pct: number;
  readonly opened_ach_pct: number;
}

export const ZERO_RAW_NTB_METRICS: Readonly<RawNtbMetrics> = Object.freeze({
  day: 0,
  mtd: 0,
  ytd: 0,
  fday: 0,
  fmtd: 0,
  fytd: 0,
  tmtd: 0,
  tytd: 0,
  vmtd: 0,
  vytd: 0,
});

export interface NtbServiceCenterUnit {
  readonly kind: 'service_center';
  readonly code: string;
  readonly name: string;
  readonly segment: 'Retail' | 'SME';
  readonly stream: 'Conventional Banking' | 'Islamic Banking';
  readonly region: string;
  readonly area: string;
  readonly areaHead: string;
  readonly rbh: string;
  readonly clusterManager: string;
  readonly clusterBranch: string;
  readonly rbhSme: string;
  readonly smeRegion: string;
  readonly hubCode: string;
  readonly hubName: string;
  readonly hubManager: string;
  readonly sortOrder: number;
  readonly metricsByRole: Readonly<Record<string, RawNtbMetrics>>;
}

export interface NtbOfficerUnit {
  readonly kind: 'officer';
  readonly code: string;
  readonly name: string;
  readonly rsm: string;
  readonly region: string;
  readonly sortOrder: number;
  readonly metrics: RawNtbMetrics;
}

export type NtbUnit = NtbServiceCenterUnit | NtbOfficerUnit;

export interface NtbRoleSummaryRow {
  readonly role: string;
  readonly sortOrder: number;
  readonly headCount: number | null;
  readonly zeroBalance: number | null;
  readonly prodMtd: number | null;
  readonly prodYtd: number | null;
}

export interface NtbChartGroupResult {
  readonly label: string;
  readonly values: readonly [number, number, number];
  readonly target: number;
}

export interface NtbRoleCardResult {
  readonly role: string;
  readonly metrics: RawNtbMetrics;
  readonly headCount: number | null;
  readonly zeroBalance: number | null;
  readonly prodMtd: number | null;
  readonly prodYtd: number | null;
}

export interface NtbSummaryResult {
  readonly asOfDate: string;
  readonly metrics: ComputedNtbMetrics;
  readonly chart: {
    readonly title: string;
    readonly subtitle: string;
    readonly groups: readonly NtbChartGroupResult[];
  };
  readonly roles: readonly NtbRoleCardResult[];
}

export interface NtbFilterOptionResult {
  readonly id: string;
  readonly name: string;
}

export interface NtbFilterDropdownResult {
  readonly level: NtbWireLevel;
  readonly idKey: NtbIdKey;
  readonly label: string;
  readonly allLabel: string;
  readonly selectedId: string;
  readonly options: readonly NtbFilterOptionResult[];
}

export interface NtbAccordionRowResult {
  readonly name: string;
  readonly subtitle: string;
  readonly value: number;
  readonly negTone: boolean;
  readonly tip: string;
}

export interface NtbAccordionResult {
  readonly id: 'top' | 'behind';
  readonly title: string;
  readonly subtitle: string;
  readonly value: number;
  readonly caption: string;
  readonly negTone: boolean;
  readonly footer: string;
  readonly rows: readonly NtbAccordionRowResult[];
}

export interface NtbListItemResult {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly unitCount: number;
  readonly hasChildren: boolean;
  readonly tip: string;
  readonly metrics: ComputedNtbMetrics;
}

export interface NtbFilterResult {
  readonly asOfDate: string;
  readonly context: {
    readonly headName: string;
    readonly measure: NtbMeasure;
    readonly roleLabel: string;
    readonly where: string;
    readonly whereSub: string;
    readonly isDirectSales: boolean;
    readonly showsWholeBookFigures: boolean;
    readonly unitCount: number;
  };
  readonly metrics: ComputedNtbMetrics;
  readonly filters: readonly NtbFilterDropdownResult[];
  readonly chart: {
    readonly subtitle: string;
    readonly groups: readonly NtbChartGroupResult[];
  };
  readonly accordions: readonly NtbAccordionResult[];
  readonly list: {
    readonly heading: string;
    readonly idKey: NtbIdKey;
    readonly items: readonly NtbListItemResult[];
  };
  readonly roles: readonly NtbRoleCardResult[];
}

export const NTB_HEAD_RETAIL = 'Faheem Elahi';
export const NTB_HEAD_SME = 'Aamir Hameed Piracha';
export const NTB_HEAD_ALL = `${NTB_HEAD_RETAIL} & ${NTB_HEAD_SME}`;
export const NTB_UNASSIGNED = 'Unassigned';
