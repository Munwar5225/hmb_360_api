import { Injectable } from '@nestjs/common';
import { type SqlParams } from '../../../../core/database/database.types';
import { SqliteDatabaseService } from '../../../../core/database/sqlite-database.service';
import {
  type EopAccountType,
  streamToDisplayLabel,
} from '../../../../shared/domain/hierarchy-policy';
import { type UserRoleScope } from '../../../../shared/domain/role-scope.vo';
import { round2 } from '../../../../shared/domain/numeric.utils';
import {
  type EopAreaEntity,
  type EopClusterEntity,
  type EopEntityLookupInput,
  type EopEntityLookupResult,
  type EopNodeAggregate,
  type EopRbhEntity,
  type EopRepositoryPort,
  type EopRoleAnchorResolution,
  type EopScopeQuery,
} from '../../application/ports/eop.repository.port';
import {
  type BalanceBaseInputs,
  type BaseAccountType,
  type ColumnLabelsMap,
  DEFAULT_COLUMN_LABELS,
  type EopBranchPerformanceRow,
  type EopBranchRecord,
  type EopChildRowAggregate,
  type EopFilterDropdownLevel,
  type EopFilterOption,
  type EopPortfolioExtrasAggregate,
  type EopSnapshotRecord,
  type EopSummaryRawData,
  type StoredPortfolio,
  type StoredStream,
  ZERO_BALANCE_BASE,
} from '../../domain/entities/eop.entities';

interface SnapshotSqlRow {
  readonly as_of_date: string;
  readonly is_latest: number;
  readonly column_labels_json: string;
  readonly ntb_as_of_label: string;
  readonly casa_summary_date: string;
}

interface BranchSqlRow {
  readonly branch_id: string;
  readonly code: string;
  readonly name: string;
  readonly portfolio: StoredPortfolio;
  readonly stream: StoredStream;
  readonly region: string;
  readonly rbh_id: string;
  readonly rbh_name: string;
  readonly area_id: string;
  readonly area_name: string;
  readonly area_head_name: string;
  readonly cluster_id: string;
  readonly cluster_name: string;
  readonly sort_order: number;
}

interface AggregateBalanceSqlRow {
  readonly branch_count: number;
  readonly dec25: number;
  readonly mar26: number;
  readonly jun26: number;
  readonly mstart: number;
  readonly lwd: number;
  readonly cur: number;
  readonly target: number;
  readonly sp_dec: number;
  readonly sp_aug: number;
  readonly ftm_sep: number;
  readonly ftm_oct: number;
  readonly ytd_sep: number;
  readonly ytd_oct: number;
}

interface SummaryBookSqlRow extends AggregateBalanceSqlRow {
  readonly account_type: BaseAccountType;
}

interface GroupChildSqlRow extends AggregateBalanceSqlRow {
  readonly entity_id: string;
  readonly entity_name: string;
  readonly portfolio: StoredPortfolio;
  readonly region: string;
  readonly area_name: string;
}

interface BranchChildSqlRow extends AggregateBalanceSqlRow, BranchSqlRow {}

interface BranchPerfSqlRow extends BranchSqlRow {
  readonly dec25: number;
  readonly cur: number;
}

interface ExtrasSqlRow {
  readonly matched_branch_count: number;
  readonly ntb_day: number;
  readonly ntb_mtd: number;
  readonly ntb_ytd: number;
  readonly ntb_target_ytd: number;
  readonly ca_etb: number;
  readonly ca_ntb: number;
  readonly ca_ytd_etb: number;
  readonly ca_ytd_ntb: number;
  readonly sa_etb: number;
  readonly sa_ntb: number;
  readonly sa_ytd_etb: number;
  readonly sa_ytd_ntb: number;
}

interface FilterOptionSqlRow {
  readonly id: string;
  readonly name: string;
}

const ACCOUNT_TYPE_SQL_IN: Readonly<Record<EopAccountType, string>> = {
  CA: "('CA')",
  SA: "('SA')",
  HCS: "('HCS')",
  TD: "('TD')",
  CASA: "('CA', 'SA')",
  TOTAL: "('CA', 'SA', 'HCS', 'TD')",
};

