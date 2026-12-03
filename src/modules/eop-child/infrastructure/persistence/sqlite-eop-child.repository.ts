import { Injectable } from '@nestjs/common';
import { type SqlParams } from '../../../../core/database/database.types';
import { SqliteDatabaseService } from '../../../../core/database/sqlite-database.service';
import { type EopChildReportType } from '../../../../shared/domain/hierarchy-policy';
import { type UserRoleScope } from '../../../../shared/domain/role-scope.vo';
import {
  type EopChildRepositoryPort,
  type FlowsHeadCatalog,
} from '../../application/ports/eop-child.repository.port';
import {
  type BehindBaseDataset,
  type BehindBaseManagerRecord,
  type BehindBaseMetaRecord,
  type BehindBaseScRecord,
  type BehindBaseSegmentMeta,
  type EopChildSegment,
  type EopChildSnapshotMeta,
  type EopFlowDirection,
  type EopFlowPeriod,
  type FlowBranchRowRecord,
  type FlowClientRowRecord,
  type FlowCustomerRecord,
  type FlowHeadSummaryRecord,
  type FlowsHeadPeriodSheet,
  type FlowsMetaRecord,
  type MovementBranchRecord,
  type MovementClusterRecord,
  type MovementDataset,
  type MovementMetaRecord,
  type WowBranchRecord,
  type WowColumnSpec,
  type WowDataset,
  type WowMetaRecord,
} from '../../domain/entities/eop-child.entities';
import {
  isRetailOnlyScope,
  isSmeOnlyScope,
  orderedUnique,
} from '../../domain/services/eop-child-scope.helper';

interface MetadataSqlRow {
  readonly report_type: EopChildReportType;
  readonly as_of_date: string;
  readonly is_latest: number;
  readonly title: string;
  readonly unit: string;
  readonly display_date: string;
  readonly meta_json: string;
}

interface MovementClusterSqlRow {
  readonly cluster_key: string;
  readonly cluster_branch: string;
  readonly cluster_manager: string;
  readonly area: string;
  readonly area_head: string;
  readonly rbh: string;
  readonly sp_avg: number | null;
  readonly ftm_prev: number | null;
  readonly ftm_cur: number | null;
  readonly ytd_avg: number | null;
  readonly change_val: number | null;
  readonly sort_order: number;
}

interface MovementBranchSqlRow {
  readonly branch_key: string;
  readonly name: string;
  readonly cluster_key: string;
  readonly cluster_manager: string;
  readonly area: string;
  readonly area_head: string;
  readonly rbh: string;
  readonly stream: string;
  readonly sp_avg: number | null;
  readonly ftm_prev: number | null;
  readonly ftm_cur: number | null;
  readonly ytd_avg: number | null;
  readonly change_val: number | null;
  readonly sort_order: number;
}

interface WowBranchSqlRow {
  readonly branch_key: string;
  readonly name: string;
  readonly rbh: string;
  readonly area_head: string;
  readonly area: string;
  readonly cluster_manager: string;
  readonly cluster_branch: string;
  readonly cluster_composite_key: string;
  readonly stream: string;
  readonly sp: number | null;
  readonly today: number | null;
  readonly wtd: number | null;
  readonly week_comm: number | null;
  readonly comm_var: number | null;
  readonly sort_order: number;
}

interface BehindBaseManagerSqlRow {
  readonly segment: EopChildSegment;
  readonly entry_type: 'MANAGER' | 'MANAGER_SELF';
  readonly manager_key: string;
  readonly head: string;
  readonly base_val: number | null;
  readonly current_val: number | null;
  readonly ytd_val: number | null;
  readonly sort_order: number;
}

interface BehindBaseScSqlRow {
  readonly segment: EopChildSegment;
  readonly sc_key: string;
  readonly name: string;
  readonly head: string;
  readonly area: string;
  readonly area_head: string;
  readonly manager_key: string;
  readonly manager_branch: string;
  readonly manager_name: string;
  readonly stream: string;
  readonly base_val: number | null;
  readonly current_val: number | null;
  readonly ytd_val: number | null;
  readonly sort_order: number;
}

interface HeadOnlySqlRow {
  readonly head: string;
}

interface FlowTopSqlRow {
  readonly head: string;
  readonly period: EopFlowPeriod;
  readonly flow: EopFlowDirection;
  readonly amount: number;
}

