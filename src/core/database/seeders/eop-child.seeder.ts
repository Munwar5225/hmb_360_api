import { join } from 'node:path';
import type { SqliteDatabaseService } from '../sqlite-database.service';
import { readJsonFile, round2 } from './seed-math.utils';

interface RawMovementCluster {
  readonly cluster_key: string;
  readonly cluster_branch: string;
  readonly cluster_manager: string;
  readonly area?: string;
  readonly area_head: string;
  readonly rbh: string;
  readonly sp_avg?: number | null;
  readonly ftm_prev?: number | null;
  readonly ftm_cur?: number | null;
  readonly ytd_avg?: number | null;
  readonly change?: number | null;
}

interface RawMovementBranch {
  readonly key: string;
  readonly name: string;
  readonly cluster_key: string;
  readonly cluster_manager: string;
  readonly area?: string;
  readonly area_head: string;
  readonly rbh: string;
  readonly stream?: string;
  readonly sp_avg?: number | null;
  readonly ftm_prev?: number | null;
  readonly ftm_cur?: number | null;
  readonly ytd_avg?: number | null;
  readonly change?: number | null;
}

interface RawMovementSeed {
  readonly title: string;
  readonly product: string;
  readonly segment: string;
  readonly unit: string;
  readonly as_of: string;
  readonly baseline_label: string;
  readonly current_month: string;
  readonly previous_month: string;
  readonly scope?: { readonly partial_clusters?: boolean };
  readonly clusters: readonly RawMovementCluster[];
  readonly branches: readonly RawMovementBranch[];
}

interface RawWowBranch {
  readonly key: string;
  readonly name: string;
  readonly rbh: string;
  readonly area_head: string;
  readonly area?: string;
  readonly cluster_manager: string;
  readonly cluster_branch: string;
  readonly stream?: string;
  readonly values: {
    readonly sp?: number | null;
    readonly today?: number | null;
    readonly wtd?: number | null;
    readonly commitment?: number | null;
    readonly comm_var?: number | null;
  };
}

interface RawWowSeed {
  readonly title: string;
  readonly dated: string;
  readonly unit: string;
  readonly columns: ReadonlyArray<{ readonly key: string; readonly label: string }>;
  readonly branches: readonly RawWowBranch[];
}

interface RawBehindBaseManager {
  readonly key: string;
  readonly head: string;
  readonly base?: number | null;
  readonly current?: number | null;
  readonly ytd?: number | null;
}

interface RawBehindBaseSc {
  readonly key: string;
  readonly name: string;
  readonly head: string;
  readonly area?: string;
  readonly area_head?: string;
  readonly cluster_key?: string;
  readonly cluster_branch?: string;
  readonly cluster_manager?: string;
  readonly hub_key?: string;
  readonly hub_name?: string;
  readonly hub_manager?: string;
  readonly stream?: string;
  readonly base?: number | null;
  readonly current?: number | null;
  readonly ytd?: number | null;
}

interface RawBehindBaseSegment {
  readonly book_head: string;
  readonly total_label: string;
  readonly volume_label: string;
  readonly summary_label: string;
  readonly heads: readonly string[];
  readonly breakup: {
    readonly manager: string;
    readonly manager_self: string;
    readonly service_center: string;
  };
  readonly managers: readonly RawBehindBaseManager[];
  readonly managers_self: readonly RawBehindBaseManager[];
  readonly service_centers: readonly RawBehindBaseSc[];
}

interface RawBehindBaseSeed {
  readonly title: string;
  readonly as_of: string;
  readonly unit: string;
  readonly columns: readonly string[];
  readonly segments: {
    readonly retail: RawBehindBaseSegment;
    readonly sme: RawBehindBaseSegment;
  };
}

interface RawFlowsBranchMeta {
  readonly name?: string;
  readonly region?: string;
  readonly area?: string;
  readonly area_head?: string;
  readonly cluster_branch?: string;
  readonly cluster_manager?: string;
  readonly rbh?: string;
  readonly hub_name?: string;
  readonly hub_manager?: string;
  readonly rbh_sme?: string;
  readonly stream?: string;
}

interface RawFlowsCustomer {
  readonly name: string;
  readonly amount: number;
}

interface RawFlowsRow {
  readonly name: string;
  readonly amount: number;
  readonly branch?: RawFlowsBranchMeta;
  readonly customers?: readonly RawFlowsCustomer[];
}

interface RawFlowsBlock {
  readonly side: string;
  readonly flow: string;
  readonly rows: readonly RawFlowsRow[];
}

