import { join } from 'node:path';
import type { SqliteDatabaseService } from '../sqlite-database.service';
import { readJsonFile, round2 } from './seed-math.utils';

interface RawNtbMetricSet {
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

interface RawNtbServiceCenter {
  readonly code: string;
  readonly name: string;
  readonly segment: 'Retail' | 'SME';
  readonly stream: 'Conventional Banking' | 'Islamic Banking';
  readonly region?: string;
  readonly area?: string;
  readonly area_head?: string;
  readonly rbh?: string;
  readonly cluster_manager?: string;
  readonly cluster_branch?: string;
  readonly rbh_sme?: string;
  readonly sme_region?: string;
  readonly hub_code?: string;
  readonly hub_name?: string;
  readonly hub_manager?: string;
  readonly metrics: Record<string, RawNtbMetricSet>;
}

interface RawNtbOfficer {
  readonly code: string;
  readonly name: string;
  readonly rsm: string;
  readonly region?: string;
  readonly metrics: RawNtbMetricSet;
}

interface RawNtbRoleSummary {
  readonly role: string;
  readonly hc?: number | null;
  readonly zero_balance?: number | null;
  readonly prod_mtd?: number | null;
  readonly prod_ytd?: number | null;
}

export interface RawNtbReport {
  readonly as_of_date: string;
  readonly service_centers: readonly RawNtbServiceCenter[];
  readonly officers: readonly RawNtbOfficer[];
  readonly role_summaries: Record<'All' | 'Retail' | 'SME', readonly RawNtbRoleSummary[]>;
}

export interface NtbSeedCounts {
  readonly ntbSnapshots: number;
  readonly ntbServiceCenters: number;
  readonly ntbScRoleMetrics: number;
  readonly ntbOfficers: number;
  readonly ntbRoleSummaries: number;
}

const HISTORICAL_NTB_DATE = '2026-09-30';

function scaleMetricSet(m: RawNtbMetricSet, dayFactor: number, mtdFactor: number, ytdFactor: number): RawNtbMetricSet {
  return {
    day: Math.max(0, Math.round(m.day * dayFactor)),
    mtd: Math.max(0, Math.round(m.mtd * mtdFactor)),
    ytd: Math.max(0, Math.round(m.ytd * ytdFactor)),
    fday: Math.max(0, Math.round(m.fday * dayFactor)),
    fmtd: Math.max(0, Math.round(m.fmtd * mtdFactor)),
    fytd: Math.max(0, Math.round(m.fytd * ytdFactor)),
    tmtd: m.tmtd,
    tytd: m.tytd,
    vmtd: Math.round(m.vmtd * 0.95),
    vytd: Math.round(m.vytd * 0.96),
  };
}

export class NtbSeeder {
  static sourceFiles(mockAssetsDir: string): string[] {
    return [join(mockAssetsDir, 'ntb_report.json')];
  }