interface FlowBranchSqlRow {
  readonly id: number;
  readonly head: string;
  readonly period: EopFlowPeriod;
  readonly flow: EopFlowDirection;
  readonly rank_order: number;
  readonly branch_name: string;
  readonly amount: number;
  readonly region: string;
  readonly area: string;
  readonly area_head: string;
  readonly cluster_branch: string;
  readonly cluster_manager: string;
  readonly rbh: string;
  readonly hub_name: string;
  readonly hub_manager: string;
  readonly rbh_sme: string;
  readonly stream: string;
}

interface FlowCustomerSqlRow {
  readonly flow_branch_id: number;
  readonly customer_rank: number;
  readonly customer_name: string;
  readonly amount: number;
}

interface FlowClientSqlRow {
  readonly id: number;
  readonly head: string;
  readonly period: EopFlowPeriod;
  readonly flow: EopFlowDirection;
  readonly rank_order: number;
  readonly client_name: string;
  readonly amount: number;
  readonly branch_name: string;
  readonly region: string;
  readonly area: string;
  readonly area_head: string;
  readonly cluster_branch: string;
  readonly cluster_manager: string;
  readonly rbh: string;
  readonly hub_name: string;
  readonly hub_manager: string;
  readonly rbh_sme: string;
  readonly stream: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string');
}

function asNullableNumber(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return null;
  }
  return Number(value);
}

function parseMovementMeta(snapshot: EopChildSnapshotMeta): MovementMetaRecord {
  const m = snapshot.metaJson;
  return {
    asOfDate: snapshot.asOfDate,
    title: snapshot.title,
    unit: snapshot.unit,
    displayDate: snapshot.displayDate,
    product: asString(m['product'], 'Current Account'),
    segment: asString(m['segment'], 'Retail'),
    baselineLabel: asString(m['baseline_label'], '26-Aug-26'),
    currentMonth: asString(m['current_month'], 'Oct'),
    previousMonth: asString(m['previous_month'], 'Sep'),
    partialClusters: Boolean(m['partial_clusters']),
  };
}

function parseWowMeta(snapshot: EopChildSnapshotMeta): WowMetaRecord {
  const rawCols = snapshot.metaJson['columns'];
  const columns: WowColumnSpec[] = [];
  if (Array.isArray(rawCols)) {
    for (const entry of rawCols) {
      if (isRecord(entry)) {
        const key = asString(entry['key']);
        const label = asString(entry['label']);
        if (key && label) {
          columns.push({ key, label });
        }
      }
    }
  }
  return {
    asOfDate: snapshot.asOfDate,
    title: snapshot.title,
    unit: snapshot.unit,
    dated: snapshot.displayDate,
    columns,
  };
}

function parseBehindBaseSegmentMeta(
  raw: unknown,
  defaults: {
    readonly totalLabel: string;
    readonly volumeLabel: string;
    readonly summaryLabel: string;
  },
): BehindBaseSegmentMeta {
  const rec = isRecord(raw) ? raw : {};
  return {
    bookHead: asString(rec['book_head']),
    totalLabel: asString(rec['total_label'], defaults.totalLabel),
    volumeLabel: asString(rec['volume_label'], defaults.volumeLabel),
    summaryLabel: asString(rec['summary_label'], defaults.summaryLabel),
    heads: asStringArray(rec['heads']),
  };
}

function parseBehindBaseMeta(snapshot: EopChildSnapshotMeta): BehindBaseMetaRecord {
  const m = snapshot.metaJson;
  const segs = isRecord(m['segments']) ? m['segments'] : {};
  return {
    asOfDate: snapshot.asOfDate,
    title: snapshot.title,
    unit: snapshot.unit,
    asOfDisplay: snapshot.displayDate,
    columns: asStringArray(m['columns']),
    segments: {
      RETAIL: parseBehindBaseSegmentMeta(segs['retail'], {
        totalLabel: 'Total CM',
        volumeLabel: 'Total - FE',
        summaryLabel: 'SUMMARY – FE',
      }),
      SME: parseBehindBaseSegmentMeta(segs['sme'], {
        totalLabel: 'Total HM',
        volumeLabel: 'Total - AHP',
        summaryLabel: 'SUMMARY – AHP',
      }),
    },
  };
}

