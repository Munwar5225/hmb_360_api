import {
  type ChildSegment,
  type EopPortfolio,
  HierarchyPolicy,
  type HierarchyLevelSpec,
} from '../../../../shared/domain/hierarchy-policy';
import { type UserRoleScope } from '../../../../shared/domain/role-scope.vo';
import {
  EntityNotFoundDomainException,
  HierarchyChainMismatchException,
  ScopeForbiddenDomainException,
} from '../../../../shared/errors/domain.exceptions';
import {
  type EopAreaEntity,
  type EopClusterEntity,
  type EopEntityLookupResult,
  type EopRbhEntity,
  type EopRoleAnchorResolution,
} from '../../application/ports/eop.repository.port';
import {
  type EopBranchRecord,
  type EopFilterDropdownLevel,
  type EopListIdKey,
  type StoredPortfolio,
} from '../entities/eop.entities';

export interface RequestedDrillIds {
  readonly rbhId?: string;
  readonly areaId?: string;
  readonly clusterId?: string;
  readonly branchId?: string;
}

export interface PlannedFilterDropdown {
  readonly level: EopFilterDropdownLevel;
  readonly label: string;
  readonly allLabel: string;
  readonly selectedId: string;
  readonly shouldPopulateOptions: boolean;
  readonly parentConstraints: {
    readonly portfolio: EopPortfolio;
    readonly rbhId?: string;
    readonly areaId?: string;
    readonly clusterId?: string;
  };
}

export interface ResolvedEopDrillPlan {
  readonly effectivePortfolio: EopPortfolio;
  readonly queryPortfolio: EopPortfolio;
  readonly effectiveRbhId?: string;
  readonly effectiveAreaId?: string;
  readonly effectiveClusterId?: string;
  readonly effectiveBranchId?: string;
  readonly openedNodeName: string;
  readonly openedNodeSubtitle: string;
  readonly isWholeBook: boolean;
  readonly listIdKey: EopListIdKey;
  readonly childDropdownLevel: EopFilterDropdownLevel | null;
  readonly childrenHaveChildren: boolean;
  readonly filterDropdownPlans: readonly PlannedFilterDropdown[];
  readonly emptyDueToMissingAnchor: boolean;
}

const HEAD_NAMES: Readonly<Record<EopPortfolio, string>> = {
  ALL: 'Faheem Elahi & Aamir Hameed Piracha',
  RETAIL: 'Faheem Elahi',
  SME: 'Aamir Hameed Piracha',
  DIPLOMATIC: 'Diplomatic Enclave',
  DIRECT_SALES: 'Direct Sales',
};

const PORTFOLIO_LABELS: Readonly<Record<EopPortfolio, string>> = {
  ALL: 'All',
  RETAIL: 'Retail',
  SME: 'SME',
  DIPLOMATIC: 'Diplomatic Enclave',
  DIRECT_SALES: 'Direct Sales',
};