const BALANCE_SUM_COLUMNS = `
  COALESCE(SUM(bal.dec25), 0)   AS dec25,
  COALESCE(SUM(bal.mar26), 0)   AS mar26,
  COALESCE(SUM(bal.jun26), 0)   AS jun26,
  COALESCE(SUM(bal.mstart), 0)  AS mstart,
  COALESCE(SUM(bal.lwd), 0)     AS lwd,
  COALESCE(SUM(bal.cur), 0)     AS cur,
  COALESCE(SUM(bal.target), 0)  AS target,
  COALESCE(SUM(bal.sp_dec), 0)  AS sp_dec,
  COALESCE(SUM(bal.sp_aug), 0)  AS sp_aug,
  COALESCE(SUM(bal.ftm_sep), 0) AS ftm_sep,
  COALESCE(SUM(bal.ftm_oct), 0) AS ftm_oct,
  COALESCE(SUM(bal.ytd_sep), 0) AS ytd_sep,
  COALESCE(SUM(bal.ytd_oct), 0) AS ytd_oct
`;

function mapBranchRow(row: BranchSqlRow): EopBranchRecord {
  return {
    branchId: row.branch_id,
    code: row.code,
    name: row.name,
    portfolio: row.portfolio,
    stream: row.stream,
    region: row.region,
    rbhId: row.rbh_id,
    rbhName: row.rbh_name,
    areaId: row.area_id,
    areaName: row.area_name,
    areaHeadName: row.area_head_name,
    clusterId: row.cluster_id,
    clusterName: row.cluster_name,
    sortOrder: Number(row.sort_order),
  };
}

function mapBaseInputs(row: AggregateBalanceSqlRow | undefined): BalanceBaseInputs {
  if (!row) {
    return ZERO_BALANCE_BASE;
  }
  return {
    dec25: Number(row.dec25 ?? 0),
    mar26: Number(row.mar26 ?? 0),
    jun26: Number(row.jun26 ?? 0),
    mstart: Number(row.mstart ?? 0),
    lwd: Number(row.lwd ?? 0),
    cur: Number(row.cur ?? 0),
    target: Number(row.target ?? 0),
    spDec: Number(row.sp_dec ?? 0),
    spAug: Number(row.sp_aug ?? 0),
    ftmSep: Number(row.ftm_sep ?? 0),
    ftmOct: Number(row.ftm_oct ?? 0),
    ytdSep: Number(row.ytd_sep ?? 0),
    ytdOct: Number(row.ytd_oct ?? 0),
  };
}

function parseColumnLabels(rawJson: string): ColumnLabelsMap {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const merged: Record<string, string> = { ...DEFAULT_COLUMN_LABELS };
    for (const [key, value] of Object.entries(parsed)) {
      if (key in DEFAULT_COLUMN_LABELS && typeof value === 'string' && value.trim().length > 0) {
        merged[key] = value.trim();
      }
    }
    return merged as unknown as ColumnLabelsMap;
  } catch {
    return DEFAULT_COLUMN_LABELS;
  }
}

function buildScopeWhere(
  query: Omit<EopScopeQuery, 'asOfDate' | 'stream'> & { readonly stream?: EopScopeQuery['stream'] },
  params: SqlParams,
): string {
  const clauses: string[] = [];

  if (query.portfolio === 'ALL') {
    clauses.push("b.portfolio IN ('RETAIL', 'SME')");
  } else {
    clauses.push('b.portfolio = :portfolio');
    params['portfolio'] = query.portfolio;
  }

  if (
    query.stream &&
    query.stream !== 'BOTH' &&
    query.portfolio !== 'DIRECT_SALES'
  ) {
    clauses.push('b.stream = :stream');
    params['stream'] = query.stream;
  }

  if (query.rbhId) {
    clauses.push('b.rbh_id = :rbh_id');
    params['rbh_id'] = query.rbhId;
  }

  if (query.areaId) {
    clauses.push('b.area_id = :area_id');
    params['area_id'] = query.areaId;
  }

  if (query.clusterId) {
    clauses.push('b.cluster_id = :cluster_id');
    params['cluster_id'] = query.clusterId;
  }

  if (query.branchId) {
    clauses.push('b.branch_id = :branch_id');
    params['branch_id'] = query.branchId;
  }

  return clauses.length > 0 ? clauses.join(' AND ') : '1 = 1';
}

