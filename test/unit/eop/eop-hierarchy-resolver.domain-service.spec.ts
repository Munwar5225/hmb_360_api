import { describe, expect, it } from 'vitest';
import {
  type EopAreaEntity,
  type EopClusterEntity,
  type EopRbhEntity,
  type EopRoleAnchorResolution,
} from '../../../src/modules/eop/application/ports/eop.repository.port';
import { type EopBranchRecord } from '../../../src/modules/eop/domain/entities/eop.entities';
import { EopHierarchyResolverDomainService } from '../../../src/modules/eop/domain/services/eop-hierarchy-resolver.domain-service';
import { UserRoleScope } from '../../../src/shared/domain/role-scope.vo';
import {
  EntityNotFoundDomainException,
  HierarchyChainMismatchException,
  ScopeForbiddenDomainException,
} from '../../../src/shared/errors/domain.exceptions';

const RBH_343: EopRbhEntity = {
  id: '343',
  name: 'Syed Shehryar Ali Zaidi',
  portfolio: 'RETAIL',
  region: 'South Region',
};

const RBH_SME_1: EopRbhEntity = {
  id: 'SME_RBH_1',
  name: 'Nouman Mughal',
  portfolio: 'SME',
  region: 'SME North',
};

const AREA_543225: EopAreaEntity = {
  id: '543225',
  name: 'Soorat Khan',
  areaName: 'Karachi Area 1',
  rbhId: '343',
  rbhName: 'Syed Shehryar Ali Zaidi',
  portfolio: 'RETAIL',
  region: 'South Region',
};

const AREA_543228: EopAreaEntity = {
  id: '543228',
  name: 'Bilal Ahmed',
  areaName: 'Lahore Area 1',
  rbhId: '344',
  rbhName: 'Wasif Tanwir',
  portfolio: 'RETAIL',
  region: 'North Region',
};

const CLUSTER_SME_H101: EopClusterEntity = {
  id: 'H101',
  name: 'Tariq Mehmood',
  rbhId: 'SME_RBH_1',
  rbhName: 'Nouman Mughal',
  areaId: '',
  areaName: 'SME North',
  areaHeadName: '',
  portfolio: 'SME',
  region: 'SME North',
};

const BRANCH_B001: EopBranchRecord = {
  branchId: 'B001',
  code: 'B001',
  name: 'IBB - Clifton',
  portfolio: 'RETAIL',
  stream: 'CONVENTIONAL',
  region: 'South Region',
  rbhId: '343',
  rbhName: 'Syed Shehryar Ali Zaidi',
  areaId: '543225',
  areaName: 'Karachi Area 1',
  areaHeadName: 'Soorat Khan',
  clusterId: '5432251',
  clusterName: 'Zeeshan Ali',
  sortOrder: 0,
};

