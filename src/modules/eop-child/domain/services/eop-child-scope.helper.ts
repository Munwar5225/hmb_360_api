import type { UserRoleScope } from '../../../../shared/domain/role-scope.vo';
import type { EopChildNote, EopChildSegment } from '../entities/eop-child.entities';

/** Unicode minus sign (U+2212) matching Flutter's `EopFormat.minus`. */
export const EOP_MINUS = '\u2212';

/** Typographic apostrophe (U+2019) matching Flutter's UI copy. */
export const EOP_APOSTROPHE = '\u2019';

export function isSmeOnlyScope(scope: UserRoleScope): boolean {
  return scope.role === 'RBH_SME' || scope.role === 'HUB_MANAGER';
}

export function isRetailOnlyScope(scope: UserRoleScope): boolean {
  return (
    scope.role === 'RBH_RETAIL' ||
    scope.role === 'AREA_HEAD' ||
    scope.role === 'CLUSTER_MANAGER'
  );
}

export function isBelowRbhScope(scope: UserRoleScope): boolean {
  return (
    scope.role === 'AREA_HEAD' ||
    scope.role === 'CLUSTER_MANAGER' ||
    scope.role === 'HUB_MANAGER' ||
    scope.role === 'BRANCH'
  );
}

export function scopeShareSuffix(scope: UserRoleScope): string {
  if (scope.isWholeBook || !scope.person) {
    return '';
  }
  return ` · ${scope.person}${EOP_APOSTROPHE}s share`;
}

export function segmentDisplayLabel(segment: EopChildSegment): 'Retail' | 'SME' {
  return segment === 'SME' ? 'SME' : 'Retail';
}

export function segmentHeadLabel(segment: EopChildSegment): 'RBH' | 'RBH-SME' {
  return segment === 'SME' ? 'RBH-SME' : 'RBH';
}

export function matchesRetailScope(
  scope: UserRoleScope,
  row: {
    readonly rbh?: string;
    readonly areaHead?: string;
    readonly clusterManager?: string;
    readonly branchName?: string;
  },
): boolean {
  if (scope.isWholeBook) {
    return true;
  }
  if (isSmeOnlyScope(scope)) {
    return false;
  }
  switch (scope.role) {
    case 'RBH_RETAIL':
      return (row.rbh ?? '') === scope.person;
    case 'AREA_HEAD':
      return (row.areaHead ?? '') === scope.person;
    case 'CLUSTER_MANAGER':
      return (row.clusterManager ?? '') === scope.person;
    case 'BRANCH':
      return (row.branchName ?? '') === scope.person;
    default:
      return false;
  }
}

export function matchesSmeScope(
  scope: UserRoleScope,
  row: {
    readonly rbhSme?: string;
    readonly hubManager?: string;
    readonly branchName?: string;
  },
): boolean {
  if (scope.isWholeBook) {
    return true;
  }
  if (isRetailOnlyScope(scope)) {
    return false;
  }
  switch (scope.role) {
    case 'RBH_SME':
      return (row.rbhSme ?? '') === scope.person;
    case 'HUB_MANAGER':
      return (row.hubManager ?? '') === scope.person;
    case 'BRANCH':
      return (row.branchName ?? '') === scope.person;
    default:
      return false;
  }
}

export function buildChildEmptyNote(reportName: string, scope: UserRoleScope): EopChildNote {
  if (scope.lockedPortfolio === 'SME') {
    return {
      title: `${reportName} carries Retail branches only.`,
      message: 'SME logins do not have Retail RBH rows in this report.',
    };
  }
  const person = scope.person || 'this login';
  return {
    title: `Nothing in ${reportName} falls under ${person}.`,
    message: 'None of the branches this login holds appears in the report.',
  };
}

export function orderedUnique(values: Iterable<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    if (raw.length > 0 && !seen.has(raw)) {
      seen.add(raw);
      out.push(raw);
    }
  }
  return out;
}

function groupDigits(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Matches Flutter `EopFormat.number`:
 * Whole numbers everywhere; a non-zero value with `|v| < 0.5` keeps 2 decimals.
 * Uses Unicode minus sign (U+2212) and never emits `−0`.
 */
export function formatEopNumber(value: number, decimals?: number): string {
  if (!Number.isFinite(value)) {
    return '0';
  }
  const dp = decimals !== undefined ? decimals : value !== 0 && Math.abs(value) < 0.5 ? 2 : 0;
  const absFixed = Math.abs(value).toFixed(dp);
  const roundsToZero = Number(absFixed) === 0;
  const [intPart = '0', decPart] = absFixed.split('.');
  const grouped = groupDigits(intPart);
  const body = dp === 0 || decPart === undefined ? grouped : `${grouped}.${decPart}`;
  const sign = value < 0 && !roundsToZero ? EOP_MINUS : '';
  return `${sign}${body}`;
}

export function formatEopCount(value: number): string {
  return formatEopNumber(value, 0);
}

export function formatEopPercent(value: number): string {
  if (!Number.isFinite(value)) {
    return '0.0%';
  }
  return `${value.toFixed(1)}%`;
}

export function normalizeId(value?: string): string {
  return typeof value === 'string' ? value.trim() : '';
}
