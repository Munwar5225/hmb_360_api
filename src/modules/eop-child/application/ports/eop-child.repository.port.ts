import type { EopChildReportType } from '../../../../shared/domain/hierarchy-policy';
import type { UserRoleScope } from '../../../../shared/domain/role-scope.vo';
import type {
  BehindBaseDataset,
  EopChildSegment,
  EopChildSnapshotMeta,
  EopFlowPeriod,
  FlowHeadSummaryRecord,
  FlowsHeadPeriodSheet,
  FlowsMetaRecord,
  MovementDataset,
  WowDataset,
} from '../../domain/entities/eop-child.entities';

export const EOP_CHILD_REPOSITORY_PORT = Symbol('EOP_CHILD_REPOSITORY_PORT');

export interface FlowsHeadCatalog {
  readonly meta: FlowsMetaRecord;
  readonly allHeads: readonly string[];
  readonly scopedHeads: readonly string[];
}

export interface EopChildRepositoryPort {
  resolveSnapshot(
    reportType: EopChildReportType,
    requestedAsOfDate?: string,
  ): Promise<EopChildSnapshotMeta | null>;

  getMovementDataset(snapshot: EopChildSnapshotMeta): Promise<MovementDataset>;

  getWowDataset(snapshot: EopChildSnapshotMeta): Promise<WowDataset>;

  getBehindBaseDataset(
    snapshot: EopChildSnapshotMeta,
    segment: EopChildSegment,
  ): Promise<BehindBaseDataset>;

  getFlowsHeadCatalog(
    snapshot: EopChildSnapshotMeta,
    segment: EopChildSegment,
    scope: UserRoleScope,
  ): Promise<FlowsHeadCatalog>;

  getFlowsLevel1Summaries(
    asOfDate: string,
    segment: EopChildSegment,
    heads: readonly string[],
  ): Promise<readonly FlowHeadSummaryRecord[]>;

  getFlowsHeadPeriodSheet(
    asOfDate: string,
    segment: EopChildSegment,
    head: string,
    period: EopFlowPeriod,
  ): Promise<FlowsHeadPeriodSheet>;
}
