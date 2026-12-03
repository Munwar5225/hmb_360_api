import { Injectable } from '@nestjs/common';
import type { SqlParams } from '../../../../core/database/database.types';
import { SqliteDatabaseService } from '../../../../core/database/sqlite-database.service';
import type {
  FindServiceCentersParams,
  NtbRepositoryPort,
} from '../../application/ports/ntb.repository.port';
import type {
  NtbIdKey,
  NtbOfficerUnit,
  NtbPortfolio,
  NtbPortfolioBook,
  NtbRoleSummaryRow,
  NtbServiceCenterUnit,
  RawNtbMetrics,
} from '../../domain/entities/ntb.entities';

interface SnapshotRow {
  readonly as_of_date: string;
}

interface ScJoinedMetricRow {
  readonly code: string;
  readonly name: string;
  readonly segment: 'Retail' | 'SME';
  readonly stream: 'Conventional Banking' | 'Islamic Banking';
  readonly region: string;
  readonly area: string;
  readonly area_head: string;
  readonly rbh: string;
  readonly cluster_manager: string;
  readonly cluster_branch: string;
  readonly rbh_sme: string;
  readonly sme_region: string;
  readonly hub_code: string;
  readonly hub_name: string;
  readonly hub_manager: string;
  readonly sort_order: number;
  readonly role_key: string | null;
  readonly day: number | null;
  readonly mtd: number | null;
  readonly ytd: number | null;
  readonly fday: number | null;
  readonly fmtd: number | null;
  readonly fytd: number | null;
  readonly tmtd: number | null;
  readonly tytd: number | null;
  readonly vmtd: number | null;
  readonly vytd: number | null;
}

interface OfficerRow {
  readonly code: string;
  readonly name: string;
  readonly rsm: string;
  readonly region: string;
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
  readonly sort_order: number;
}

interface RoleSummaryDbRow {
  readonly role: string;
  readonly sort_order: number;
  readonly head_count: number | null;
  readonly zero_balance: number | null;
  readonly prod_mtd: number | null;
  readonly prod_ytd: number | null;
}

interface ExistsRow {
  readonly found: number;
}

interface SegmentRow {
  readonly segment: 'Retail' | 'SME';
}

interface MutableScAccumulator {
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
  readonly metricsByRole: Record<string, RawNtbMetrics>;
}

@Injectable()
export class SqliteNtbRepository implements NtbRepositoryPort {
  constructor(private readonly db: SqliteDatabaseService) {}

  resolveSnapshotDate(requestedDate?: string | null): string | null {
    const trimmed = requestedDate?.trim();
    if (!trimmed) {
      const latest = this.db.queryOne<SnapshotRow>(
        `SELECT as_of_date
         FROM ntb_snapshots
         ORDER BY is_latest DESC, as_of_date DESC
         LIMIT 1;`,
      );
      return latest?.as_of_date ?? null;
    }

    const exact = this.db.queryOne<SnapshotRow>(
      `SELECT as_of_date
       FROM ntb_snapshots
       WHERE as_of_date = :as_of_date
       LIMIT 1;`,
      { as_of_date: trimmed },
    );
    return exact?.as_of_date ?? null;
  }

