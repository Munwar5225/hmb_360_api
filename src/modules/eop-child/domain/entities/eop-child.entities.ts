import type { ChildSegment } from '../../../../shared/domain/hierarchy-policy';

export type EopChildSegment = ChildSegment;

export const EOP_FLOW_PERIODS = ['ODC', 'MTD', 'YTD'] as const;
export type EopFlowPeriod = (typeof EOP_FLOW_PERIODS)[number];

export type EopFlowDirection = 'INFLOW' | 'OUTFLOW';

export interface EopChildNote {
  readonly title: string;
  readonly message: string;
}

export interface EopChildSnapshotMeta {
  readonly reportType: 'movement' | 'flows' | 'week_on_week' | 'behind_base';
  readonly asOfDate: string;
  readonly isLatest: boolean;
  readonly title: string;
  readonly unit: string;
  readonly displayDate: string;
  readonly metaJson: Record<string, unknown>;
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. RBH YTD Movement (CA Campaign Tracker)
// ═══════════════════════════════════════════════════════════════════════════

export interface MovementMetaRecord {
  readonly asOfDate: string;
  readonly title: string;
  readonly unit: string;
  readonly displayDate: string;
  readonly product: string;
  readonly segment: string;
  readonly baselineLabel: string;
  readonly currentMonth: string;
  readonly previousMonth: string;
  readonly partialClusters: boolean;
}

export interface MovementClusterRecord {
  readonly clusterKey: string;
  readonly clusterBranch: string;
  readonly clusterManager: string;
  readonly area: string;
  readonly areaHead: string;
  readonly rbh: string;
  readonly spAvg: number | null;
  readonly ftmPrev: number | null;
  readonly ftmCur: number | null;
  readonly ytdAvg: number | null;
  readonly changeVal: number | null;
  readonly sortOrder: number;
}

export interface MovementBranchRecord {
  readonly branchKey: string;
  readonly name: string;
  readonly clusterKey: string;
  readonly clusterManager: string;
  readonly area: string;
  readonly areaHead: string;
  readonly rbh: string;
  readonly stream: string;
  readonly spAvg: number | null;
  readonly ftmPrev: number | null;
  readonly ftmCur: number | null;
  readonly ytdAvg: number | null;
  readonly changeVal: number | null;
  readonly sortOrder: number;
}

export interface MovementDataset {
  readonly meta: MovementMetaRecord;
  readonly clusters: readonly MovementClusterRecord[];
  readonly branches: readonly MovementBranchRecord[];
}

export interface MovementCountItem {
  readonly label: string;
  readonly text: string;
}

export interface MovementColumnLabels {
  readonly mtd: string;
  readonly sp_avg: string;
  readonly ytd_avg: string;
  readonly delta: string;
}

export interface MovementSummary {
  readonly style: 'head' | 'area' | 'leaf_total';
  readonly kicker?: string;
  readonly title?: string;
  readonly subtitle?: string;
  readonly counts?: readonly MovementCountItem[];
  readonly mtd?: number | null;
  readonly sp_avg?: number | null;
  readonly ytd_avg?: number | null;
  readonly delta?: number | null;
}

export interface MovementListItem {
  readonly id: string;
  readonly name: string;
  readonly subtitle?: string;
  readonly has_children: boolean;
  readonly tip?: string;
  readonly counts?: readonly MovementCountItem[];
  readonly delta?: number | null;
  readonly mtd?: number | null;
  readonly sp_avg?: number | null;
  readonly ytd_avg?: number | null;
}

export interface MovementListSection {
  readonly heading: string;
  readonly count_label: string;
  readonly hint: string;
  readonly id_key: '' | 'rbh_id' | 'area_id' | 'manager_id';
  readonly items: readonly MovementListItem[];
}

export interface MovementResponse {
  readonly title: string;
  readonly subtitle: string;
  readonly context_pill?: string;
  readonly unit: string;
  readonly column_labels: MovementColumnLabels;
  readonly empty_note?: EopChildNote;
  readonly summary?: MovementSummary;
  readonly notice?: EopChildNote;
  readonly list: MovementListSection;
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. Inflow / Outflow (Top 5 Branch & Client)
// ═══════════════════════════════════════════════════════════════════════════

export interface FlowsMetaRecord {
  readonly asOfDate: string;
  readonly title: string;
  readonly unit: string;
  readonly displayDate: string;
  readonly declaredHeads: {
    readonly RETAIL: readonly string[];
    readonly SME: readonly string[];
  };
}

export interface FlowHeadSummaryRecord {
  readonly head: string;
  readonly topIn: number | null;
  readonly topOut: number | null;
}

export interface FlowCustomerRecord {
  readonly customerRank: number;
  readonly customerName: string;
  readonly amount: number;
}

export interface FlowBranchRowRecord {
  readonly id: number;
  readonly head: string;
  readonly period: EopFlowPeriod;
  readonly flow: EopFlowDirection;
  readonly rankOrder: number;
  readonly branchName: string;
  readonly amount: number;
  readonly region: string;
  readonly area: string;
  readonly areaHead: string;
  readonly clusterBranch: string;
  readonly clusterManager: string;
  readonly rbh: string;
  readonly hubName: string;
  readonly hubManager: string;
  readonly rbhSme: string;
  readonly stream: string;
  readonly customers: readonly FlowCustomerRecord[];
}

export interface FlowClientRowRecord {
  readonly id: number;
  readonly head: string;
  readonly period: EopFlowPeriod;
  readonly flow: EopFlowDirection;
  readonly rankOrder: number;
  readonly clientName: string;
  readonly amount: number;
  readonly branchName: string;
  readonly region: string;
  readonly area: string;
  readonly areaHead: string;
  readonly clusterBranch: string;
  readonly clusterManager: string;
  readonly rbh: string;
  readonly hubName: string;
  readonly hubManager: string;
  readonly rbhSme: string;
  readonly stream: string;
}

export interface FlowsHeadPeriodSheet {
  readonly head: string;
  readonly period: EopFlowPeriod;
  readonly branchInflow: readonly FlowBranchRowRecord[];
  readonly clientInflow: readonly FlowClientRowRecord[];
  readonly branchOutflow: readonly FlowBranchRowRecord[];
  readonly clientOutflow: readonly FlowClientRowRecord[];
}

export interface FlowHeadItem {
  readonly id: string;
  readonly name: string;
  readonly has_children: true;
  readonly top_in?: number;
  readonly top_out?: number;
}

export interface FlowListSection {
  readonly heading: string;
  readonly count_label: string;
  readonly hint: string;
  readonly id_key: 'rbh_id';
  readonly items: readonly FlowHeadItem[];
}

export interface FlowCustomerItem {
  readonly name: string;
  readonly amount: number;
  readonly share_pct: number;
}

export interface FlowDetailItem {
  readonly label: string;
  readonly value: string;
  readonly accent?: boolean;
}

export interface FlowRowItem {
  readonly rank: number;
  readonly name: string;
  readonly amount: number;
  readonly share_pct: number;
  readonly tip?: string;
  readonly branch_subtitle?: string;
  readonly top_customers_sum?: number;
  readonly top_customers_pct?: number;
  readonly customers?: readonly FlowCustomerItem[];
  readonly details?: readonly FlowDetailItem[];
  readonly summary_details?: readonly FlowDetailItem[];
  readonly stream_badge?: string;
}

export interface FlowBlockItem {
  readonly side: 'Branch' | 'Client';
  readonly flow: 'Inflow' | 'Outflow';
  readonly rows: readonly FlowRowItem[];
}

export interface FlowsResponse {
  readonly title: string;
  readonly subtitle: string;
  readonly context_pill?: string;
  readonly unit: string;
  readonly empty_note?: EopChildNote;
  readonly notice?: EopChildNote;
  readonly active_period?: EopFlowPeriod;
  readonly period_label?: string;
  readonly list?: FlowListSection;
  readonly blocks?: readonly FlowBlockItem[];
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. Week on Week (Weekly SC Performance & Commitments)
// ═══════════════════════════════════════════════════════════════════════════

export interface WowColumnSpec {
  readonly key: string;
  readonly label: string;
}

export interface WowMetaRecord {
  readonly asOfDate: string;
  readonly title: string;
  readonly unit: string;
  readonly dated: string;
  readonly columns: readonly WowColumnSpec[];
}

export interface WowBranchRecord {
  readonly branchKey: string;
  readonly name: string;
  readonly rbh: string;
  readonly areaHead: string;
  readonly area: string;
  readonly clusterManager: string;
  readonly clusterBranch: string;
  readonly clusterCompositeKey: string;
  readonly stream: string;
  readonly sp: number | null;
  readonly today: number | null;
  readonly wtd: number | null;
  readonly weekComm: number | null;
  readonly commVar: number | null;
  readonly sortOrder: number;
}

export interface WowDataset {
  readonly meta: WowMetaRecord;
  readonly branches: readonly WowBranchRecord[];
}

export interface WowColumnLabels {
  readonly sp: string;
  readonly today: string;
  readonly wtd: string;
  readonly commitment: string;
  readonly comm_var: string;
}

export interface WowValues {
  readonly sp?: number;
  readonly today?: number;
  readonly wtd?: number;
  readonly commitment?: number;
  readonly comm_var?: number;
}

export interface WowSummary {
  readonly style: 'book' | 'rollup' | 'leaf_total';
  readonly kicker?: string;
  readonly title?: string;
  readonly subtitle?: string;
  readonly branch_count: number;
  readonly on_commitment: number;
  readonly off_commitment: number;
  readonly values: WowValues;
}

export interface WowListItem {
  readonly id: string;
  readonly name: string;
  readonly subtitle?: string;
  readonly has_children: boolean;
  readonly tip?: string;
  readonly branch_count?: number;
  readonly on_commitment?: number;
  readonly off_commitment?: number;
  readonly is_on_commitment?: boolean;
  readonly values: WowValues;
}

export interface WowListSection {
  readonly heading: string;
  readonly count_label: string;
  readonly hint: string;
  readonly id_key: '' | 'rbh_id' | 'area_id' | 'manager_id';
  readonly items: readonly WowListItem[];
}

export interface WowResponse {
  readonly title: string;
  readonly subtitle: string;
  readonly context_pill?: string;
  readonly unit: string;
  readonly column_labels: WowColumnLabels;
  readonly empty_note?: EopChildNote;
  readonly summary?: WowSummary;
  readonly list: WowListSection;
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. Behind Base Analysis (CM/HM, Self & Service Centers)
// ═══════════════════════════════════════════════════════════════════════════

export interface BehindBaseSegmentMeta {
  readonly bookHead: string;
  readonly totalLabel: string;
  readonly volumeLabel: string;
  readonly summaryLabel: string;
  readonly heads: readonly string[];
}

export interface BehindBaseMetaRecord {
  readonly asOfDate: string;
  readonly title: string;
  readonly unit: string;
  readonly asOfDisplay: string;
  readonly columns: readonly string[];
  readonly segments: {
    readonly RETAIL: BehindBaseSegmentMeta;
    readonly SME: BehindBaseSegmentMeta;
  };
}

export interface BehindBaseManagerRecord {
  readonly segment: EopChildSegment;
  readonly entryType: 'MANAGER' | 'MANAGER_SELF';
  readonly managerKey: string;
  readonly head: string;
  readonly baseVal: number | null;
  readonly currentVal: number | null;
  readonly ytdVal: number | null;
  readonly sortOrder: number;
}

export interface BehindBaseScRecord {
  readonly segment: EopChildSegment;
  readonly scKey: string;
  readonly name: string;
  readonly head: string;
  readonly area: string;
  readonly areaHead: string;
  readonly managerKey: string;
  readonly managerBranch: string;
  readonly managerName: string;
  readonly stream: string;
  readonly baseVal: number | null;
  readonly currentVal: number | null;
  readonly ytdVal: number | null;
  readonly sortOrder: number;
}

export interface BehindBaseDataset {
  readonly meta: BehindBaseMetaRecord;
  readonly segment: EopChildSegment;
  readonly managers: readonly BehindBaseManagerRecord[];
  readonly managersSelf: readonly BehindBaseManagerRecord[];
  readonly serviceCenters: readonly BehindBaseScRecord[];
}

export interface BehindBaseCountGroup {
  readonly label: string;
  readonly short_label?: string;
  readonly total?: number;
  readonly behind: number;
  readonly above: number;
}

export interface BehindBaseBreakupRow {
  readonly label: string;
  readonly behind: number;
  readonly total: number;
  readonly behind_pct: number;
}

export interface BehindBaseBreakup {
  readonly heading: string;
  readonly trailing: string;
  readonly title: string;
  readonly badge: string;
  readonly rows: readonly BehindBaseBreakupRow[];
}

export interface BehindBaseSummary {
  readonly style: 'overview' | 'detail' | 'leaf_total';
  readonly kicker?: string;
  readonly title?: string;
  readonly subtitle?: string;
  readonly volume_heading?: string;
  readonly volume_label?: string;
  readonly counts?: readonly BehindBaseCountGroup[];
  readonly behind?: number;
  readonly above?: number;
  readonly base?: number | null;
  readonly current?: number | null;
  readonly ytd?: number | null;
}

export interface BehindBaseListItem {
  readonly id: string;
  readonly name: string;
  readonly subtitle?: string;
  readonly has_children: boolean;
  readonly tip?: string;
  readonly counts?: readonly BehindBaseCountGroup[];
  readonly behind?: number;
  readonly above?: number;
  readonly base?: number | null;
  readonly current?: number | null;
  readonly ytd?: number | null;
  readonly is_behind?: boolean;
}

export interface BehindBaseListSection {
  readonly heading: string;
  readonly count_label: string;
  readonly hint: string;
  readonly id_key: '' | 'rbh_id' | 'area_id' | 'manager_id';
  readonly items: readonly BehindBaseListItem[];
}

export interface BehindBaseResponse {
  readonly title: string;
  readonly subtitle: string;
  readonly context_pill?: string;
  readonly unit: string;
  readonly columns: readonly string[];
  readonly empty_note?: EopChildNote;
  readonly summary?: BehindBaseSummary;
  readonly breakup?: BehindBaseBreakup;
  readonly list: BehindBaseListSection;
}