@Injectable()
export class SqliteEopRepository implements EopRepositoryPort {
  constructor(private readonly db: SqliteDatabaseService) {}

  resolveSnapshot(requestedAsOfDate?: string): Promise<EopSnapshotRecord | null> {
    const row = requestedAsOfDate
      ? this.db.queryOne<SnapshotSqlRow>(
          `SELECT as_of_date, is_latest, column_labels_json, ntb_as_of_label, casa_summary_date
           FROM eop_snapshots
           WHERE as_of_date <= :as_of_date
           ORDER BY as_of_date DESC
           LIMIT 1;`,
          { as_of_date: requestedAsOfDate },
        )
      : this.db.queryOne<SnapshotSqlRow>(
          `SELECT as_of_date, is_latest, column_labels_json, ntb_as_of_label, casa_summary_date
           FROM eop_snapshots
           ORDER BY is_latest DESC, as_of_date DESC
           LIMIT 1;`,
        );

    if (!row) {
      return Promise.resolve(null);
    }

    return Promise.resolve({
      asOfDate: row.as_of_date,
      isLatest: Number(row.is_latest) === 1,
      columnLabels: parseColumnLabels(row.column_labels_json),
      ntbAsOfLabel: row.ntb_as_of_label,
      casaSummaryDate: row.casa_summary_date,
    });
  }

  resolveRoleAnchor(scope: UserRoleScope): Promise<EopRoleAnchorResolution> {
    if (scope.isWholeBook) {
      return Promise.resolve({ found: true });
    }

    const anchor = scope.anchorId.trim();
    const person = scope.personName.trim();
    const baseParams: SqlParams = { anchor, person };

    let row: BranchSqlRow | undefined;

    switch (scope.role) {
      case 'RBH_RETAIL':
        row = this.db.queryOne<BranchSqlRow>(
          `SELECT * FROM eop_branches
           WHERE portfolio = 'RETAIL'
             AND (LOWER(rbh_id) = LOWER(:anchor) OR LOWER(rbh_name) = LOWER(:anchor)
                  OR LOWER(rbh_id) = LOWER(:person) OR LOWER(rbh_name) = LOWER(:person))
           ORDER BY sort_order ASC LIMIT 1;`,
          baseParams,
        );
        break;
      case 'RBH_SME':
        row = this.db.queryOne<BranchSqlRow>(
          `SELECT * FROM eop_branches
           WHERE portfolio = 'SME'
             AND (LOWER(rbh_id) = LOWER(:anchor) OR LOWER(rbh_name) = LOWER(:anchor)
                  OR LOWER(rbh_id) = LOWER(:person) OR LOWER(rbh_name) = LOWER(:person))
           ORDER BY sort_order ASC LIMIT 1;`,
          baseParams,
        );
        break;
      case 'AREA_HEAD':
        row = this.db.queryOne<BranchSqlRow>(
          `SELECT * FROM eop_branches
           WHERE portfolio = 'RETAIL'
             AND (LOWER(area_id) = LOWER(:anchor) OR LOWER(area_head_name) = LOWER(:anchor)
                  OR LOWER(area_name) = LOWER(:anchor) OR LOWER(area_id) = LOWER(:person)
                  OR LOWER(area_head_name) = LOWER(:person) OR LOWER(area_name) = LOWER(:person))
           ORDER BY sort_order ASC LIMIT 1;`,
          baseParams,
        );
        break;
      case 'CLUSTER_MANAGER':
        row = this.db.queryOne<BranchSqlRow>(
          `SELECT * FROM eop_branches
           WHERE portfolio = 'RETAIL'
             AND (LOWER(cluster_id) = LOWER(:anchor) OR LOWER(cluster_name) = LOWER(:anchor)
                  OR LOWER(cluster_id) = LOWER(:person) OR LOWER(cluster_name) = LOWER(:person))
           ORDER BY sort_order ASC LIMIT 1;`,
          baseParams,
        );
        break;
      case 'HUB_MANAGER':
        row = this.db.queryOne<BranchSqlRow>(
          `SELECT * FROM eop_branches
           WHERE portfolio = 'SME'
             AND (LOWER(cluster_id) = LOWER(:anchor) OR LOWER(cluster_name) = LOWER(:anchor)
                  OR LOWER(cluster_id) = LOWER(:person) OR LOWER(cluster_name) = LOWER(:person))
           ORDER BY sort_order ASC LIMIT 1;`,
          baseParams,
        );
        break;
      case 'BRANCH':
        row = this.db.queryOne<BranchSqlRow>(
          `SELECT * FROM eop_branches
           WHERE portfolio IN ('RETAIL', 'SME')
             AND (LOWER(branch_id) = LOWER(:anchor) OR LOWER(code) = LOWER(:anchor)
                  OR LOWER(name) = LOWER(:anchor) OR LOWER(branch_id) = LOWER(:person)
                  OR LOWER(code) = LOWER(:person) OR LOWER(name) = LOWER(:person))
           ORDER BY sort_order ASC LIMIT 1;`,
          baseParams,
        );
        break;
      default:
        return Promise.resolve({ found: true });
    }

    if (!row) {
      return Promise.resolve({ found: false });
    }

    return Promise.resolve({
      found: true,
      portfolio: row.portfolio,
      rbhId: row.rbh_id || undefined,
      rbhName: row.rbh_name || undefined,
      areaId: row.area_id || undefined,
      areaName: row.area_name || undefined,
      areaHeadName: row.area_head_name || undefined,
      clusterId: row.cluster_id || undefined,
      clusterName: row.cluster_name || undefined,
      branchId: row.branch_id,
      branchCode: row.code,
      branchName: row.name,
      region: row.region,
    });
  }