function parseFlowsMeta(snapshot: EopChildSnapshotMeta): FlowsMetaRecord {
  const segs = isRecord(snapshot.metaJson['segments']) ? snapshot.metaJson['segments'] : {};
  const retailSeg = isRecord(segs['retail']) ? segs['retail'] : {};
  const smeSeg = isRecord(segs['sme']) ? segs['sme'] : {};
  return {
    asOfDate: snapshot.asOfDate,
    title: snapshot.title,
    unit: snapshot.unit,
    displayDate: snapshot.displayDate,
    declaredHeads: {
      RETAIL: asStringArray(retailSeg['heads']),
      SME: asStringArray(smeSeg['heads']),
    },
  };
}

@Injectable()
export class SqliteEopChildRepository implements EopChildRepositoryPort {
  constructor(private readonly db: SqliteDatabaseService) {}

  resolveSnapshot(
    reportType: EopChildReportType,
    requestedAsOfDate?: string,
  ): Promise<EopChildSnapshotMeta | null> {
    const row = requestedAsOfDate
      ? this.db.queryOne<MetadataSqlRow>(
          `SELECT report_type, as_of_date, is_latest, title, unit, display_date, meta_json
           FROM eop_child_metadata
           WHERE report_type = :report_type AND as_of_date <= :as_of_date
           ORDER BY as_of_date DESC
           LIMIT 1;`,
          { report_type: reportType, as_of_date: requestedAsOfDate },
        )
      : this.db.queryOne<MetadataSqlRow>(
          `SELECT report_type, as_of_date, is_latest, title, unit, display_date, meta_json
           FROM eop_child_metadata
           WHERE report_type = :report_type
           ORDER BY is_latest DESC, as_of_date DESC
           LIMIT 1;`,
          { report_type: reportType },
        );

    if (!row) {
      return Promise.resolve(null);
    }

    return Promise.resolve({
      reportType: row.report_type,
      asOfDate: row.as_of_date,
      isLatest: Number(row.is_latest) === 1,
      title: row.title,
      unit: row.unit,
      displayDate: row.display_date,
      metaJson: parseJsonObject(row.meta_json),
    });
  }

  getMovementDataset(snapshot: EopChildSnapshotMeta): Promise<MovementDataset> {
    const clusterRows = this.db.queryAll<MovementClusterSqlRow>(
      `SELECT cluster_key, cluster_branch, cluster_manager, area, area_head, rbh,
              sp_avg, ftm_prev, ftm_cur, ytd_avg, change_val, sort_order
       FROM eop_child_movement_clusters
       WHERE as_of_date = :as_of_date
       ORDER BY sort_order ASC;`,
      { as_of_date: snapshot.asOfDate },
    );

    const branchRows = this.db.queryAll<MovementBranchSqlRow>(
      `SELECT branch_key, name, cluster_key, cluster_manager, area, area_head, rbh, stream,
              sp_avg, ftm_prev, ftm_cur, ytd_avg, change_val, sort_order
       FROM eop_child_movement_branches
       WHERE as_of_date = :as_of_date
       ORDER BY sort_order ASC;`,
      { as_of_date: snapshot.asOfDate },
    );

    const clusters: MovementClusterRecord[] = clusterRows.map((r) => ({
      clusterKey: r.cluster_key,
      clusterBranch: r.cluster_branch,
      clusterManager: r.cluster_manager,
      area: r.area,
      areaHead: r.area_head,
      rbh: r.rbh,
      spAvg: asNullableNumber(r.sp_avg),
      ftmPrev: asNullableNumber(r.ftm_prev),
      ftmCur: asNullableNumber(r.ftm_cur),
      ytdAvg: asNullableNumber(r.ytd_avg),
      changeVal: asNullableNumber(r.change_val),
      sortOrder: Number(r.sort_order),
    }));

    const branches: MovementBranchRecord[] = branchRows.map((r) => ({
      branchKey: r.branch_key,
      name: r.name,
      clusterKey: r.cluster_key,
      clusterManager: r.cluster_manager,
      area: r.area,
      areaHead: r.area_head,
      rbh: r.rbh,
      stream: r.stream,
      spAvg: asNullableNumber(r.sp_avg),
      ftmPrev: asNullableNumber(r.ftm_prev),
      ftmCur: asNullableNumber(r.ftm_cur),
      ytdAvg: asNullableNumber(r.ytd_avg),
      changeVal: asNullableNumber(r.change_val),
      sortOrder: Number(r.sort_order),
    }));

    return Promise.resolve({
      meta: parseMovementMeta(snapshot),
      clusters,
      branches,
    });
  }

