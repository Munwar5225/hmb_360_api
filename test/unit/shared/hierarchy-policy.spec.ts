import { describe, expect, it } from 'vitest';
import {
  EOP_COLUMN_PLAN,
  HierarchyPolicy,
  assertValidIsoDate,
  effectiveStream,
  streamToDisplayLabel,
  visibleEopChildReportsForPortfolio,
} from '../../../src/shared/domain/hierarchy-policy';
import {
  HierarchyChainMismatchException,
  ValidationDomainException,
} from '../../../src/shared/errors/domain.exceptions';

describe('HierarchyPolicy & Shared Domain Helpers', () => {
  it('enforces strict Retail (4 levels) vs SME (3 levels) vs Diplomatic/DS (1 level) EOP chains', () => {
    expect(HierarchyPolicy.getEopChain('RETAIL').map((s) => s.idKey)).toEqual([
      'rbh_id',
      'area_id',
      'cluster_id',
      'branch_id',
    ]);
    expect(HierarchyPolicy.getEopChain('SME').map((s) => s.idKey)).toEqual([
      'rbh_id',
      'cluster_id',
      'branch_id',
    ]);
    expect(HierarchyPolicy.getEopChain('ALL', 'SME').map((s) => s.level)).toEqual([
      'RBH',
      'HUB_MANAGER',
      'SERVICE_CENTER',
    ]);
    expect(HierarchyPolicy.getEopChain('ALL', 'RETAIL').map((s) => s.level)).toEqual([
      'RBH',
      'AREA_HEAD',
      'CLUSTER_MANAGER',
      'SERVICE_CENTER',
    ]);
    expect(HierarchyPolicy.getEopChain('DIPLOMATIC').map((s) => s.idKey)).toEqual(['branch_id']);
    expect(HierarchyPolicy.getEopChain('DIRECT_SALES').map((s) => s.idKey)).toEqual(['branch_id']);
  });

  it('rejects area_id on SME and rbh_id/area_id/cluster_id on DIPLOMATIC with 422', () => {
    const smeChain = HierarchyPolicy.getEopChain('SME');
    expect(() =>
      HierarchyPolicy.validateDrillKeys(
        smeChain,
        { rbh_id: 'SME1', area_id: 'A1' },
        { chainName: 'SME' },
      ),
    ).toThrow(HierarchyChainMismatchException);

    const diploChain = HierarchyPolicy.getEopChain('DIPLOMATIC');
    expect(() =>
      HierarchyPolicy.validateDrillKeys(diploChain, { rbh_id: '343' }, { chainName: 'DIPLOMATIC' }),
    ).toThrow(HierarchyChainMismatchException);
  });

  it('resolves deepestKey, nextChildLevel, and visibleFilterLevels respecting startDepth', () => {
    const retailChain = HierarchyPolicy.getEopChain('RETAIL');

    const rootResult = HierarchyPolicy.validateDrillKeys(retailChain, {}, { startDepth: 0 });
    expect(rootResult.deepestKey).toBeNull();
    expect(rootResult.nextChildLevel?.idKey).toBe('rbh_id');
    expect(rootResult.visibleFilterLevels).toHaveLength(4);

    const rbhScopedResult = HierarchyPolicy.validateDrillKeys(retailChain, {}, { startDepth: 1 });
    expect(rbhScopedResult.nextChildLevel?.idKey).toBe('area_id');
    expect(rbhScopedResult.visibleFilterLevels.map((l) => l.level)).toEqual([
      'AREA_HEAD',
      'CLUSTER_MANAGER',
      'SERVICE_CENTER',
    ]);

    const leafResult = HierarchyPolicy.validateDrillKeys(
      retailChain,
      { rbh_id: '343', area_id: '543225', cluster_id: 'C1', branch_id: 'B001' },
      { startDepth: 0 },
    );
    expect(leafResult.deepestKey).toBe('branch_id');
    expect(leafResult.nextChildLevel).toBeNull();
  });

  it('detects mismatched parent-child ancestor pairs with 422', () => {
    expect(() =>
      HierarchyPolicy.assertAncestorConsistency([
        {
          childLabel: 'Area Head',
          childId: '543225',
          parentLabel: 'RBH',
          expectedParentId: '343',
          actualParentId: '343',
        },
      ]),
    ).not.toThrow();

    expect(() =>
      HierarchyPolicy.assertAncestorConsistency([
        {
          childLabel: 'Area Head',
          childId: '543225',
          parentLabel: 'RBH',
          expectedParentId: '343',
          actualParentId: '344',
        },
      ]),
    ).toThrow(HierarchyChainMismatchException);
  });

  it('validates ISO dates strictly and rejects impossible calendar dates with 400', () => {
    expect(assertValidIsoDate('2026-09-22')).toBe('2026-09-22');
    expect(assertValidIsoDate(' 2024-02-29 ')).toBe('2024-02-29');

    expect(() => assertValidIsoDate('22-09-2026')).toThrow(ValidationDomainException);
    expect(() => assertValidIsoDate('2026-02-30')).toThrow(ValidationDomainException);
    expect(() => assertValidIsoDate('2026-13-01')).toThrow(ValidationDomainException);
  });

  it('normalizes streams, child-report visibility, and canonical 20 EOP columns', () => {
    expect(streamToDisplayLabel('CONVENTIONAL')).toBe('Conventional Banking');
    expect(streamToDisplayLabel('Islamic Banking')).toBe('Islamic Banking');
    expect(streamToDisplayLabel('BOTH')).toBe('');

    expect(effectiveStream('DIRECT_SALES', 'ISLAMIC')).toBe('BOTH');
    expect(effectiveStream('RETAIL', 'ISLAMIC')).toBe('ISLAMIC');

    expect(visibleEopChildReportsForPortfolio('ALL')).toEqual([
      'movement',
      'flows',
      'week_on_week',
      'behind_base',
    ]);
    expect(visibleEopChildReportsForPortfolio('RETAIL')).toEqual([
      'movement',
      'flows',
      'week_on_week',
      'behind_base',
    ]);
    expect(visibleEopChildReportsForPortfolio('SME')).toEqual(['flows', 'behind_base']);
    expect(visibleEopChildReportsForPortfolio('DIPLOMATIC')).toEqual([]);
    expect(visibleEopChildReportsForPortfolio('DIRECT_SALES')).toEqual([]);

    expect(EOP_COLUMN_PLAN.sheetKeys).toHaveLength(20);
  });
});