  getSummaryAggregates(query: EopScopeQuery): Promise<EopSummaryRawData> {
    const params: SqlParams = { as_of_date: query.asOfDate };
    const where = buildScopeWhere(query, params);

    const countRow = this.db.queryOne<{ branch_count: number }>(
      `SELECT COUNT(DISTINCT b.branch_id) AS branch_count
       FROM eop_branches b
       INNER JOIN eop_branch_balances bal
         ON bal.branch_id = b.branch_id AND bal.as_of_date = :as_of_date
       WHERE ${where};`,
      params,
    );

    const branchCount = Number(countRow?.branch_count ?? 0);
    const books: Record<BaseAccountType, BalanceBaseInputs> = {
      CA: ZERO_BALANCE_BASE,
      SA: ZERO_BALANCE_BASE,
      HCS: ZERO_BALANCE_BASE,
      TD: ZERO_BALANCE_BASE,
    };

    if (branchCount === 0) {
      return Promise.resolve({ branchCount: 0, books });
    }

    const rows = this.db.queryAll<SummaryBookSqlRow>(
      `SELECT
         bal.account_type,
         COUNT(DISTINCT b.branch_id) AS branch_count,
         ${BALANCE_SUM_COLUMNS}
       FROM eop_branches b
       INNER JOIN eop_branch_balances bal
         ON bal.branch_id = b.branch_id AND bal.as_of_date = :as_of_date
       WHERE ${where}
       GROUP BY bal.account_type;`,
      params,
    );

    for (const row of rows) {
      books[row.account_type] = mapBaseInputs(row);
    }

    return Promise.resolve({ branchCount, books });
  }