  findServiceCentersWithMetrics(params: FindServiceCentersParams): NtbServiceCenterUnit[] {
    const predicates: string[] = ['sc.as_of_date = :as_of_date'];
    const bindings: SqlParams = { as_of_date: params.asOfDate };

    if (params.segment) {
      predicates.push('sc.segment = :segment');
      bindings['segment'] = params.segment;
    }
    if (params.stream) {
      predicates.push('sc.stream = :stream');
      bindings['stream'] = params.stream;
    }

    const scope = params.scope;
    if (scope?.rbh) {
      predicates.push('sc.rbh = :scope_rbh');
      bindings['scope_rbh'] = scope.rbh;
    }
    if (scope?.rbhSme) {
      predicates.push('sc.rbh_sme = :scope_rbh_sme');
      bindings['scope_rbh_sme'] = scope.rbhSme;
    }
    if (scope?.areaHead) {
      predicates.push('sc.area_head = :scope_area_head');
      bindings['scope_area_head'] = scope.areaHead;
    }
    if (scope?.clusterManager) {
      predicates.push('sc.cluster_manager = :scope_cm');
      bindings['scope_cm'] = scope.clusterManager;
    }
    if (scope?.hubManager) {
      predicates.push('sc.hub_manager = :scope_hm');
      bindings['scope_hm'] = scope.hubManager;
    }
    if (scope?.branchNameOrCode) {
      predicates.push('(sc.name = :scope_branch OR sc.code = :scope_branch)');
      bindings['scope_branch'] = scope.branchNameOrCode;
    }

    const rows = this.db.queryAll<ScJoinedMetricRow>(
      `SELECT
         sc.code,
         sc.name,
         sc.segment,
         sc.stream,
         sc.region,
         sc.area,
         sc.area_head,
         sc.rbh,
         sc.cluster_manager,
         sc.cluster_branch,
         sc.rbh_sme,
         sc.sme_region,
         sc.hub_code,
         sc.hub_name,
         sc.hub_manager,
         sc.sort_order,
         m.role_key,
         m.day,
         m.mtd,
         m.ytd,
         m.fday,
         m.fmtd,
         m.fytd,
         m.tmtd,
         m.tytd,
         m.vmtd,
         m.vytd
       FROM ntb_service_centers sc
       LEFT JOIN ntb_sc_role_metrics m
         ON m.as_of_date = sc.as_of_date
        AND m.sc_code = sc.code
       WHERE ${predicates.join(' AND ')}
       ORDER BY sc.sort_order ASC, sc.code ASC;`,
      bindings,
    );

    const byCode = new Map<string, MutableScAccumulator>();
    for (const row of rows) {
      let sc = byCode.get(row.code);
      if (!sc) {
        sc = {
          kind: 'service_center',
          code: row.code,
          name: row.name,
          segment: row.segment,
          stream: row.stream,
          region: row.region,
          area: row.area,
          areaHead: row.area_head,
          rbh: row.rbh,
          clusterManager: row.cluster_manager,
          clusterBranch: row.cluster_branch,
          rbhSme: row.rbh_sme,
          smeRegion: row.sme_region,
          hubCode: row.hub_code,
          hubName: row.hub_name,
          hubManager: row.hub_manager,
          sortOrder: row.sort_order,
          metricsByRole: {},
        };
        byCode.set(row.code, sc);
      }

      if (row.role_key !== null) {
        sc.metricsByRole[row.role_key] = {
          day: Number(row.day ?? 0),
          mtd: Number(row.mtd ?? 0),
          ytd: Number(row.ytd ?? 0),
          fday: Number(row.fday ?? 0),
          fmtd: Number(row.fmtd ?? 0),
          fytd: Number(row.fytd ?? 0),
          tmtd: Number(row.tmtd ?? 0),
          tytd: Number(row.tytd ?? 0),
          vmtd: Number(row.vmtd ?? 0),
          vytd: Number(row.vytd ?? 0),
        };
      }
    }

    return [...byCode.values()];
  }

  findOfficers(asOfDate: string): NtbOfficerUnit[] {
    const rows = this.db.queryAll<OfficerRow>(
      `SELECT
         code,
         name,
         rsm,
         region,
         day,
         mtd,
         ytd,
         fday,
         fmtd,
         fytd,
         tmtd,
         tytd,
         vmtd,
         vytd,
         sort_order
       FROM ntb_officers
       WHERE as_of_date = :as_of_date
       ORDER BY sort_order ASC, code ASC;`,
      { as_of_date: asOfDate },
    );

    return rows.map((row) => ({
      kind: 'officer',
      code: row.code,
      name: row.name,
      rsm: row.rsm,
      region: row.region,
      sortOrder: row.sort_order,
      metrics: {
        day: Number(row.day),
        mtd: Number(row.mtd),
        ytd: Number(row.ytd),
        fday: Number(row.fday),
        fmtd: Number(row.fmtd),
        fytd: Number(row.fytd),
        tmtd: Number(row.tmtd),
        tytd: Number(row.tytd),
        vmtd: Number(row.vmtd),
        vytd: Number(row.vytd),
      },
    }));
  }