function cleanId(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function sameId(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) {
    return false;
  }
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function toDropdownLevel(spec: HierarchyLevelSpec): EopFilterDropdownLevel {
  if (spec.level === 'RSM' || spec.level === 'RO') {
    return 'SERVICE_CENTER';
  }
  return spec.level;
}

function toListIdKey(spec: HierarchyLevelSpec | null): EopListIdKey {
  if (!spec) {
    return '';
  }
  switch (spec.idKey) {
    case 'rbh_id':
    case 'area_id':
    case 'cluster_id':
    case 'branch_id':
      return spec.idKey;
    default:
      return '';
  }
}

/**
 * Pure domain policy service that resolves an EOP Filter request against the caller's
 * `UserRoleScope`, enforcing strict Retail vs SME vs Diplomatic vs Direct Sales chains,
 * locked-role anchor injection, and deterministic `403` / `404` / `422` validation.
 */
export class EopHierarchyResolverDomainService {
  resolve(params: {
    readonly scope: UserRoleScope;
    readonly requestedPortfolio?: EopPortfolio | null;
    readonly requestedIds: RequestedDrillIds;
    readonly anchor: EopRoleAnchorResolution;
    readonly entities: EopEntityLookupResult;
  }): ResolvedEopDrillPlan {
    const { scope, anchor, entities } = params;
    let effectivePortfolio: EopPortfolio;
    if (scope.role === 'BRANCH' && anchor.found && anchor.portfolio) {
      if (params.requestedPortfolio && params.requestedPortfolio !== anchor.portfolio) {
        throw new ScopeForbiddenDomainException(
          `Role ${scope.role} is restricted to the ${anchor.portfolio} portfolio and cannot access ${params.requestedPortfolio}.`,
          {
            role: scope.role,
            locked_portfolio: anchor.portfolio,
            requested_portfolio: params.requestedPortfolio,
          },
        );
      }
      effectivePortfolio = anchor.portfolio;
    } else {
      effectivePortfolio = scope.resolveEopPortfolio(params.requestedPortfolio);
    }

    const reqRbhId = cleanId(params.requestedIds.rbhId);
    const reqAreaId = cleanId(params.requestedIds.areaId);
    const reqClusterId = cleanId(params.requestedIds.clusterId);
    const reqBranchId = cleanId(params.requestedIds.branchId);
    const hasAnyRequestedId = Boolean(reqRbhId || reqAreaId || reqClusterId || reqBranchId);

    // 1. Validate existence of every explicitly supplied ID (404).
    const rbhEntity = this.requireFound('RBH', reqRbhId, entities.rbh);
    const areaEntity = this.requireFound('Area Head', reqAreaId, entities.area);
    const clusterEntity = this.requireFound(
      'Cluster / Hub Manager',
      reqClusterId,
      entities.cluster,
    );
    const branchEntity = this.requireFound('Service Center', reqBranchId, entities.branch);

    // 2. If non-GE role's anchor is absent in the DB:
    //    - Any explicit valid entity ID lies outside their scope -> 403.
    //    - No explicit IDs -> graceful empty-scope 200 OK.
    if (!scope.isWholeBook && !anchor.found) {
      if (hasAnyRequestedId) {
        throw new ScopeForbiddenDomainException(
          `Access denied: requested entity is outside the authorized scope for ${scope.role}.`,
          { role: scope.role, person: scope.personName },
        );
      }
      return this.buildEmptyAnchorPlan(scope, effectivePortfolio);
    }

    // 3. Enforce role subtree ownership on every explicitly supplied entity (403).
    if (!scope.isWholeBook) {
      this.assertExplicitEntitiesWithinAnchor(scope, anchor, {
        rbhEntity,
        areaEntity,
        clusterEntity,
        branchEntity,
      });
    }

    // 4. Reject portfolio-disallowed keys structurally (422) before ancestry resolution.
    if (effectivePortfolio === 'DIPLOMATIC' || effectivePortfolio === 'DIRECT_SALES') {
      if (reqRbhId || reqAreaId || reqClusterId) {
        throw new HierarchyChainMismatchException(
          `Only branch_id is valid for the ${PORTFOLIO_LABELS[effectivePortfolio]} chain.`,
          { portfolio: effectivePortfolio },
        );
      }
    }

    if (effectivePortfolio === 'SME' && reqAreaId) {
      throw new HierarchyChainMismatchException('area_id is not valid for the SME chain.', {
        portfolio: 'SME',
        invalid_key: 'area_id',
      });
    }

    // 5. Verify explicit entities belong to the active portfolio (when not ALL) -> 422.
    this.assertEntitiesMatchPortfolio(effectivePortfolio, {
      rbhEntity,
      areaEntity,
      clusterEntity,
      branchEntity,
    });

    // 6. Determine resolved segment (`RETAIL` | `SME`) for chain validation and strict separation.
    const resolvedSegment = this.resolveActiveSegment(effectivePortfolio, anchor, {
      rbhEntity,
      areaEntity,
      clusterEntity,
      branchEntity,
    });

    // 7. Reject mixing Retail and SME entities in a single request -> 422.
    if (resolvedSegment) {
      this.assertNoSegmentMixing(resolvedSegment, {
        rbhEntity,
        areaEntity,
        clusterEntity,
        branchEntity,
      });
    }

    // 8. Build active chain & validate drill keys via shared HierarchyPolicy (catches SME+area_id on ALL).
    const chain = HierarchyPolicy.getEopChain(effectivePortfolio, resolvedSegment);
    const startDepth =
      resolvedSegment && !scope.isWholeBook ? scope.eopStartDepth(resolvedSegment) : 0;

    // 9. Inject locked-role anchor IDs and backfill missing ancestors from deeper entities,
    //    then enforce ancestor consistency across all provided pairs (422).
    const mergedIds = this.mergeAndValidateAncestors({
      scope,
      anchor,
      resolvedSegment,
      reqRbhId,
      reqAreaId,
      reqClusterId,
      rbhEntity,
      areaEntity,
      clusterEntity,
      branchEntity,
    });

    const validation = HierarchyPolicy.validateDrillKeys(
      chain,
      {
        rbh_id: mergedIds.rbhId,
        area_id: mergedIds.areaId,
        cluster_id: mergedIds.clusterId,
        branch_id: mergedIds.branchId,
      },
      {
        startDepth,
        chainName: resolvedSegment ?? effectivePortfolio,
      },
    );

    const queryPortfolio: EopPortfolio =
      effectivePortfolio === 'ALL' && resolvedSegment ? resolvedSegment : effectivePortfolio;

    const { openedNodeName, openedNodeSubtitle } = this.describeOpenedNode({
      scope,
      effectivePortfolio,
      anchor,
      deepestKey: validation.deepestKey,
      rbhEntity,
      areaEntity,
      clusterEntity,
      branchEntity,
    });

    const listIdKey = scope.role === 'BRANCH' ? '' : toListIdKey(validation.nextChildLevel);
    const childDropdownLevel =
      scope.role === 'BRANCH'
        ? null
        : validation.nextChildLevel
          ? toDropdownLevel(validation.nextChildLevel)
          : null;
    const childrenHaveChildren =
      scope.role === 'BRANCH'
        ? false
        : validation.nextChildLevel
          ? !validation.nextChildLevel.isLeaf
          : false;

    const visibleLevels =
      scope.role === 'BRANCH'
        ? []
        : effectivePortfolio === 'ALL' && !resolvedSegment
          ? validation.visibleFilterLevels.slice(0, 1)
          : validation.visibleFilterLevels;

    const filterDropdownPlans = this.planFilterDropdowns({
      visibleLevels,
      queryPortfolio,
      effectivePortfolio,
      mergedIds,
    });

    const isWholeBook =
      scope.isWholeBook &&
      !mergedIds.rbhId &&
      !mergedIds.areaId &&
      !mergedIds.clusterId &&
      !mergedIds.branchId;

    return {
      effectivePortfolio,
      queryPortfolio,
      ...(mergedIds.rbhId ? { effectiveRbhId: mergedIds.rbhId } : {}),
      ...(mergedIds.areaId ? { effectiveAreaId: mergedIds.areaId } : {}),
      ...(mergedIds.clusterId ? { effectiveClusterId: mergedIds.clusterId } : {}),
      ...(mergedIds.branchId ? { effectiveBranchId: mergedIds.branchId } : {}),
      openedNodeName,
      openedNodeSubtitle,
      isWholeBook,
      listIdKey,
      childDropdownLevel,
      childrenHaveChildren,
      filterDropdownPlans,
      emptyDueToMissingAnchor: false,
    };
  }

  private requireFound<T>(
    label: string,
    requestedId: string | undefined,
    found: T | null | undefined,
  ): T | undefined {
    if (requestedId === undefined) {
      return undefined;
    }
    if (!found) {
      throw new EntityNotFoundDomainException(`${label} "${requestedId}" was not found.`, {
        entity: label,
        id: requestedId,
      });
    }
    return found;
  }

  private assertExplicitEntitiesWithinAnchor(
    scope: UserRoleScope,
    anchor: EopRoleAnchorResolution,
    entities: {
      readonly rbhEntity?: EopRbhEntity;
      readonly areaEntity?: EopAreaEntity;
      readonly clusterEntity?: EopClusterEntity;
      readonly branchEntity?: EopBranchRecord;
    },
  ): void {
    const checkPortfolio = (entityPortfolio: StoredPortfolio, desc: string): void => {
      if (anchor.portfolio && entityPortfolio !== anchor.portfolio) {
        throw new ScopeForbiddenDomainException(
          `Access denied: ${desc} belongs to ${entityPortfolio}, outside ${scope.role} scope.`,
          {
            role: scope.role,
            expected_portfolio: anchor.portfolio,
            actual_portfolio: entityPortfolio,
          },
        );
      }
    };

    const checkRbh = (entityRbhId: string, desc: string): void => {
      if (anchor.rbhId && !sameId(entityRbhId, anchor.rbhId)) {
        throw new ScopeForbiddenDomainException(
          `Access denied: ${desc} is outside the authorized RBH scope for ${scope.role}.`,
          { role: scope.role },
        );
      }
    };

    const checkArea = (entityAreaId: string, desc: string): void => {
      if (anchor.areaId && !sameId(entityAreaId, anchor.areaId)) {
        throw new ScopeForbiddenDomainException(
          `Access denied: ${desc} is outside the authorized Area scope for ${scope.role}.`,
          { role: scope.role },
        );
      }
    };

    const checkCluster = (entityClusterId: string, desc: string): void => {
      if (anchor.clusterId && !sameId(entityClusterId, anchor.clusterId)) {
        throw new ScopeForbiddenDomainException(
          `Access denied: ${desc} is outside the authorized Cluster/Hub scope for ${scope.role}.`,
          { role: scope.role },
        );
      }
    };

    if (entities.rbhEntity) {
      checkPortfolio(entities.rbhEntity.portfolio, `RBH "${entities.rbhEntity.id}"`);
      checkRbh(entities.rbhEntity.id, `RBH "${entities.rbhEntity.id}"`);
    }

    if (entities.areaEntity) {
      checkPortfolio(entities.areaEntity.portfolio, `Area Head "${entities.areaEntity.id}"`);
      checkRbh(entities.areaEntity.rbhId, `Area Head "${entities.areaEntity.id}"`);
      if (
        scope.role === 'AREA_HEAD' ||
        scope.role === 'CLUSTER_MANAGER' ||
        scope.role === 'BRANCH'
      ) {
        checkArea(entities.areaEntity.id, `Area Head "${entities.areaEntity.id}"`);
      }
    }

    if (entities.clusterEntity) {
      checkPortfolio(entities.clusterEntity.portfolio, `Manager "${entities.clusterEntity.id}"`);
      checkRbh(entities.clusterEntity.rbhId, `Manager "${entities.clusterEntity.id}"`);
      if (
        scope.role === 'AREA_HEAD' ||
        scope.role === 'CLUSTER_MANAGER' ||
        scope.role === 'BRANCH'
      ) {
        checkArea(entities.clusterEntity.areaId, `Manager "${entities.clusterEntity.id}"`);
      }
      if (
        scope.role === 'CLUSTER_MANAGER' ||
        scope.role === 'HUB_MANAGER' ||
        scope.role === 'BRANCH'
      ) {
        checkCluster(entities.clusterEntity.id, `Manager "${entities.clusterEntity.id}"`);
      }
    }

    if (entities.branchEntity) {
      checkPortfolio(entities.branchEntity.portfolio, `Branch "${entities.branchEntity.branchId}"`);
      checkRbh(entities.branchEntity.rbhId, `Branch "${entities.branchEntity.branchId}"`);
      if (
        scope.role === 'AREA_HEAD' ||
        scope.role === 'CLUSTER_MANAGER' ||
        scope.role === 'BRANCH'
      ) {
        checkArea(entities.branchEntity.areaId, `Branch "${entities.branchEntity.branchId}"`);
      }
      if (
        scope.role === 'CLUSTER_MANAGER' ||
        scope.role === 'HUB_MANAGER' ||
        scope.role === 'BRANCH'
      ) {
        checkCluster(entities.branchEntity.clusterId, `Branch "${entities.branchEntity.branchId}"`);
      }
      if (
        scope.role === 'BRANCH' &&
        anchor.branchId &&
        !sameId(entities.branchEntity.branchId, anchor.branchId)
      ) {
        throw new ScopeForbiddenDomainException(
          `Access denied: Branch "${entities.branchEntity.branchId}" is outside the authorized Branch scope.`,
          { role: scope.role },
        );
      }
    }
  }

  private assertEntitiesMatchPortfolio(
    effectivePortfolio: EopPortfolio,
    entities: {
      readonly rbhEntity?: EopRbhEntity;
      readonly areaEntity?: EopAreaEntity;
      readonly clusterEntity?: EopClusterEntity;
      readonly branchEntity?: EopBranchRecord;
    },
  ): void {
    const check = (actual: StoredPortfolio, desc: string): void => {
      if (effectivePortfolio === 'ALL') {
        if (actual !== 'RETAIL' && actual !== 'SME') {
          throw new HierarchyChainMismatchException(
            `${desc} belongs to ${actual} and cannot be queried under ALL.`,
            { portfolio: effectivePortfolio, actual_portfolio: actual },
          );
        }
        return;
      }
      if (actual !== effectivePortfolio) {
        throw new HierarchyChainMismatchException(
          `${desc} belongs to ${actual} and is not valid under portfolio ${effectivePortfolio}.`,
          { portfolio: effectivePortfolio, actual_portfolio: actual },
        );
      }
    };

    if (entities.rbhEntity) check(entities.rbhEntity.portfolio, `RBH "${entities.rbhEntity.id}"`);
    if (entities.areaEntity)
      check(entities.areaEntity.portfolio, `Area Head "${entities.areaEntity.id}"`);
    if (entities.clusterEntity)
      check(entities.clusterEntity.portfolio, `Manager "${entities.clusterEntity.id}"`);
    if (entities.branchEntity)
      check(entities.branchEntity.portfolio, `Branch "${entities.branchEntity.branchId}"`);
  }

  private resolveActiveSegment(
    effectivePortfolio: EopPortfolio,
    anchor: EopRoleAnchorResolution,
    entities: {
      readonly rbhEntity?: EopRbhEntity;
      readonly areaEntity?: EopAreaEntity;
      readonly clusterEntity?: EopClusterEntity;
      readonly branchEntity?: EopBranchRecord;
    },
  ): ChildSegment | undefined {
    if (effectivePortfolio === 'RETAIL' || effectivePortfolio === 'SME') {
      return effectivePortfolio;
    }
    if (effectivePortfolio !== 'ALL') {
      return undefined;
    }
    const candidates = [
      entities.rbhEntity?.portfolio,
      entities.areaEntity?.portfolio,
      entities.clusterEntity?.portfolio,
      entities.branchEntity?.portfolio,
      anchor.portfolio,
    ];
    for (const candidate of candidates) {
      if (candidate === 'RETAIL' || candidate === 'SME') {
        return candidate;
      }
    }
    return undefined;
  }

  private assertNoSegmentMixing(
    segment: ChildSegment,
    entities: {
      readonly rbhEntity?: EopRbhEntity;
      readonly areaEntity?: EopAreaEntity;
      readonly clusterEntity?: EopClusterEntity;
      readonly branchEntity?: EopBranchRecord;
    },
  ): void {
    const check = (actual: StoredPortfolio | undefined, desc: string): void => {
      if (actual && actual !== segment) {
        throw new HierarchyChainMismatchException(
          `Cannot mix ${actual} entity (${desc}) inside the ${segment} hierarchy chain.`,
          { active_segment: segment, conflicting_segment: actual },
        );
      }
    };
    check(entities.rbhEntity?.portfolio, `rbh_id=${entities.rbhEntity?.id ?? ''}`);
    check(entities.areaEntity?.portfolio, `area_id=${entities.areaEntity?.id ?? ''}`);
    check(entities.clusterEntity?.portfolio, `cluster_id=${entities.clusterEntity?.id ?? ''}`);
    check(entities.branchEntity?.portfolio, `branch_id=${entities.branchEntity?.branchId ?? ''}`);
  }

  private mergeAndValidateAncestors(params: {
    readonly scope: UserRoleScope;
    readonly anchor: EopRoleAnchorResolution;
    readonly resolvedSegment?: ChildSegment;
    readonly reqRbhId?: string;
    readonly reqAreaId?: string;
    readonly reqClusterId?: string;
    readonly rbhEntity?: EopRbhEntity;
    readonly areaEntity?: EopAreaEntity;
    readonly clusterEntity?: EopClusterEntity;
    readonly branchEntity?: EopBranchRecord;
  }): {
    readonly rbhId?: string;
    readonly areaId?: string;
    readonly clusterId?: string;
    readonly branchId?: string;
  } {
    const {
      scope,
      anchor,
      resolvedSegment,
      reqRbhId,
      reqAreaId,
      reqClusterId,
      rbhEntity,
      areaEntity,
      clusterEntity,
      branchEntity,
    } = params;

    // Anchor IDs implied by the authenticated user's role.
    const anchorRbhId = !scope.isWholeBook ? cleanId(anchor.rbhId) : undefined;
    const anchorAreaId =
      !scope.isWholeBook &&
      (scope.role === 'AREA_HEAD' || scope.role === 'CLUSTER_MANAGER' || scope.role === 'BRANCH')
        ? cleanId(anchor.areaId)
        : undefined;
    const anchorClusterId =
      !scope.isWholeBook &&
      (scope.role === 'CLUSTER_MANAGER' || scope.role === 'HUB_MANAGER' || scope.role === 'BRANCH')
        ? cleanId(anchor.clusterId)
        : undefined;
    const anchorBranchId =
      !scope.isWholeBook && scope.role === 'BRANCH' ? cleanId(anchor.branchId) : undefined;

    // Validate explicit parent-child pairs before backfilling.
    const pairs: Array<{
      readonly childLabel: string;
      readonly childId: string;
      readonly parentLabel: string;
      readonly expectedParentId: string;
      readonly actualParentId: string;
    }> = [];

    const explicitOrAnchorRbh = reqRbhId ?? anchorRbhId;
    const explicitOrAnchorArea = reqAreaId ?? anchorAreaId;
    const explicitOrAnchorCluster = reqClusterId ?? anchorClusterId;

    if (areaEntity && explicitOrAnchorRbh) {
      pairs.push({
        childLabel: 'Area Head',
        childId: areaEntity.id,
        parentLabel: 'RBH',
        expectedParentId: explicitOrAnchorRbh,
        actualParentId: areaEntity.rbhId,
      });
    }

    if (clusterEntity) {
      if (explicitOrAnchorRbh) {
        pairs.push({
          childLabel: resolvedSegment === 'SME' ? 'Hub Manager' : 'Cluster Manager',
          childId: clusterEntity.id,
          parentLabel: resolvedSegment === 'SME' ? 'RBH-SME' : 'RBH',
          expectedParentId: explicitOrAnchorRbh,
          actualParentId: clusterEntity.rbhId,
        });
      }
      if (resolvedSegment === 'RETAIL' && explicitOrAnchorArea) {
        pairs.push({
          childLabel: 'Cluster Manager',
          childId: clusterEntity.id,
          parentLabel: 'Area Head',
          expectedParentId: explicitOrAnchorArea,
          actualParentId: clusterEntity.areaId,
        });
      }
    }

    if (branchEntity) {
      if (explicitOrAnchorRbh && branchEntity.rbhId) {
        pairs.push({
          childLabel: 'Service Center',
          childId: branchEntity.branchId,
          parentLabel: resolvedSegment === 'SME' ? 'RBH-SME' : 'RBH',
          expectedParentId: explicitOrAnchorRbh,
          actualParentId: branchEntity.rbhId,
        });
      }
      if (resolvedSegment === 'RETAIL' && explicitOrAnchorArea) {
        pairs.push({
          childLabel: 'Service Center',
          childId: branchEntity.branchId,
          parentLabel: 'Area Head',
          expectedParentId: explicitOrAnchorArea,
          actualParentId: branchEntity.areaId,
        });
      }
      if (explicitOrAnchorCluster && branchEntity.clusterId) {
        pairs.push({
          childLabel: 'Service Center',
          childId: branchEntity.branchId,
          parentLabel: resolvedSegment === 'SME' ? 'Hub Manager' : 'Cluster Manager',
          expectedParentId: explicitOrAnchorCluster,
          actualParentId: branchEntity.clusterId,
        });
      }
    }

    HierarchyPolicy.assertAncestorConsistency(pairs);

    // Build canonical effective IDs (backfilling ancestors so cascading filters remain consistent).
    const branchId = branchEntity?.branchId ?? anchorBranchId;
    const clusterId = clusterEntity?.id ?? cleanId(branchEntity?.clusterId) ?? anchorClusterId;
    const areaId =
      resolvedSegment === 'SME'
        ? undefined
        : (areaEntity?.id ??
          cleanId(clusterEntity?.areaId) ??
          cleanId(branchEntity?.areaId) ??
          anchorAreaId);
    const rbhId =
      rbhEntity?.id ??
      cleanId(areaEntity?.rbhId) ??
      cleanId(clusterEntity?.rbhId) ??
      cleanId(branchEntity?.rbhId) ??
      anchorRbhId;

    return {
      ...(rbhId ? { rbhId } : {}),
      ...(areaId ? { areaId } : {}),
      ...(clusterId ? { clusterId } : {}),
      ...(branchId ? { branchId } : {}),
    };
  }

  private describeOpenedNode(params: {
    readonly scope: UserRoleScope;
    readonly effectivePortfolio: EopPortfolio;
    readonly anchor: EopRoleAnchorResolution;
    readonly deepestKey: string | null;
    readonly rbhEntity?: EopRbhEntity;
    readonly areaEntity?: EopAreaEntity;
    readonly clusterEntity?: EopClusterEntity;
    readonly branchEntity?: EopBranchRecord;
  }): { readonly openedNodeName: string; readonly openedNodeSubtitle: string } {
    const {
      scope,
      effectivePortfolio,
      anchor,
      deepestKey,
      rbhEntity,
      areaEntity,
      clusterEntity,
      branchEntity,
    } = params;

    if (deepestKey === 'branch_id') {
      const name = branchEntity?.name ?? anchor.branchName ?? scope.personName;
      const code = branchEntity?.code ?? anchor.branchCode ?? '';
      const area =
        branchEntity?.areaName ?? anchor.areaName ?? branchEntity?.region ?? anchor.region ?? '';
      const subtitle = code && area ? `${code} · ${area}` : code || area;
      return { openedNodeName: name, openedNodeSubtitle: subtitle };
    }

    if (deepestKey === 'cluster_id') {
      const name = clusterEntity?.name ?? anchor.clusterName ?? scope.personName;
      const portfolio = clusterEntity?.portfolio ?? anchor.portfolio ?? 'RETAIL';
      const area = clusterEntity?.areaName ?? anchor.areaName ?? '';
      const region = clusterEntity?.region ?? anchor.region ?? '';
      const subtitle =
        portfolio === 'SME'
          ? `SME · ${area || region}`
          : area && region
            ? `${area} · ${region}`
            : area || region;
      return { openedNodeName: name, openedNodeSubtitle: subtitle };
    }

    if (deepestKey === 'area_id') {
      const name = areaEntity?.name ?? anchor.areaHeadName ?? scope.personName;
      const area = areaEntity?.areaName ?? anchor.areaName ?? '';
      const region = areaEntity?.region ?? anchor.region ?? '';
      const subtitle = area && region ? `${area} · ${region}` : area || region;
      return { openedNodeName: name, openedNodeSubtitle: subtitle };
    }

    if (deepestKey === 'rbh_id') {
      const name = rbhEntity?.name ?? anchor.rbhName ?? scope.personName;
      const portfolio = rbhEntity?.portfolio ?? anchor.portfolio ?? 'RETAIL';
      const region = rbhEntity?.region ?? anchor.region ?? '';
      const prefix = portfolio === 'SME' ? 'SME' : 'Retail';
      const subtitle = region ? `${prefix} · ${region}` : prefix;
      return { openedNodeName: name, openedNodeSubtitle: subtitle };
    }

    return {
      openedNodeName: HEAD_NAMES[effectivePortfolio],
      openedNodeSubtitle: `${PORTFOLIO_LABELS[effectivePortfolio]} · Whole book`,
    };
  }

  private planFilterDropdowns(params: {
    readonly visibleLevels: readonly HierarchyLevelSpec[];
    readonly queryPortfolio: EopPortfolio;
    readonly effectivePortfolio: EopPortfolio;
    readonly mergedIds: {
      readonly rbhId?: string;
      readonly areaId?: string;
      readonly clusterId?: string;
      readonly branchId?: string;
    };
  }): readonly PlannedFilterDropdown[] {
    const { visibleLevels, queryPortfolio, effectivePortfolio, mergedIds } = params;
    const plans: PlannedFilterDropdown[] = [];

    for (let i = 0; i < visibleLevels.length; i += 1) {
      const spec = visibleLevels[i];
      if (!spec) {
        continue;
      }

      const level = toDropdownLevel(spec);
      const selectedId =
        spec.idKey === 'rbh_id'
          ? (mergedIds.rbhId ?? '')
          : spec.idKey === 'area_id'
            ? (mergedIds.areaId ?? '')
            : spec.idKey === 'cluster_id'
              ? (mergedIds.clusterId ?? '')
              : spec.idKey === 'branch_id'
                ? (mergedIds.branchId ?? '')
                : '';

      const previousPlan = i > 0 ? plans[i - 1] : undefined;
      const shouldPopulateOptions = i === 0 || Boolean(previousPlan && previousPlan.selectedId);

      // For RBH level on ALL tab, keep portfolio = ALL so dropdown lists both Retail & SME RBHs
      // even after one RBH is selected (allowing user to switch from a Retail RBH to an SME RBH).
      const constraintPortfolio: EopPortfolio =
        spec.idKey === 'rbh_id' && effectivePortfolio === 'ALL' ? 'ALL' : queryPortfolio;

      const parentConstraints: {
        readonly portfolio: EopPortfolio;
        readonly rbhId?: string;
        readonly areaId?: string;
        readonly clusterId?: string;
      } =
        spec.idKey === 'rbh_id'
          ? { portfolio: constraintPortfolio }
          : spec.idKey === 'area_id'
            ? {
                portfolio: constraintPortfolio,
                ...(mergedIds.rbhId ? { rbhId: mergedIds.rbhId } : {}),
              }
            : spec.idKey === 'cluster_id'
              ? {
                  portfolio: constraintPortfolio,
                  ...(mergedIds.rbhId ? { rbhId: mergedIds.rbhId } : {}),
                  ...(mergedIds.areaId ? { areaId: mergedIds.areaId } : {}),
                }
              : {
                  portfolio: constraintPortfolio,
                  ...(mergedIds.rbhId ? { rbhId: mergedIds.rbhId } : {}),
                  ...(mergedIds.areaId ? { areaId: mergedIds.areaId } : {}),
                  ...(mergedIds.clusterId ? { clusterId: mergedIds.clusterId } : {}),
                };

      const isDirectSalesLeaf = effectivePortfolio === 'DIRECT_SALES' && spec.idKey === 'branch_id';
      const label = isDirectSalesLeaf
        ? 'RSM'
        : spec.level === 'RBH' && effectivePortfolio === 'SME'
          ? 'RBH — SME'
          : spec.label;
      const allLabel = isDirectSalesLeaf ? 'All RSMs' : spec.allLabel;

      plans.push({
        level,
        label,
        allLabel,
        selectedId,
        shouldPopulateOptions,
        parentConstraints,
      });
    }

    return plans;
  }

  private buildEmptyAnchorPlan(
    scope: UserRoleScope,
    effectivePortfolio: EopPortfolio,
  ): ResolvedEopDrillPlan {
    return {
      effectivePortfolio,
      queryPortfolio: effectivePortfolio,
      openedNodeName: scope.personName,
      openedNodeSubtitle: `${PORTFOLIO_LABELS[effectivePortfolio]} · ${scope.label}`,
      isWholeBook: false,
      listIdKey: '',
      childDropdownLevel: null,
      childrenHaveChildren: false,
      filterDropdownPlans: [],
      emptyDueToMissingAnchor: true,
    };
  }
}
