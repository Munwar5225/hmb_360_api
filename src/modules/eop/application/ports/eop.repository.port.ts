import {
  type BankingStream,
  type EopAccountType,
  type EopPortfolio,
} from '../../../../shared/domain/hierarchy-policy';
import { type UserRoleScope } from '../../../../shared/domain/role-scope.vo';
import {
  type BalanceBaseInputs,
  type EopBranchPerformanceRow,
  type EopBranchRecord,
  type EopChildRowAggregate,
  type EopFilterDropdownLevel,
  type EopFilterOption,
  type EopPortfolioExtrasAggregate,
  type EopSnapshotRecord,
  type EopSummaryRawData,
  type StoredPortfolio,
} from '../../domain/entities/eop.entities';

export const EOP_REPOSITORY_PORT = Symbol('EOP_REPOSITORY_PORT');

export interface EopScopeQuery {
  readonly asOfDate: string;
  readonly portfolio: EopPortfolio;
  readonly stream: BankingStream;
  readonly rbhId?: string;
  readonly areaId?: string;
  readonly clusterId?: string;
  readonly branchId?: string;
}

export interface EopRoleAnchorResolution {
  readonly found: boolean;
  readonly portfolio?: StoredPortfolio;
  readonly rbhId?: string;
  readonly rbhName?: string;
  readonly areaId?: string;
  readonly areaName?: string;
  readonly areaHeadName?: string;
  readonly clusterId?: string;
  readonly clusterName?: string;
  readonly branchId?: string;
  readonly branchCode?: string;
  readonly branchName?: string;
  readonly region?: string;
}

export interface EopRbhEntity {
  readonly id: string;
  readonly name: string;
  readonly portfolio: StoredPortfolio;
  readonly region: string;
}

export interface EopAreaEntity {
  readonly id: string;
  readonly name: string;
  readonly areaName: string;
  readonly rbhId: string;
  readonly rbhName: string;
  readonly portfolio: StoredPortfolio;
  readonly region: string;
}

export interface EopClusterEntity {
  readonly id: string;
  readonly name: string;
  readonly rbhId: string;
  readonly rbhName: string;
  readonly areaId: string;
  readonly areaName: string;
  readonly areaHeadName: string;
  readonly portfolio: StoredPortfolio;
  readonly region: string;
}

export interface EopEntityLookupInput {
  readonly rbhId?: string;
  readonly areaId?: string;
  readonly clusterId?: string;
  readonly branchId?: string;
}

export interface EopEntityLookupResult {
  readonly rbh?: EopRbhEntity | null;
  readonly area?: EopAreaEntity | null;
  readonly cluster?: EopClusterEntity | null;
  readonly branch?: EopBranchRecord | null;
}

export interface EopNodeAggregate {
  readonly branchCount: number;
  readonly balances: BalanceBaseInputs;
}

export interface EopRepositoryPort {
  /** Resolves latest snapshot or snaps <= requestedAsOfDate. Returns null if before earliest snapshot. */
  resolveSnapshot(requestedAsOfDate?: string): Promise<EopSnapshotRecord | null>;

  /** Resolves the authenticated non-GE user's hierarchy anchor from `eop_branches`. */
  resolveRoleAnchor(scope: UserRoleScope): Promise<EopRoleAnchorResolution>;

  /** Single-query rollup of CA, SA, HCS, TD balances + distinct branch count for Summary API. */
  getSummaryAggregates(query: EopScopeQuery): Promise<EopSummaryRawData>;

  /** Stream-independent entity existence & parent ancestry lookup for 404 / 422 / 403 checks. */
  findHierarchyEntities(ids: EopEntityLookupInput): Promise<EopEntityLookupResult>;

  /** Aggregated base balance vector + distinct branch count for the opened Filter node. */
  getNodeAggregate(query: EopScopeQuery, accountsType: EopAccountType): Promise<EopNodeAggregate>;

  /** Direct children aggregated at the specified drill level. */
  getDirectChildren(
    query: EopScopeQuery,
    accountsType: EopAccountType,
    childLevel: EopFilterDropdownLevel,
  ): Promise<readonly EopChildRowAggregate[]>;

  /** Distinct cascading dropdown options for a filter level (stream-independent). */
  getFilterOptions(
    parentQuery: Omit<EopScopeQuery, 'asOfDate' | 'stream'>,
    level: EopFilterDropdownLevel,
  ): Promise<readonly EopFilterOption[]>;

  /** Per-branch cur & ytd performance in scope for Top 10 & Behind Base accordions. */
  getScopedBranchPerformance(
    query: EopScopeQuery,
    accountsType: EopAccountType,
  ): Promise<readonly EopBranchPerformanceRow[]>;

  /** Aggregated NTB counts + CA/SA ETB & NTB breakdown for drill-down accordions. */
  getPortfolioExtras(query: EopScopeQuery): Promise<EopPortfolioExtrasAggregate>;
}