  getWowDataset(snapshot: EopChildSnapshotMeta): Promise<WowDataset> {
    const branchRows = this.db.queryAll<WowBranchSqlRow>(
      `SELECT branch_key, name, rbh, area_head, area, cluster_manager, cluster_branch,
              cluster_composite_key, stream, sp, today, wtd, week_comm, comm_var, sort_order
       FROM eop_child_wow_branches
       WHERE as_of_date = :as_of_date
       ORDER BY sort_order ASC;`,
      { as_of_date: snapshot.asOfDate },
    );

    const branches: WowBranchRecord[] = branchRows.map((r) => ({
      branchKey: r.branch_key,
      name: r.name,
      rbh: r.rbh,
      areaHead: r.area_head,
      area: r.area,
      clusterManager: r.cluster_manager,
      clusterBranch: r.cluster_branch,
      clusterCompositeKey: r.cluster_composite_key,
      stream: r.stream,
      sp: asNullableNumber(r.sp),
      today: asNullableNumber(r.today),
      wtd: asNullableNumber(r.wtd),
      weekComm: asNullableNumber(r.week_comm),
      commVar: asNullableNumber(r.comm_var),
      sortOrder: Number(r.sort_order),
    }));

    return Promise.resolve({
      meta: parseWowMeta(snapshot),
      branches,
    });
  }

  getBehindBaseDataset(
    snapshot: EopChildSnapshotMeta,
    segment: EopChildSegment,
  ): Promise<BehindBaseDataset> {
    const managerRows = this.db.queryAll<BehindBaseManagerSqlRow>(
      `SELECT segment, entry_type, manager_key, head, base_val, current_val, ytd_val, sort_order
       FROM eop_child_behind_base_managers
       WHERE as_of_date = :as_of_date AND segment = :segment
       ORDER BY sort_order ASC;`,
      { as_of_date: snapshot.asOfDate, segment },
    );

    const scRows = this.db.queryAll<BehindBaseScSqlRow>(
      `SELECT segment, sc_key, name, head, area, area_head,
              manager_key, manager_branch, manager_name, stream,
              base_val, current_val, ytd_val, sort_order
       FROM eop_child_behind_base_sc
       WHERE as_of_date = :as_of_date AND segment = :segment
       ORDER BY sort_order ASC;`,
      { as_of_date: snapshot.asOfDate, segment },
    );

    const managers: BehindBaseManagerRecord[] = [];
    const managersSelf: BehindBaseManagerRecord[] = [];
    for (const r of managerRows) {
      const rec: BehindBaseManagerRecord = {
        segment: r.segment,
        entryType: r.entry_type,
        managerKey: r.manager_key,
        head: r.head,
        baseVal: asNullableNumber(r.base_val),
        currentVal: asNullableNumber(r.current_val),
        ytdVal: asNullableNumber(r.ytd_val),
        sortOrder: Number(r.sort_order),
      };
      if (r.entry_type === 'MANAGER_SELF') {
        managersSelf.push(rec);
      } else {
        managers.push(rec);
      }
    }

    const serviceCenters: BehindBaseScRecord[] = scRows.map((r) => ({
      segment: r.segment,
      scKey: r.sc_key,
      name: r.name,
      head: r.head,
      area: r.area,
      areaHead: r.area_head,
      managerKey: r.manager_key,
      managerBranch: r.manager_branch,
      managerName: r.manager_name,
      stream: r.stream,
      baseVal: asNullableNumber(r.base_val),
      currentVal: asNullableNumber(r.current_val),
      ytdVal: asNullableNumber(r.ytd_val),
      sortOrder: Number(r.sort_order),
    }));

    return Promise.resolve({
      meta: parseBehindBaseMeta(snapshot),
      segment,
      managers,
      managersSelf,
      serviceCenters,
    });
  }