describe('EopHierarchyResolverDomainService', () => {
  const resolver = new EopHierarchyResolverDomainService();
  const geScope = UserRoleScope.geRetail();
  const geAnchor: EopRoleAnchorResolution = { found: true };

  it('auto-locks ALL portfolio to Retail or SME chain once an RBH is picked', () => {
    const allRoot = resolver.resolve({
      scope: geScope,
      requestedPortfolio: 'ALL',
      requestedIds: {},
      anchor: geAnchor,
      entities: {},
    });
    expect(allRoot.listIdKey).toBe('rbh_id');
    expect(allRoot.filterDropdownPlans.map((f) => f.level)).toEqual(['RBH']);

    const pickedRetail = resolver.resolve({
      scope: geScope,
      requestedPortfolio: 'ALL',
      requestedIds: { rbhId: '343' },
      anchor: geAnchor,
      entities: { rbh: RBH_343 },
    });
    expect(pickedRetail.queryPortfolio).toBe('RETAIL');
    expect(pickedRetail.listIdKey).toBe('area_id');
    expect(pickedRetail.filterDropdownPlans.map((f) => f.level)).toEqual([
      'RBH',
      'AREA_HEAD',
      'CLUSTER_MANAGER',
      'SERVICE_CENTER',
    ]);

    const pickedSme = resolver.resolve({
      scope: geScope,
      requestedPortfolio: 'ALL',
      requestedIds: { rbhId: 'SME_RBH_1' },
      anchor: geAnchor,
      entities: { rbh: RBH_SME_1 },
    });
    expect(pickedSme.queryPortfolio).toBe('SME');
    expect(pickedSme.listIdKey).toBe('cluster_id');
    expect(pickedSme.filterDropdownPlans.map((f) => f.level)).toEqual([
      'RBH',
      'HUB_MANAGER',
      'SERVICE_CENTER',
    ]);
  });

  it('injects locked-role anchor when RBH_RETAIL sends only area_id with rbh_id omitted', () => {
    const rbhScope = UserRoleScope.fromRaw('RBH_RETAIL', 'Wasif Tanwir');
    const rbhAnchor: EopRoleAnchorResolution = {
      found: true,
      portfolio: 'RETAIL',
      rbhId: '344',
      rbhName: 'Wasif Tanwir',
      region: 'North Region',
    };

    const plan = resolver.resolve({
      scope: rbhScope,
      requestedPortfolio: null,
      requestedIds: { areaId: '543228' },
      anchor: rbhAnchor,
      entities: { area: AREA_543228 },
    });

    expect(plan.effectiveRbhId).toBe('344');
    expect(plan.effectiveAreaId).toBe('543228');
    expect(plan.listIdKey).toBe('cluster_id');
    expect(plan.filterDropdownPlans.map((f) => f.level)).toEqual([
      'AREA_HEAD',
      'CLUSTER_MANAGER',
      'SERVICE_CENTER',
    ]);
    expect(plan.filterDropdownPlans[0]?.selectedId).toBe('543228');
  });

  it('throws 403 when RBH_RETAIL attempts to access another RBH or another portfolio', () => {
    const rbhScope = UserRoleScope.fromRaw('RBH_RETAIL', 'Wasif Tanwir');
    const rbhAnchor: EopRoleAnchorResolution = {
      found: true,
      portfolio: 'RETAIL',
      rbhId: '344',
      rbhName: 'Wasif Tanwir',
      region: 'North Region',
    };

    expect(() =>
      resolver.resolve({
        scope: rbhScope,
        requestedPortfolio: 'SME',
        requestedIds: {},
        anchor: rbhAnchor,
        entities: {},
      }),
    ).toThrow(ScopeForbiddenDomainException);

    expect(() =>
      resolver.resolve({
        scope: rbhScope,
        requestedPortfolio: null,
        requestedIds: { areaId: '543225' },
        anchor: rbhAnchor,
        entities: { area: AREA_543225 },
      }),
    ).toThrow(ScopeForbiddenDomainException);
  });

  it('throws 404 when a requested entity ID does not exist', () => {
    expect(() =>
      resolver.resolve({
        scope: geScope,
        requestedPortfolio: 'RETAIL',
        requestedIds: { rbhId: 'UNKNOWN_999' },
        anchor: geAnchor,
        entities: { rbh: null },
      }),
    ).toThrow(EntityNotFoundDomainException);
  });

  it('throws 422 on area_id in SME, parent-child mismatch, Retail/SME mixing, and non-branch IDs on Direct Sales', () => {
    // area_id on SME
    expect(() =>
      resolver.resolve({
        scope: geScope,
        requestedPortfolio: 'SME',
        requestedIds: { areaId: '543225' },
        anchor: geAnchor,
        entities: { area: AREA_543225 },
      }),
    ).toThrow(HierarchyChainMismatchException);

    // area_id belonging to 344 sent under rbh_id 343
    expect(() =>
      resolver.resolve({
        scope: geScope,
        requestedPortfolio: 'RETAIL',
        requestedIds: { rbhId: '343', areaId: '543228' },
        anchor: geAnchor,
        entities: { rbh: RBH_343, area: AREA_543228 },
      }),
    ).toThrow(HierarchyChainMismatchException);

    // Retail RBH mixed with SME Hub Manager on ALL
    expect(() =>
      resolver.resolve({
        scope: geScope,
        requestedPortfolio: 'ALL',
        requestedIds: { rbhId: '343', clusterId: 'H101' },
        anchor: geAnchor,
        entities: { rbh: RBH_343, cluster: CLUSTER_SME_H101 },
      }),
    ).toThrow(HierarchyChainMismatchException);

    // rbh_id on Direct Sales
    expect(() =>
      resolver.resolve({
        scope: geScope,
        requestedPortfolio: 'DIRECT_SALES',
        requestedIds: { rbhId: '343' },
        anchor: geAnchor,
        entities: { rbh: RBH_343 },
      }),
    ).toThrow(HierarchyChainMismatchException);
  });

  it('maps DIRECT_SALES filter dropdown level to SERVICE_CENTER with label RSM so Flutter binds branch_id', () => {
    const plan = resolver.resolve({
      scope: geScope,
      requestedPortfolio: 'DIRECT_SALES',
      requestedIds: {},
      anchor: geAnchor,
      entities: {},
    });

    expect(plan.listIdKey).toBe('branch_id');
    expect(plan.childrenHaveChildren).toBe(false);
    expect(plan.filterDropdownPlans).toHaveLength(1);
    expect(plan.filterDropdownPlans[0]).toMatchObject({
      level: 'SERVICE_CENTER',
      label: 'RSM',
      allLabel: 'All RSMs',
    });
  });

  it('handles BRANCH leaf scope cleanly with empty list and filters', () => {
    const branchScope = UserRoleScope.fromRaw('BRANCH', 'IBB - Clifton');
    const branchAnchor: EopRoleAnchorResolution = {
      found: true,
      portfolio: 'RETAIL',
      rbhId: '343',
      rbhName: 'Syed Shehryar Ali Zaidi',
      areaId: '543225',
      areaName: 'Karachi Area 1',
      areaHeadName: 'Soorat Khan',
      clusterId: '5432251',
      clusterName: 'Zeeshan Ali',
      branchId: 'B001',
      branchCode: 'B001',
      branchName: 'IBB - Clifton',
      region: 'South Region',
    };

    const plan = resolver.resolve({
      scope: branchScope,
      requestedPortfolio: null,
      requestedIds: {},
      anchor: branchAnchor,
      entities: { branch: BRANCH_B001 },
    });

    expect(plan.listIdKey).toBe('');
    expect(plan.childDropdownLevel).toBeNull();
    expect(plan.filterDropdownPlans).toEqual([]);
    expect(plan.openedNodeName).toBe('IBB - Clifton');
    expect(plan.openedNodeSubtitle).toBe('B001 · Karachi Area 1');
  });
});