  findHierarchyEntities(ids: EopEntityLookupInput): Promise<EopEntityLookupResult> {
    let rbh: EopRbhEntity | null | undefined;
    let area: EopAreaEntity | null | undefined;
    let cluster: EopClusterEntity | null | undefined;
    let branch: EopBranchRecord | null | undefined;

    if (ids.rbhId !== undefined) {
      const row = this.db.queryOne<BranchSqlRow>(
        `SELECT * FROM eop_branches WHERE rbh_id = :id ORDER BY sort_order ASC LIMIT 1;`,
        { id: ids.rbhId },
      );
      rbh = row
        ? {
            id: row.rbh_id,
            name: row.rbh_name,
            portfolio: row.portfolio,
            region: row.region,
          }
        : null;
    }

    if (ids.areaId !== undefined) {
      const row = this.db.queryOne<BranchSqlRow>(
        `SELECT * FROM eop_branches WHERE area_id = :id ORDER BY sort_order ASC LIMIT 1;`,
        { id: ids.areaId },
      );
      area = row
        ? {
            id: row.area_id,
            name: row.area_head_name,
            areaName: row.area_name,
            rbhId: row.rbh_id,
            rbhName: row.rbh_name,
            portfolio: row.portfolio,
            region: row.region,
          }
        : null;
    }

    if (ids.clusterId !== undefined) {
      const row = this.db.queryOne<BranchSqlRow>(
        `SELECT * FROM eop_branches WHERE cluster_id = :id ORDER BY sort_order ASC LIMIT 1;`,
        { id: ids.clusterId },
      );
      cluster = row
        ? {
            id: row.cluster_id,
            name: row.cluster_name,
            rbhId: row.rbh_id,
            rbhName: row.rbh_name,
            areaId: row.area_id,
            areaName: row.area_name,
            areaHeadName: row.area_head_name,
            portfolio: row.portfolio,
            region: row.region,
          }
        : null;
    }

    if (ids.branchId !== undefined) {
      const row = this.db.queryOne<BranchSqlRow>(
        `SELECT * FROM eop_branches WHERE branch_id = :id LIMIT 1;`,
        { id: ids.branchId },
      );
      branch = row ? mapBranchRow(row) : null;
    }

    return Promise.resolve({ rbh, area, cluster, branch });
  }

  getNodeAggregate(query: EopScopeQuery, accountsType: EopAccountType): Promise<EopNodeAggregate> {
    const params: SqlParams = { as_of_date: query.asOfDate };
    const where = buildScopeWhere(query, params);
    const acctIn = ACCOUNT_TYPE_SQL_IN[accountsType];

    const row = this.db.queryOne<AggregateBalanceSqlRow>(
      `SELECT
         COUNT(DISTINCT b.branch_id) AS branch_count,
         ${BALANCE_SUM_COLUMNS}
       FROM eop_branches b
       INNER JOIN eop_branch_balances bal
         ON bal.branch_id = b.branch_id
        AND bal.as_of_date = :as_of_date
        AND bal.account_type IN ${acctIn}
       WHERE ${where};`,
      params,
    );

    return Promise.resolve({
      branchCount: Number(row?.branch_count ?? 0),
      balances: mapBaseInputs(row),
    });
  }