  getFlowsHeadCatalog(
    snapshot: EopChildSnapshotMeta,
    segment: EopChildSegment,
    scope: UserRoleScope,
  ): Promise<FlowsHeadCatalog> {
    const meta = parseFlowsMeta(snapshot);
    const dbHeads = this.db.queryAll<HeadOnlySqlRow>(
      `SELECT DISTINCT head
       FROM (
         SELECT head, id FROM eop_child_flows_branches
          WHERE as_of_date = :as_of_date AND segment = :segment
         UNION ALL
         SELECT head, id FROM eop_child_flows_clients
          WHERE as_of_date = :as_of_date AND segment = :segment
       )
       ORDER BY id ASC;`,
      { as_of_date: snapshot.asOfDate, segment },
    );

    const presentSet = new Set(dbHeads.map((r) => r.head));
    const declared = meta.declaredHeads[segment];
    const allHeads = orderedUnique([
      ...declared.filter((h) => presentSet.has(h)),
      ...dbHeads.map((r) => r.head),
    ]);

    if (scope.isWholeBook) {
      return Promise.resolve({ meta, allHeads, scopedHeads: allHeads });
    }

    const isSme = segment === 'SME';
    if ((isSme && isRetailOnlyScope(scope)) || (!isSme && isSmeOnlyScope(scope))) {
      return Promise.resolve({ meta, allHeads, scopedHeads: [] });
    }

    if ((isSme && scope.role === 'RBH_SME') || (!isSme && scope.role === 'RBH_RETAIL')) {
      const scopedHeads = allHeads.filter((h) => h === scope.person);
      return Promise.resolve({ meta, allHeads, scopedHeads });
    }

    let filterColumn: string;
    switch (scope.role) {
      case 'AREA_HEAD':
        filterColumn = 'area_head';
        break;
      case 'CLUSTER_MANAGER':
        filterColumn = 'cluster_manager';
        break;
      case 'HUB_MANAGER':
        filterColumn = 'hub_manager';
        break;
      case 'BRANCH':
        filterColumn = 'branch_name';
        break;
      default:
        return Promise.resolve({ meta, allHeads, scopedHeads: [] });
    }

    const matchedRows = this.db.queryAll<HeadOnlySqlRow>(
      `SELECT DISTINCT head FROM eop_child_flows_branches
        WHERE as_of_date = :as_of_date AND segment = :segment AND ${filterColumn} = :person
       UNION
       SELECT DISTINCT head FROM eop_child_flows_clients
        WHERE as_of_date = :as_of_date AND segment = :segment AND ${filterColumn} = :person;`,
      {
        as_of_date: snapshot.asOfDate,
        segment,
        person: scope.person,
      },
    );
    const matchedSet = new Set(matchedRows.map((r) => r.head));
    const scopedHeads = allHeads.filter((h) => matchedSet.has(h));

    return Promise.resolve({ meta, allHeads, scopedHeads });
  }

  getFlowsLevel1Summaries(
    asOfDate: string,
    segment: EopChildSegment,
    heads: readonly string[],
  ): Promise<readonly FlowHeadSummaryRecord[]> {
    if (heads.length === 0) {
      return Promise.resolve([]);
    }

    const rows = this.db.queryAll<FlowTopSqlRow>(
      `SELECT head, period, flow, amount
       FROM eop_child_flows_branches
       WHERE as_of_date = :as_of_date AND segment = :segment AND rank_order = 1
       ORDER BY CASE period WHEN 'YTD' THEN 0 WHEN 'MTD' THEN 1 ELSE 2 END ASC;`,
      { as_of_date: asOfDate, segment },
    );

    const byHead = new Map<
      string,
      { period: EopFlowPeriod; topIn: number | null; topOut: number | null }
    >();

    for (const r of rows) {
      const existing = byHead.get(r.head);
      if (!existing) {
        byHead.set(r.head, {
          period: r.period,
          topIn: r.flow === 'INFLOW' ? Number(r.amount) : null,
          topOut: r.flow === 'OUTFLOW' ? Number(r.amount) : null,
        });
      } else if (existing.period === r.period) {
        if (r.flow === 'INFLOW' && existing.topIn === null) {
          existing.topIn = Number(r.amount);
        } else if (r.flow === 'OUTFLOW' && existing.topOut === null) {
          existing.topOut = Number(r.amount);
        }
      }
    }

    return Promise.resolve(
      heads.map((head) => {
        const entry = byHead.get(head);
        return {
          head,
          topIn: entry?.topIn ?? null,
          topOut: entry?.topOut ?? null,
        };
      }),
    );
  }