  seed(db: SqliteDatabaseService, mockAssetsDir: string): NtbSeedCounts {
    const raw = readJsonFile<RawNtbReport>(join(mockAssetsDir, 'ntb_report.json'));
    const seededAt = new Date().toISOString();

    const insertSnapshot = db.prepare(`
      INSERT INTO ntb_snapshots (as_of_date, is_latest, seeded_at)
      VALUES (:as_of_date, :is_latest, :seeded_at);
    `);

    const insertSc = db.prepare(`
      INSERT INTO ntb_service_centers (
        as_of_date, code, name, segment, stream, region, area, area_head,
        rbh, cluster_manager, cluster_branch, rbh_sme, sme_region,
        hub_code, hub_name, hub_manager, sort_order
      ) VALUES (
        :as_of_date, :code, :name, :segment, :stream, :region, :area, :area_head,
        :rbh, :cluster_manager, :cluster_branch, :rbh_sme, :sme_region,
        :hub_code, :hub_name, :hub_manager, :sort_order
      );
    `);

    const insertScMetric = db.prepare(`
      INSERT INTO ntb_sc_role_metrics (
        as_of_date, sc_code, role_key, day, mtd, ytd, fday, fmtd, fytd, tmtd, tytd, vmtd, vytd
      ) VALUES (
        :as_of_date, :sc_code, :role_key, :day, :mtd, :ytd, :fday, :fmtd, :fytd, :tmtd, :tytd, :vmtd, :vytd
      );
    `);

    const insertOfficer = db.prepare(`
      INSERT INTO ntb_officers (
        as_of_date, code, name, rsm, region, day, mtd, ytd, fday, fmtd, fytd, tmtd, tytd, vmtd, vytd, sort_order
      ) VALUES (
        :as_of_date, :code, :name, :rsm, :region, :day, :mtd, :ytd, :fday, :fmtd, :fytd, :tmtd, :tytd, :vmtd, :vytd, :sort_order
      );
    `);

    const insertRoleSummary = db.prepare(`
      INSERT INTO ntb_role_summaries (
        as_of_date, portfolio, role, sort_order, head_count, zero_balance, prod_mtd, prod_ytd
      ) VALUES (
        :as_of_date, :portfolio, :role, :sort_order, :head_count, :zero_balance, :prod_mtd, :prod_ytd
      );
    `);

    const snapshots: ReadonlyArray<{
      readonly asOfDate: string;
      readonly isLatest: 0 | 1;
      readonly scale: { readonly day: number; readonly mtd: number; readonly ytd: number } | null;
    }> = [
      { asOfDate: raw.as_of_date, isLatest: 1, scale: null },
      { asOfDate: HISTORICAL_NTB_DATE, isLatest: 0, scale: { day: 0.9, mtd: 0.92, ytd: 0.94 } },
    ];

    let scCount = 0;
    let metricCount = 0;
    let officerCount = 0;
    let roleSummaryCount = 0;

    for (const snap of snapshots) {
      insertSnapshot.run({
        as_of_date: snap.asOfDate,
        is_latest: snap.isLatest,
        seeded_at: seededAt,
      });

      raw.service_centers.forEach((sc, index) => {
        insertSc.run({
          as_of_date: snap.asOfDate,
          code: sc.code,
          name: sc.name,
          segment: sc.segment,
          stream: sc.stream,
          region: sc.region ?? '',
          area: sc.area ?? '',
          area_head: sc.area_head ?? '',
          rbh: sc.rbh ?? '',
          cluster_manager: sc.cluster_manager ?? '',
          cluster_branch: sc.cluster_branch ?? '',
          rbh_sme: sc.rbh_sme ?? '',
          sme_region: sc.sme_region ?? '',
          hub_code: sc.hub_code ?? '',
          hub_name: sc.hub_name ?? '',
          hub_manager: sc.hub_manager ?? '',
          sort_order: index,
        });
        scCount += 1;

        for (const [roleKey, rawMetrics] of Object.entries(sc.metrics)) {
          const m = snap.scale
            ? scaleMetricSet(rawMetrics, snap.scale.day, snap.scale.mtd, snap.scale.ytd)
            : rawMetrics;
          insertScMetric.run({
            as_of_date: snap.asOfDate,
            sc_code: sc.code,
            role_key: roleKey,
            day: m.day,
            mtd: m.mtd,
            ytd: m.ytd,
            fday: m.fday,
            fmtd: m.fmtd,
            fytd: m.fytd,
            tmtd: m.tmtd,
            tytd: m.tytd,
            vmtd: m.vmtd,
            vytd: m.vytd,
          });
          metricCount += 1;
        }
      });

      raw.officers.forEach((officer, index) => {
        const m = snap.scale
          ? scaleMetricSet(officer.metrics, snap.scale.day, snap.scale.mtd, snap.scale.ytd)
          : officer.metrics;
        insertOfficer.run({
          as_of_date: snap.asOfDate,
          code: officer.code,
          name: officer.name,
          rsm: officer.rsm,
          region: officer.region ?? '',
          day: m.day,
          mtd: m.mtd,
          ytd: m.ytd,
          fday: m.fday,
          fmtd: m.fmtd,
          fytd: m.fytd,
          tmtd: m.tmtd,
          tytd: m.tytd,
          vmtd: m.vmtd,
          vytd: m.vytd,
          sort_order: index,
        });
        officerCount += 1;
      });

      const portfolios: ReadonlyArray<'All' | 'Retail' | 'SME'> = ['All', 'Retail', 'SME'];
      for (const portfolio of portfolios) {
        const rows = raw.role_summaries[portfolio] ?? [];
        rows.forEach((row, index) => {
          const prodMtd =
            row.prod_mtd == null
              ? null
              : snap.scale
                ? round2(row.prod_mtd * 0.95)
                : row.prod_mtd;
          const prodYtd =
            row.prod_ytd == null
              ? null
              : snap.scale
                ? round2(row.prod_ytd * 0.96)
                : row.prod_ytd;
          const zeroBalance =
            row.zero_balance == null
              ? null
              : snap.scale
                ? Math.round(row.zero_balance * 0.94)
                : row.zero_balance;

          insertRoleSummary.run({
            as_of_date: snap.asOfDate,
            portfolio,
            role: row.role,
            sort_order: index,
            head_count: row.hc ?? null,
            zero_balance: zeroBalance,
            prod_mtd: prodMtd,
            prod_ytd: prodYtd,
          });
          roleSummaryCount += 1;
        });
      }
    }

    return {
      ntbSnapshots: snapshots.length,
      ntbServiceCenters: scCount,
      ntbScRoleMetrics: metricCount,
      ntbOfficers: officerCount,
      ntbRoleSummaries: roleSummaryCount,
    };
  }
}
