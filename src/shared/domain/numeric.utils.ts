export interface PerBranchMetrics {
  readonly branch_count: number;
  readonly current: number;
  readonly base: number;
  readonly base_label: string;
  readonly step: number;
  readonly growth_pct: number;
}

export function safeNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return fallback;
}

export function roundTo(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const factor = 10 ** decimals;
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function round1(value: number): number {
  return roundTo(value, 1);
}

export function round2(value: number): number {
  return roundTo(value, 2);
}

/**
 * Deterministic 2-decimal percentage helper matching Flutter's
 * `(num / denom * 10000).round() / 100` (0 when denominator is 0).
 */
export function roundPct(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return 0;
  }
  const rounded = Math.round((numerator / denominator) * 10000) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function safeDivide(numerator: number, denominator: number, decimals = 2): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return 0;
  }
  return roundTo(numerator / denominator, decimals);
}

export function computeVariance(current: number, target: number): number {
  return round2(current - target);
}

export function safeAchievementPct(actual: number, target: number, decimals = 2): number {
  if (!Number.isFinite(actual) || !Number.isFinite(target) || target === 0) {
    return 0;
  }
  return roundTo((actual / target) * 100, decimals);
}

export function safeGrowthPct(delta: number, base: number, decimals = 2): number | undefined {
  if (!Number.isFinite(delta) || !Number.isFinite(base) || base === 0) {
    return undefined;
  }
  return roundTo((delta / Math.abs(base)) * 100, decimals);
}

export function safeSharePct(part: number, total: number, decimals = 2): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total === 0) {
    return 0;
  }
  return roundTo((part / total) * 100, decimals);
}

export function computePerBranch(params: {
  readonly currentTotal: number;
  readonly baseTotal: number;
  readonly branchCount: number;
  readonly baseLabel: string;
}): PerBranchMetrics | undefined {
  if (!Number.isFinite(params.branchCount) || params.branchCount <= 0) {
    return undefined;
  }
  const current = round2(params.currentTotal / params.branchCount);
  const base = round2(params.baseTotal / params.branchCount);
  const step = round2(current - base);
  const growthPct = base === 0 ? 0 : round2((step / Math.abs(base)) * 100);
  return {
    branch_count: Math.round(params.branchCount),
    current,
    base,
    base_label: params.baseLabel,
    step,
    growth_pct: growthPct,
  };
}

export function formatWholeCount(value: number): string {
  const whole = Math.round(Number.isFinite(value) ? value : 0);
  const absText = Math.abs(whole)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return whole < 0 ? `-${absText}` : absText;
}

export function compareCodeUnits(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}
