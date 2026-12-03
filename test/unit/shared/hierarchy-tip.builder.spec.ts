import { describe, expect, it } from 'vitest';
import {
  buildBranchHierarchyTip,
  buildHierarchyTip,
} from '../../../src/shared/domain/hierarchy-tip.builder';

describe('hierarchy-tip.builder', () => {
  it('formats Retail branch tips in exact Flutter eopHierarchyTip (whose) order', () => {
    const tip = buildBranchHierarchyTip({
      area: 'Karachi Area 1',
      areaHead: 'Soorat Khan',
      clusterManager: 'Zeeshan Ali',
      rbh: 'Syed Shehryar Ali Zaidi',
      stream: 'Conventional Banking',
    });

    expect(tip).toBe(
      [
        'Area: Karachi Area 1',
        'Area Head: Soorat Khan',
        'Cluster Manager: Zeeshan Ali',
        'RBH: Syed Shehryar Ali Zaidi',
        'Conventional Banking',
      ].join('\n'),
    );
  });

  it('formats SME branch tips using Hub Manager and rbhSme fallback while omitting blank fields', () => {
    const tip = buildHierarchyTip({
      area: '  Lahore SME Hub  ',
      areaHead: '   ',
      clusterManager: null,
      hubManager: 'Tariq Mehmood',
      rbh: '',
      rbhSme: 'Nouman Mughal',
      stream: 'Islamic Banking',
    });

    expect(tip).toBe(
      [
        'Area: Lahore SME Hub',
        'Hub Manager: Tariq Mehmood',
        'RBH: Nouman Mughal',
        'Islamic Banking',
      ].join('\n'),
    );
  });

  it('returns an empty string when all fields are missing or whitespace', () => {
    expect(
      buildBranchHierarchyTip({
        area: '',
        areaHead: null,
        clusterManager: '   ',
        hubManager: undefined,
        rbh: null,
        stream: '',
      }),
    ).toBe('');
  });
});
