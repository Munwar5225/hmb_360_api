import type {
  NtbIdKey,
  NtbOfficerUnit,
  NtbPortfolio,
  NtbPortfolioBook,
  NtbRoleSummaryRow,
  NtbServiceCenterUnit,
} from '../../domain/entities/ntb.entities';

export const NTB_REPOSITORY_PORT = Symbol('NTB_REPOSITORY_PORT');

export interface NtbScopeSqlFilter {
  readonly rbh?: string;
  readonly rbhSme?: string;
  readonly areaHead?: string;
  readonly clusterManager?: string;
  readonly hubManager?: string;
  readonly branchNameOrCode?: string;
}

export interface FindServiceCentersParams {
  readonly asOfDate: string;
  readonly segment?: 'Retail' | 'SME';
  readonly stream?: 'Conventional Banking' | 'Islamic Banking';
  readonly scope?: NtbScopeSqlFilter;
}

export interface NtbRepositoryPort {
  /**
   * Resolves the latest NTB snapshot date when `requestedDate` is omitted/null,
   * or validates that an explicitly requested date exists in `ntb_snapshots`.
   */
  resolveSnapshotDate(requestedDate?: string | null): string | null;

  /**
   * Fetches matching service centers together with all 12 role metric sets pivoted per SC.
   */
  findServiceCentersWithMetrics(params: FindServiceCentersParams): NtbServiceCenterUnit[];

  /**
   * Fetches Direct Sales relationship officers for the snapshot.
   */
  findOfficers(asOfDate: string): NtbOfficerUnit[];

  /**
   * Fetches ordered whole-book role summary rows for a portfolio book ('All' | 'Retail' | 'SME').
   */
  findRoleSummaries(asOfDate: string, portfolioBook: NtbPortfolioBook): NtbRoleSummaryRow[];

  /**
   * Checks whether a given hierarchy ID exists anywhere in the snapshot for the given portfolio/key.
   * Used exclusively to separate 404 (unknown ID) from 403 (outside scope) and 422 (chain mismatch).
   */
  entityExistsInSnapshot(params: {
    readonly asOfDate: string;
    readonly portfolio: NtbPortfolio;
    readonly idKey: NtbIdKey;
    readonly idValue: string;
  }): boolean;

  /**
   * Resolves a BRANCH login's own segment ('Retail' | 'SME') by branch name or code.
   */
  findBranchSegment(asOfDate: string, branchNameOrCode: string): 'Retail' | 'SME' | null;
}