  findRoleSummaries(asOfDate: string, portfolioBook: NtbPortfolioBook): NtbRoleSummaryRow[] {
    const rows = this.db.queryAll<RoleSummaryDbRow>(
      `SELECT
         role,
         sort_order,
         head_count,
         zero_balance,
         prod_mtd,
         prod_ytd
       FROM ntb_role_summaries
       WHERE as_of_date = :as_of_date
         AND portfolio = :portfolio
       ORDER BY sort_order ASC;`,
      {
        as_of_date: asOfDate,
        portfolio: portfolioBook,
      },
    );

    return rows.map((row) => ({
      role: row.role,
      sortOrder: row.sort_order,
      headCount: row.head_count === null ? null : Number(row.head_count),
      zeroBalance: row.zero_balance === null ? null : Number(row.zero_balance),
      prodMtd: row.prod_mtd === null ? null : Number(row.prod_mtd),
      prodYtd: row.prod_ytd === null ? null : Number(row.prod_ytd),
    }));
  }

  entityExistsInSnapshot(params: {
    readonly asOfDate: string;
    readonly portfolio: NtbPortfolio;
    readonly idKey: NtbIdKey;
    readonly idValue: string;
  }): boolean {
    const { asOfDate, portfolio, idKey, idValue } = params;

    if (portfolio === 'DIRECT_SALES') {
      if (idKey === 'rsm_id') {
        const hit = this.db.queryOne<ExistsRow>(
          `SELECT 1 AS found FROM ntb_officers WHERE as_of_date = :as_of_date AND rsm = :val LIMIT 1;`,
          { as_of_date: asOfDate, val: idValue },
        );
        return hit?.found === 1;
      }
      if (idKey === 'ro_id') {
        const hit = this.db.queryOne<ExistsRow>(
          `SELECT 1 AS found FROM ntb_officers WHERE as_of_date = :as_of_date AND name = :val LIMIT 1;`,
          { as_of_date: asOfDate, val: idValue },
        );
        return hit?.found === 1;
      }
      return false;
    }

    const segmentClause =
      portfolio === 'RETAIL'
        ? "AND segment = 'Retail'"
        : portfolio === 'SME'
          ? "AND segment = 'SME'"
          : '';

    let columnPredicate: string | null = null;
    switch (idKey) {
      case 'rbh_id':
        columnPredicate =
          portfolio === 'RETAIL'
            ? 'rbh = :val'
            : portfolio === 'SME'
              ? 'rbh_sme = :val'
              : '(rbh = :val OR rbh_sme = :val)';
        break;
      case 'area_id':
        columnPredicate = 'area_head = :val';
        break;
      case 'cluster_id':
        columnPredicate =
          portfolio === 'RETAIL'
            ? 'cluster_manager = :val'
            : portfolio === 'SME'
              ? 'hub_manager = :val'
              : '(cluster_manager = :val OR hub_manager = :val)';
        break;
      case 'branch_id':
        columnPredicate = 'name = :val';
        break;
      case 'rsm_id':
      case 'ro_id':
        columnPredicate = null;
        break;
    }

    if (!columnPredicate) {
      return false;
    }

    const hit = this.db.queryOne<ExistsRow>(
      `SELECT 1 AS found
       FROM ntb_service_centers
       WHERE as_of_date = :as_of_date
         ${segmentClause}
         AND ${columnPredicate}
       LIMIT 1;`,
      { as_of_date: asOfDate, val: idValue },
    );
    return hit?.found === 1;
  }

  findBranchSegment(asOfDate: string, branchNameOrCode: string): 'Retail' | 'SME' | null {
    const row = this.db.queryOne<SegmentRow>(
      `SELECT segment
       FROM ntb_service_centers
       WHERE as_of_date = :as_of_date
         AND (name = :val OR code = :val)
       LIMIT 1;`,
      { as_of_date: asOfDate, val: branchNameOrCode },
    );
    return row?.segment ?? null;
  }
}