  getDirectChildren(
    query: EopScopeQuery,
    accountsType: EopAccountType,
    childLevel: EopFilterDropdownLevel,
  ): Promise<readonly EopChildRowAggregate[]> {
    const params: SqlParams = { as_of_date: query.asOfDate };
    const where = buildScopeWhere(query, params);
    const acctIn = ACCOUNT_TYPE_SQL_IN[accountsType];

    if (childLevel === 'SERVICE_CENTER') {
      const rows = this.db.queryAll<BranchChildSqlRow>(
        `SELECT
           b.branch_id, b.code, b.name, b.portfolio, b.stream, b.region,
           b.rbh_id, b.rbh_name, b.area_id, b.area_name, b.area_head_name,
           b.cluster_id, b.cluster_name, b.sort_order,
           1 AS branch_count,
           ${BALANCE_SUM_COLUMNS}
         FROM eop_branches b
         INNER JOIN eop_branch_balances bal
           ON bal.branch_id = b.branch_id
          AND bal.as_of_date = :as_of_date
          AND bal.account_type IN ${acctIn}
         WHERE ${where}
         GROUP BY b.branch_id
         ORDER BY cur DESC, b.name ASC;`,
        params,
      );

      return Promise.resolve(
        rows.map((row) => {
          const leaf = mapBranchRow(row);
          const streamLabel = streamToDisplayLabel(leaf.stream);
          const detail =
            leaf.portfolio === 'DIRECT_SALES'
              ? leaf.region || 'Direct Sales'
              : leaf.areaName || streamLabel;
          return {
            id: leaf.branchId,
            name: leaf.name,
            subtitle: detail ? `${leaf.code} · ${detail}` : leaf.code,
            portfolio: leaf.portfolio,
            branchCount: 1,
            balances: mapBaseInputs(row),
            leafBranch: leaf,
          };
        }),
      );
    }

    let idCol: string;
    let nameCol: string;
    let nonEmptyClause: string;

    switch (childLevel) {
      case 'RBH':
        idCol = 'b.rbh_id';
        nameCol = 'b.rbh_name';
        nonEmptyClause = "b.rbh_id <> ''";
        break;
      case 'AREA_HEAD':
        idCol = 'b.area_id';
        nameCol = 'b.area_head_name';
        nonEmptyClause = "b.area_id <> ''";
        break;
      case 'CLUSTER_MANAGER':
      case 'HUB_MANAGER':
        idCol = 'b.cluster_id';
        nameCol = 'b.cluster_name';
        nonEmptyClause = "b.cluster_id <> ''";
        break;
    }

    const rows = this.db.queryAll<GroupChildSqlRow>(
      `SELECT
         ${idCol} AS entity_id,
         ${nameCol} AS entity_name,
         MIN(b.portfolio) AS portfolio,
         MIN(b.region) AS region,
         MIN(b.area_name) AS area_name,
         COUNT(DISTINCT b.branch_id) AS branch_count,
         ${BALANCE_SUM_COLUMNS}
       FROM eop_branches b
       INNER JOIN eop_branch_balances bal
         ON bal.branch_id = b.branch_id
        AND bal.as_of_date = :as_of_date
        AND bal.account_type IN ${acctIn}
       WHERE ${where} AND ${nonEmptyClause}
       GROUP BY ${idCol}, ${nameCol}
       ORDER BY cur DESC, entity_name ASC;`,
      params,
    );

    return Promise.resolve(
      rows.map((row) => ({
        id: row.entity_id,
        name: row.entity_name,
        subtitle: this.formatGroupSubtitle(childLevel, row.portfolio, row.area_name, row.region),
        portfolio: row.portfolio,
        branchCount: Number(row.branch_count),
        balances: mapBaseInputs(row),
      })),
    );
  }

  getFilterOptions(
    parentQuery: Omit<EopScopeQuery, 'asOfDate' | 'stream'>,
    level: EopFilterDropdownLevel,
  ): Promise<readonly EopFilterOption[]> {
    const params: SqlParams = {};
    const where = buildScopeWhere(parentQuery, params);

    let idCol: string;
    let nameCol: string;
    let nonEmptyClause: string;

    switch (level) {
      case 'RBH':
        idCol = 'b.rbh_id';
        nameCol = 'b.rbh_name';
        nonEmptyClause = "b.rbh_id <> ''";
        break;
      case 'AREA_HEAD':
        idCol = 'b.area_id';
        nameCol = 'b.area_head_name';
        nonEmptyClause = "b.area_id <> ''";
        break;
      case 'CLUSTER_MANAGER':
      case 'HUB_MANAGER':
        idCol = 'b.cluster_id';
        nameCol = 'b.cluster_name';
        nonEmptyClause = "b.cluster_id <> ''";
        break;
      case 'SERVICE_CENTER':
        idCol = 'b.branch_id';
        nameCol = 'b.name';
        nonEmptyClause = "b.branch_id <> ''";
        break;
    }

    const rows = this.db.queryAll<FilterOptionSqlRow>(
      `SELECT ${idCol} AS id, ${nameCol} AS name
       FROM eop_branches b
       WHERE ${where} AND ${nonEmptyClause}
       GROUP BY ${idCol}, ${nameCol}
       ORDER BY MIN(b.sort_order) ASC, name ASC;`,
      params,
    );

    return Promise.resolve(rows.map((row) => ({ id: row.id, name: row.name })));
  }

