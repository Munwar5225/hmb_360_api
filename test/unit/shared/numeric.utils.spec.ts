import { describe, expect, it } from 'vitest';
import {
  compareCodeUnits,
  computePerBranch,
  computeVariance,
  formatWholeCount,
  round1,
  round2,
  roundPct,
  roundTo,
  safeAchievementPct,
  safeDivide,
  safeGrowthPct,
  safeNumber,
  safeSharePct,
} from '../../../src/shared/domain/numeric.utils';

describe('numeric.utils', () => {
  it('parses safeNumber and normalizes non-finite and negative-zero values', () => {
    expect(safeNumber(42.5)).toBe(42.5);
    expect(safeNumber(' 12.34 ')).toBe(12.34);
    expect(safeNumber(Number.NaN, 7)).toBe(7);
    expect(safeNumber(Number.POSITIVE_INFINITY, 0)).toBe(0);
    expect(safeNumber('not-a-number', -1)).toBe(-1);

    expect(Object.is(roundTo(-0.0001, 2), 0)).toBe(true);
    expect(round1(12.36)).toBe(12.4);
    expect(round2(1.005)).toBe(1.01);
  });

  it('guards zero denominators across achievement, growth, share, and division helpers', () => {
    expect(safeAchievementPct(100, 0)).toBe(0);
    expect(safeAchievementPct(415320.22, 458754.75)).toBe(90.53);

    expect(safeGrowthPct(50, 0)).toBeUndefined();
    expect(safeGrowthPct(670.56, 414649.66)).toBe(0.16);
    expect(safeGrowthPct(-10, -200)).toBe(-5);

    expect(safeSharePct(10, 0)).toBe(0);
    expect(safeSharePct(181663.68, 415320.22)).toBe(43.74);

    expect(roundPct(589, 852)).toBe(69.13);
    expect(roundPct(10, 0)).toBe(0);

    expect(safeDivide(10, 0)).toBe(0);
    expect(safeDivide(10, 4)).toBe(2.5);
  });

  it('computes variance and EOP per-branch averages matching eop_summary_api.md', () => {
    expect(computeVariance(415320.22, 458754.75)).toBe(-43434.53);

    expect(
      computePerBranch({
        currentTotal: 1000,
        baseTotal: 900,
        branchCount: 0,
        baseLabel: 'Dec-25',
      }),
    ).toBeUndefined();

    expect(
      computePerBranch({
        currentTotal: 415320.22,
        baseTotal: 362725.64,
        branchCount: 108,
        baseLabel: 'Dec-25',
      }),
    ).toEqual({
      branch_count: 108,
      current: 3845.56,
      base: 3358.57,
      base_label: 'Dec-25',
      step: 486.99,
      growth_pct: 14.5,
    });
  });

  it('formats whole counts and compares strings deterministically by code unit', () => {
    expect(formatWholeCount(12480)).toBe('12,480');
    expect(formatWholeCount(-1020)).toBe('-1,020');
    expect(formatWholeCount(Number.NaN)).toBe('0');

    expect(compareCodeUnits('Alpha', 'Beta')).toBe(-1);
    expect(compareCodeUnits('Beta', 'Alpha')).toBe(1);
    expect(compareCodeUnits('Same', 'Same')).toBe(0);
  });
});