interface RawFlowsPeriod {
  readonly key: string;
  readonly label: string;
  readonly blocks: readonly RawFlowsBlock[];
}

interface RawFlowsHead {
  readonly head: string;
  readonly periods: readonly RawFlowsPeriod[];
}

interface RawFlowsSeed {
  readonly title: string;
  readonly unit: string;
  readonly as_of: string;
  readonly segments: {
    readonly retail: readonly RawFlowsHead[];
    readonly sme: readonly RawFlowsHead[];
  };
}

export interface EopChildSeedCounts {
  readonly eopChildMetadata: number;
  readonly eopChildMovementClusters: number;
  readonly eopChildMovementBranches: number;
  readonly eopChildWowBranches: number;
  readonly eopChildBehindBaseManagers: number;
  readonly eopChildBehindBaseSc: number;
  readonly eopChildFlowsBranches: number;
  readonly eopChildFlowsBranchCustomers: number;
  readonly eopChildFlowsClients: number;
}

const CHILD_SNAPSHOTS: ReadonlyArray<{
  readonly asOfDate: string;
  readonly isLatest: 0 | 1;
  readonly factor: number;
}> = [
  { asOfDate: '2026-09-22', isLatest: 1, factor: 1 },
  { asOfDate: '2026-09-15', isLatest: 0, factor: 0.96 },
];

function scaleNullable(value: number | null | undefined, factor: number): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  return factor === 1 ? value : round2(value * factor);
}

export class EopChildSeeder {
  static sourceFiles(mockAssetsDir: string): string[] {
    const dir = join(mockAssetsDir, 'eop_child');
    return [
      join(dir, 'seed_movement.json'),
      join(dir, 'seed_week_on_week.json'),
      join(dir, 'seed_behind_base.json'),
      join(dir, 'seed_flows.json'),
    ];
  }