  getScopedBranchPerformance(
    query: EopScopeQuery,
    accountsType: EopAccountType,
  ): Promise<readonly EopBranchPerformanceRow[]> {
    const params: SqlParams = { as_of_date: query.asOfDate };
    const where = buildScopeWhere(query, params);
    const acctIn = ACCOUNT_TYPE_SQL_IN[accountsType];

    const rows = this.db.queryAll<BranchPerfSqlRow>(
      `SELECT
         b.branch_id, b.code, b.name, b.portfolio, b.stream, b.region,
         b.rbh_id, b.rbh_name, b.area_id, b.area_name, b.area_head_name,
         b.cluster_id, b.cluster_name, b.sort_order,
         COALESCE(SUM(bal.dec25), 0) AS dec25,
         COALESCE(SUM(bal.cur), 0)   AS cur
       FROM eop_branches b
       INNER JOIN eop_branch_balances bal
         ON bal.branch_id = b.branch_id
        AND bal.as_of_date = :as_of_date
        AND bal.account_type IN ${acctIn}
       WHERE ${where}
       GROUP BY b.branch_id;`,
      params,
    );

    return Promise.resolve(
      rows.map((row) => {
        const dec25 = round2(Number(row.dec25 ?? 0));
        const cur = round2(Number(row.cur ?? 0));
        return {
          branch: mapBranchRow(row),
          dec25,
          cur,
          ytd: round2(cur - dec25),
        };
      }),
    );
  }

  getPortfolioExtras(query: EopScopeQuery): Promise<EopPortfolioExtrasAggregate> {
    const params: SqlParams = { as_of_date: query.asOfDate };
    const where = buildScopeWhere(query, params);

    const row = this.db.queryOne<ExtrasSqlRow>(
      `SELECT
         COUNT(DISTINCT b.branch_id) AS matched_branch_count,
         COALESCE(SUM(x.ntb_day), 0)        AS ntb_day,
         COALESCE(SUM(x.ntb_mtd), 0)        AS ntb_mtd,
         COALESCE(SUM(x.ntb_ytd), 0)        AS ntb_ytd,
         COALESCE(SUM(x.ntb_target_ytd), 0) AS ntb_target_ytd,
         COALESCE(SUM(x.ca_etb), 0)         AS ca_etb,
         COALESCE(SUM(x.ca_ntb), 0)         AS ca_ntb,
         COALESCE(SUM(x.ca_ytd_etb), 0)     AS ca_ytd_etb,
         COALESCE(SUM(x.ca_ytd_ntb), 0)     AS ca_ytd_ntb,
         COALESCE(SUM(x.sa_etb), 0)         AS sa_etb,
         COALESCE(SUM(x.sa_ntb), 0)         AS sa_ntb,
         COALESCE(SUM(x.sa_ytd_etb), 0)     AS sa_ytd_etb,
         COALESCE(SUM(x.sa_ytd_ntb), 0)     AS sa_ytd_ntb
       FROM eop_branches b
       INNER JOIN eop_branch_portfolio_extras x
         ON x.branch_id = b.branch_id AND x.as_of_date = :as_of_date
       WHERE ${where};`,
      params,
    );

    return Promise.resolve({
      matchedBranchCount: Number(row?.matched_branch_count ?? 0),
      ntbDay: Number(row?.ntb_day ?? 0),
      ntbMtd: Number(row?.ntb_mtd ?? 0),
      ntbYtd: Number(row?.ntb_ytd ?? 0),
      ntbTargetYtd: Number(row?.ntb_target_ytd ?? 0),
      caEtb: Number(row?.ca_etb ?? 0),
      caNtb: Number(row?.ca_ntb ?? 0),
      caYtdEtb: Number(row?.ca_ytd_etb ?? 0),
      caYtdNtb: Number(row?.ca_ytd_ntb ?? 0),
      saEtb: Number(row?.sa_etb ?? 0),
      saNtb: Number(row?.sa_ntb ?? 0),
      saYtdEtb: Number(row?.sa_ytd_etb ?? 0),
      saYtdNtb: Number(row?.sa_ytd_ntb ?? 0),
    });
  }

  private formatGroupSubtitle(
    level: Exclude<EopFilterDropdownLevel, 'SERVICE_CENTER'>,
    portfolio: StoredPortfolio,
    areaName: string,
    region: string,
  ): string {
    if (level === 'RBH') {
      const prefix = portfolio === 'SME' ? 'SME' : 'Retail';
      return region ? `${prefix} · ${region}` : prefix;
    }
    if (level === 'HUB_MANAGER' || portfolio === 'SME') {
      const context = areaName || region;
      return context ? `SME · ${context}` : 'SME';
    }
    if (areaName && region) {
      return `${areaName} · ${region}`;
    }
    return areaName || region;
  }
}