  getFlowsHeadPeriodSheet(
    asOfDate: string,
    segment: EopChildSegment,
    head: string,
    period: EopFlowPeriod,
  ): Promise<FlowsHeadPeriodSheet> {
    const branchRows = this.db.queryAll<FlowBranchSqlRow>(
      `SELECT id, head, period, flow, rank_order, branch_name, amount,
              region, area, area_head, cluster_branch, cluster_manager, rbh,
              hub_name, hub_manager, rbh_sme, stream
       FROM eop_child_flows_branches
       WHERE as_of_date = :as_of_date AND segment = :segment AND head = :head AND period = :period
       ORDER BY flow ASC, rank_order ASC;`,
      { as_of_date: asOfDate, segment, head, period },
    );

    const customersByBranchId = new Map<number, FlowCustomerRecord[]>();
    if (branchRows.length > 0) {
      const idParams: SqlParams = {};
      const placeholders = branchRows.map((row, idx) => {
        const key = `bid_${idx}`;
        idParams[key] = Number(row.id);
        return `:${key}`;
      });

      const custRows = this.db.queryAll<FlowCustomerSqlRow>(
        `SELECT flow_branch_id, customer_rank, customer_name, amount
         FROM eop_child_flows_branch_customers
         WHERE flow_branch_id IN (${placeholders.join(', ')})
         ORDER BY flow_branch_id ASC, customer_rank ASC;`,
        idParams,
      );

      for (const c of custRows) {
        const parentId = Number(c.flow_branch_id);
        const list = customersByBranchId.get(parentId) ?? [];
        list.push({
          customerRank: Number(c.customer_rank),
          customerName: c.customer_name,
          amount: Number(c.amount),
        });
        customersByBranchId.set(parentId, list);
      }
    }

    const clientRows = this.db.queryAll<FlowClientSqlRow>(
      `SELECT id, head, period, flow, rank_order, client_name, amount,
              branch_name, region, area, area_head, cluster_branch, cluster_manager, rbh,
              hub_name, hub_manager, rbh_sme, stream
       FROM eop_child_flows_clients
       WHERE as_of_date = :as_of_date AND segment = :segment AND head = :head AND period = :period
       ORDER BY flow ASC, rank_order ASC;`,
      { as_of_date: asOfDate, segment, head, period },
    );

    const mapBranch = (r: FlowBranchSqlRow): FlowBranchRowRecord => ({
      id: Number(r.id),
      head: r.head,
      period: r.period,
      flow: r.flow,
      rankOrder: Number(r.rank_order),
      branchName: r.branch_name,
      amount: Number(r.amount),
      region: r.region,
      area: r.area,
      areaHead: r.area_head,
      clusterBranch: r.cluster_branch,
      clusterManager: r.cluster_manager,
      rbh: r.rbh,
      hubName: r.hub_name,
      hubManager: r.hub_manager,
      rbhSme: r.rbh_sme,
      stream: r.stream,
      customers: customersByBranchId.get(Number(r.id)) ?? [],
    });

    const mapClient = (r: FlowClientSqlRow): FlowClientRowRecord => ({
      id: Number(r.id),
      head: r.head,
      period: r.period,
      flow: r.flow,
      rankOrder: Number(r.rank_order),
      clientName: r.client_name,
      amount: Number(r.amount),
      branchName: r.branch_name,
      region: r.region,
      area: r.area,
      areaHead: r.area_head,
      clusterBranch: r.cluster_branch,
      clusterManager: r.cluster_manager,
      rbh: r.rbh,
      hubName: r.hub_name,
      hubManager: r.hub_manager,
      rbhSme: r.rbh_sme,
      stream: r.stream,
    });

    const branchInflow: FlowBranchRowRecord[] = [];
    const branchOutflow: FlowBranchRowRecord[] = [];
    for (const r of branchRows) {
      if (r.flow === 'OUTFLOW') {
        branchOutflow.push(mapBranch(r));
      } else {
        branchInflow.push(mapBranch(r));
      }
    }

    const clientInflow: FlowClientRowRecord[] = [];
    const clientOutflow: FlowClientRowRecord[] = [];
    for (const r of clientRows) {
      if (r.flow === 'OUTFLOW') {
        clientOutflow.push(mapClient(r));
      } else {
        clientInflow.push(mapClient(r));
      }
    }

    return Promise.resolve({
      head,
      period,
      branchInflow,
      clientInflow,
      branchOutflow,
      clientOutflow,
    });
  }
}