  seed(db: SqliteDatabaseService, mockAssetsDir: string): EopChildSeedCounts {
    const dir = join(mockAssetsDir, 'eop_child');
    const movement = readJsonFile<RawMovementSeed>(join(dir, 'seed_movement.json'));
    const wow = readJsonFile<RawWowSeed>(join(dir, 'seed_week_on_week.json'));
    const behindBase = readJsonFile<RawBehindBaseSeed>(join(dir, 'seed_behind_base.json'));
    const flows = readJsonFile<RawFlowsSeed>(join(dir, 'seed_flows.json'));

    const insertMeta = db.prepare(`
      INSERT INTO eop_child_metadata (
        report_type, as_of_date, is_latest, title, unit, display_date, meta_json
      ) VALUES (
        :report_type, :as_of_date, :is_latest, :title, :unit, :display_date, :meta_json
      );
    `);

    const insertMvCluster = db.prepare(`
      INSERT INTO eop_child_movement_clusters (
        as_of_date, cluster_key, cluster_branch, cluster_manager, area, area_head, rbh,
        sp_avg, ftm_prev, ftm_cur, ytd_avg, change_val, sort_order
      ) VALUES (
        :as_of_date, :cluster_key, :cluster_branch, :cluster_manager, :area, :area_head, :rbh,
        :sp_avg, :ftm_prev, :ftm_cur, :ytd_avg, :change_val, :sort_order
      );
    `);

    const insertMvBranch = db.prepare(`
      INSERT INTO eop_child_movement_branches (
        as_of_date, branch_key, name, cluster_key, cluster_manager, area, area_head, rbh, stream,
        sp_avg, ftm_prev, ftm_cur, ytd_avg, change_val, sort_order
      ) VALUES (
        :as_of_date, :branch_key, :name, :cluster_key, :cluster_manager, :area, :area_head, :rbh, :stream,
        :sp_avg, :ftm_prev, :ftm_cur, :ytd_avg, :change_val, :sort_order
      );
    `);

    const insertWowBranch = db.prepare(`
      INSERT INTO eop_child_wow_branches (
        as_of_date, branch_key, name, rbh, area_head, area, cluster_manager, cluster_branch,
        cluster_composite_key, stream, sp, today, wtd, week_comm, comm_var, sort_order
      ) VALUES (
        :as_of_date, :branch_key, :name, :rbh, :area_head, :area, :cluster_manager, :cluster_branch,
        :cluster_composite_key, :stream, :sp, :today, :wtd, :week_comm, :comm_var, :sort_order
      );
    `);

    const insertBbManager = db.prepare(`
      INSERT INTO eop_child_behind_base_managers (
        as_of_date, segment, entry_type, manager_key, head, base_val, current_val, ytd_val, sort_order
      ) VALUES (
        :as_of_date, :segment, :entry_type, :manager_key, :head, :base_val, :current_val, :ytd_val, :sort_order
      );
    `);

    const insertBbSc = db.prepare(`
      INSERT INTO eop_child_behind_base_sc (
        as_of_date, segment, sc_key, name, head, area, area_head,
        manager_key, manager_branch, manager_name, stream,
        base_val, current_val, ytd_val, sort_order
      ) VALUES (
        :as_of_date, :segment, :sc_key, :name, :head, :area, :area_head,
        :manager_key, :manager_branch, :manager_name, :stream,
        :base_val, :current_val, :ytd_val, :sort_order
      );
    `);

    const insertFlowBranch = db.prepare(`
      INSERT INTO eop_child_flows_branches (
        as_of_date, segment, head, period, flow, rank_order, branch_name, amount,
        region, area, area_head, cluster_branch, cluster_manager, rbh,
        hub_name, hub_manager, rbh_sme, stream
      ) VALUES (
        :as_of_date, :segment, :head, :period, :flow, :rank_order, :branch_name, :amount,
        :region, :area, :area_head, :cluster_branch, :cluster_manager, :rbh,
        :hub_name, :hub_manager, :rbh_sme, :stream
      );
    `);

    const insertFlowCustomer = db.prepare(`
      INSERT INTO eop_child_flows_branch_customers (
        flow_branch_id, customer_rank, customer_name, amount
      ) VALUES (
        :flow_branch_id, :customer_rank, :customer_name, :amount
      );
    `);

    const insertFlowClient = db.prepare(`
      INSERT INTO eop_child_flows_clients (
        as_of_date, segment, head, period, flow, rank_order, client_name, amount,
        branch_name, region, area, area_head, cluster_branch, cluster_manager, rbh,
        hub_name, hub_manager, rbh_sme, stream
      ) VALUES (
        :as_of_date, :segment, :head, :period, :flow, :rank_order, :client_name, :amount,
        :branch_name, :region, :area, :area_head, :cluster_branch, :cluster_manager, :rbh,
        :hub_name, :hub_manager, :rbh_sme, :stream
      );
    `);

    let metaCount = 0;
    let mvClusterCount = 0;
    let mvBranchCount = 0;
    let wowBranchCount = 0;
    let bbManagerCount = 0;
    let bbScCount = 0;
    let flowBranchCount = 0;
    let flowCustomerCount = 0;
    let flowClientCount = 0;

    for (const snap of CHILD_SNAPSHOTS) {
      const f = snap.factor;

      // 1. Movement
      const movementTitle = movement.title.replace(/Campaing/gi, 'Campaign');
      insertMeta.run({
        report_type: 'movement',
        as_of_date: snap.asOfDate,
        is_latest: snap.isLatest,
        title: movementTitle,
        unit: movement.unit,
        display_date: movement.as_of,
        meta_json: JSON.stringify({
          product: movement.product,
          segment: movement.segment,
          baseline_label: movement.baseline_label,
          current_month: movement.current_month,
          previous_month: movement.previous_month,
          partial_clusters: Boolean(movement.scope?.partial_clusters),
        }),
      });
      metaCount += 1;

      movement.clusters.forEach((c, idx) => {
        insertMvCluster.run({
          as_of_date: snap.asOfDate,
          cluster_key: c.cluster_key,
          cluster_branch: c.cluster_branch,
          cluster_manager: c.cluster_manager,
          area: c.area ?? '',
          area_head: c.area_head,
          rbh: c.rbh,
          sp_avg: scaleNullable(c.sp_avg, f),
          ftm_prev: scaleNullable(c.ftm_prev, f),
          ftm_cur: scaleNullable(c.ftm_cur, f),
          ytd_avg: scaleNullable(c.ytd_avg, f),
          change_val: scaleNullable(c.change, f),
          sort_order: idx,
        });
        mvClusterCount += 1;
      });

      movement.branches.forEach((b, idx) => {
        insertMvBranch.run({
          as_of_date: snap.asOfDate,
          branch_key: b.key,
          name: b.name,
          cluster_key: b.cluster_key,
          cluster_manager: b.cluster_manager,
          area: b.area ?? '',
          area_head: b.area_head,
          rbh: b.rbh,
          stream: b.stream ?? '',
          sp_avg: scaleNullable(b.sp_avg, f),
          ftm_prev: scaleNullable(b.ftm_prev, f),
          ftm_cur: scaleNullable(b.ftm_cur, f),
          ytd_avg: scaleNullable(b.ytd_avg, f),
          change_val: scaleNullable(b.change, f),
          sort_order: idx,
        });
        mvBranchCount += 1;
      });

      // 2. Week on Week
      insertMeta.run({
        report_type: 'week_on_week',
        as_of_date: snap.asOfDate,
        is_latest: snap.isLatest,
        title: wow.title,
        unit: wow.unit,
        display_date: wow.dated,
        meta_json: JSON.stringify({
          columns: wow.columns,
        }),
      });
      metaCount += 1;

      wow.branches.forEach((b, idx) => {
        insertWowBranch.run({
          as_of_date: snap.asOfDate,
          branch_key: b.key,
          name: b.name,
          rbh: b.rbh,
          area_head: b.area_head,
          area: b.area ?? '',
          cluster_manager: b.cluster_manager,
          cluster_branch: b.cluster_branch,
          cluster_composite_key: `${b.area_head}|${b.cluster_manager}|${b.cluster_branch}`,
          stream: b.stream ?? '',
          sp: scaleNullable(b.values.sp, f),
          today: scaleNullable(b.values.today, f),
          wtd: scaleNullable(b.values.wtd, f),
          week_comm: scaleNullable(b.values.commitment, f),
          comm_var: scaleNullable(b.values.comm_var, f),
          sort_order: idx,
        });
        wowBranchCount += 1;
      });

      // 3. Behind Base
      insertMeta.run({
        report_type: 'behind_base',
        as_of_date: snap.asOfDate,
        is_latest: snap.isLatest,
        title: behindBase.title,
        unit: behindBase.unit,
        display_date: behindBase.as_of,
        meta_json: JSON.stringify({
          columns: behindBase.columns,
          segments: {
            retail: {
              book_head: behindBase.segments.retail.book_head,
              total_label: behindBase.segments.retail.total_label,
              volume_label: behindBase.segments.retail.volume_label,
              summary_label: behindBase.segments.retail.summary_label,
              heads: behindBase.segments.retail.heads,
              breakup: behindBase.segments.retail.breakup,
            },
            sme: {
              book_head: behindBase.segments.sme.book_head,
              total_label: behindBase.segments.sme.total_label,
              volume_label: behindBase.segments.sme.volume_label,
              summary_label: behindBase.segments.sme.summary_label,
              heads: behindBase.segments.sme.heads,
              breakup: behindBase.segments.sme.breakup,
            },
          },
        }),
      });
      metaCount += 1;

      const bbSegments: ReadonlyArray<{
        readonly code: 'RETAIL' | 'SME';
        readonly data: RawBehindBaseSegment;
      }> = [
        { code: 'RETAIL', data: behindBase.segments.retail },
        { code: 'SME', data: behindBase.segments.sme },
      ];

      for (const seg of bbSegments) {
        seg.data.managers.forEach((m, idx) => {
          insertBbManager.run({
            as_of_date: snap.asOfDate,
            segment: seg.code,
            entry_type: 'MANAGER',
            manager_key: m.key,
            head: m.head,
            base_val: scaleNullable(m.base, f),
            current_val: scaleNullable(m.current, f),
            ytd_val: scaleNullable(m.ytd, f),
            sort_order: idx,
          });
          bbManagerCount += 1;
        });

        seg.data.managers_self.forEach((m, idx) => {
          insertBbManager.run({
            as_of_date: snap.asOfDate,
            segment: seg.code,
            entry_type: 'MANAGER_SELF',
            manager_key: m.key,
            head: m.head,
            base_val: scaleNullable(m.base, f),
            current_val: scaleNullable(m.current, f),
            ytd_val: scaleNullable(m.ytd, f),
            sort_order: idx,
          });
          bbManagerCount += 1;
        });

        seg.data.service_centers.forEach((sc, idx) => {
          const isSme = seg.code === 'SME';
          insertBbSc.run({
            as_of_date: snap.asOfDate,
            segment: seg.code,
            sc_key: sc.key,
            name: sc.name,
            head: sc.head,
            area: sc.area ?? '',
            area_head: isSme ? '' : (sc.area_head ?? ''),
            manager_key: isSme ? (sc.hub_key ?? '') : (sc.cluster_key ?? ''),
            manager_branch: isSme ? (sc.hub_name ?? '') : (sc.cluster_branch ?? ''),
            manager_name: isSme ? (sc.hub_manager ?? '') : (sc.cluster_manager ?? ''),
            stream: sc.stream ?? '',
            base_val: scaleNullable(sc.base, f),
            current_val: scaleNullable(sc.current, f),
            ytd_val: scaleNullable(sc.ytd, f),
            sort_order: idx,
          });
          bbScCount += 1;
        });
      }

      // 4. Inflow / Outflow
      insertMeta.run({
        report_type: 'flows',
        as_of_date: snap.asOfDate,
        is_latest: snap.isLatest,
        title: flows.title,
        unit: flows.unit,
        display_date: flows.as_of,
        meta_json: JSON.stringify({
          segments: {
            retail: { heads: flows.segments.retail.map((h) => h.head) },
            sme: { heads: flows.segments.sme.map((h) => h.head) },
          },
        }),
      });
      metaCount += 1;

      const flowSegments: ReadonlyArray<{
        readonly code: 'RETAIL' | 'SME';
        readonly heads: readonly RawFlowsHead[];
      }> = [
        { code: 'RETAIL', heads: flows.segments.retail },
        { code: 'SME', heads: flows.segments.sme },
      ];

      for (const seg of flowSegments) {
        for (const headObj of seg.heads) {
          for (const periodObj of headObj.periods) {
            const periodCode = periodObj.key.toUpperCase();
            for (const block of periodObj.blocks) {
              const flowCode = block.flow.toUpperCase();
              const isBranch = block.side.toLowerCase() === 'branch';

              block.rows.forEach((row, idx) => {
                const bm = row.branch ?? {};
                const scaledAmount = f === 1 ? row.amount : round2(row.amount * f);

                if (isBranch) {
                  const res = insertFlowBranch.run({
                    as_of_date: snap.asOfDate,
                    segment: seg.code,
                    head: headObj.head,
                    period: periodCode,
                    flow: flowCode,
                    rank_order: idx + 1,
                    branch_name: row.name,
                    amount: scaledAmount,
                    region: bm.region ?? '',
                    area: bm.area ?? '',
                    area_head: bm.area_head ?? '',
                    cluster_branch: bm.cluster_branch ?? '',
                    cluster_manager: bm.cluster_manager ?? '',
                    rbh: bm.rbh ?? '',
                    hub_name: bm.hub_name ?? '',
                    hub_manager: bm.hub_manager ?? '',
                    rbh_sme: bm.rbh_sme ?? '',
                    stream: bm.stream ?? '',
                  });
                  flowBranchCount += 1;

                  const branchRowId = Number(res.lastInsertRowid);
                  const customers = row.customers ?? [];
                  customers.forEach((cust, cIdx) => {
                    insertFlowCustomer.run({
                      flow_branch_id: branchRowId,
                      customer_rank: cIdx + 1,
                      customer_name: cust.name,
                      amount: f === 1 ? cust.amount : round2(cust.amount * f),
                    });
                    flowCustomerCount += 1;
                  });
                } else {
                  insertFlowClient.run({
                    as_of_date: snap.asOfDate,
                    segment: seg.code,
                    head: headObj.head,
                    period: periodCode,
                    flow: flowCode,
                    rank_order: idx + 1,
                    client_name: row.name,
                    amount: scaledAmount,
                    branch_name: bm.name ?? '',
                    region: bm.region ?? '',
                    area: bm.area ?? '',
                    area_head: bm.area_head ?? '',
                    cluster_branch: bm.cluster_branch ?? '',
                    cluster_manager: bm.cluster_manager ?? '',
                    rbh: bm.rbh ?? '',
                    hub_name: bm.hub_name ?? '',
                    hub_manager: bm.hub_manager ?? '',
                    rbh_sme: bm.rbh_sme ?? '',
                    stream: bm.stream ?? '',
                  });
                  flowClientCount += 1;
                }
              });
            }
          }
        }
      }
    }

    return {
      eopChildMetadata: metaCount,
      eopChildMovementClusters: mvClusterCount,
      eopChildMovementBranches: mvBranchCount,
      eopChildWowBranches: wowBranchCount,
      eopChildBehindBaseManagers: bbManagerCount,
      eopChildBehindBaseSc: bbScCount,
      eopChildFlowsBranches: flowBranchCount,
      eopChildFlowsBranchCustomers: flowCustomerCount,
      eopChildFlowsClients: flowClientCount,
    };
  }
}
