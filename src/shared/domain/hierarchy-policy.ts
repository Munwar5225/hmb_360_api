import {
  HierarchyChainMismatchException,
  ValidationDomainException,
} from '../errors/domain.exceptions';

export const EOP_PORTFOLIOS = [
  'ALL',
  'RETAIL',
  'SME',
  'DIPLOMATIC',
  'DIRECT_SALES',
] as const;
export type EopPortfolio = (typeof EOP_PORTFOLIOS)[number];
export type SharedPortfolio = EopPortfolio;

export const BANKING_STREAMS = ['BOTH', 'CONVENTIONAL', 'ISLAMIC'] as const;
export type BankingStream = (typeof BANKING_STREAMS)[number];

export const EOP_ACCOUNT_TYPES = ['CA', 'SA', 'HCS', 'TD', 'CASA', 'TOTAL'] as const;
export type EopAccountType = (typeof EOP_ACCOUNT_TYPES)[number];

export type EopChildReportType = 'movement' | 'flows' | 'week_on_week' | 'behind_base';
export type ChildSegment = 'RETAIL' | 'SME';

export const EOP_COLUMN_PLAN = {
  sheetKeys: [
    'dec25',
    'mar26',
    'jun26',
    'mstart',
    'lwd',
    'cur',
    'target',
    'odc',
    'mtd',
    'ytd',
    'variance',
    'spDec',
    'spAug',
    'ftmSep',
    'ftmOct',
    'ytdSep',
    'ytdOct',
    'mtdAvg',
    'ytdAvg',
    'ytdAugAvg',
  ] as const,
} as const;

export type HierarchyLevelCode =
  | 'RBH'
  | 'AREA_HEAD'
  | 'CLUSTER_MANAGER'
  | 'HUB_MANAGER'
  | 'SERVICE_CENTER'
  | 'RSM'
  | 'RO';

export type HierarchyIdKey =
  | 'rbh_id'
  | 'area_id'
  | 'cluster_id'
  | 'branch_id'
  | 'rsm_id'
  | 'ro_id';

export interface HierarchyLevelSpec {
  readonly level: HierarchyLevelCode;
  readonly idKey: HierarchyIdKey;
  readonly label: string;
  readonly allLabel: string;
  readonly isLeaf: boolean;
}

export interface AncestorConsistencyPair {
  readonly childLabel: string;
  readonly childId: string;
  readonly parentLabel: string;
  readonly expectedParentId: string;
  readonly actualParentId: string;
}

export interface DrillKeyValidationResult {
  readonly deepestIndex: number;
  readonly deepestKey: HierarchyIdKey | null;
  readonly nextChildLevel: HierarchyLevelSpec | null;
  readonly visibleFilterLevels: readonly HierarchyLevelSpec[];
}

export function streamToDisplayLabel(stream: string): string {
  switch (stream.toUpperCase()) {
    case 'CONVENTIONAL':
    case 'CONVENTIONAL BANKING':
      return 'Conventional Banking';
    case 'ISLAMIC':
    case 'ISLAMIC BANKING':
      return 'Islamic Banking';
    default:
      return '';
  }
}

export function effectiveStream(portfolio: EopPortfolio, stream: BankingStream): BankingStream {
  return portfolio === 'DIRECT_SALES' ? 'BOTH' : stream;
}

export function visibleEopChildReportsForPortfolio(
  portfolio: EopPortfolio,
): readonly EopChildReportType[] {
  switch (portfolio) {
    case 'ALL':
    case 'RETAIL':
      return ['movement', 'flows', 'week_on_week', 'behind_base'];
    case 'SME':
      return ['flows', 'behind_base'];
    case 'DIPLOMATIC':
    case 'DIRECT_SALES':
      return [];
  }
}

export function assertValidIsoDate(raw: string, fieldName = 'as_of_date'): string {
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new ValidationDomainException(`Invalid ${fieldName} format. Expected YYYY-MM-DD.`, {
      field: fieldName,
      value: raw,
    });
  }
  const [yStr, mStr, dStr] = trimmed.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new ValidationDomainException(`Invalid calendar date for ${fieldName}: "${raw}".`, {
      field: fieldName,
      value: raw,
    });
  }
  return trimmed;
}

const RETAIL_EOP_CHAIN: readonly HierarchyLevelSpec[] = [
  { level: 'RBH', idKey: 'rbh_id', label: 'RBH', allLabel: 'All RBHs', isLeaf: false },
  {
    level: 'AREA_HEAD',
    idKey: 'area_id',
    label: 'Area Head',
    allLabel: 'All Area Heads',
    isLeaf: false,
  },
  {
    level: 'CLUSTER_MANAGER',
    idKey: 'cluster_id',
    label: 'Cluster Manager',
    allLabel: 'All Cluster Managers',
    isLeaf: false,
  },
  {
    level: 'SERVICE_CENTER',
    idKey: 'branch_id',
    label: 'Service Center',
    allLabel: 'All Service Centers',
    isLeaf: true,
  },
];

const SME_EOP_CHAIN: readonly HierarchyLevelSpec[] = [
  { level: 'RBH', idKey: 'rbh_id', label: 'RBH', allLabel: 'All RBHs', isLeaf: false },
  {
    level: 'HUB_MANAGER',
    idKey: 'cluster_id',
    label: 'Hub Manager',
    allLabel: 'All Hub Managers',
    isLeaf: false,
  },
  {
    level: 'SERVICE_CENTER',
    idKey: 'branch_id',
    label: 'Service Center',
    allLabel: 'All Service Centers',
    isLeaf: true,
  },
];

const FLAT_EOP_CHAIN: readonly HierarchyLevelSpec[] = [
  {
    level: 'SERVICE_CENTER',
    idKey: 'branch_id',
    label: 'Service Center',
    allLabel: 'All Service Centers',
    isLeaf: true,
  },
];

export class HierarchyPolicy {
  static getEopChain(
    portfolio: EopPortfolio,
    resolvedSegment?: ChildSegment | null,
  ): readonly HierarchyLevelSpec[] {
    if (portfolio === 'SME' || (portfolio === 'ALL' && resolvedSegment === 'SME')) {
      return SME_EOP_CHAIN;
    }
    if (portfolio === 'DIPLOMATIC' || portfolio === 'DIRECT_SALES') {
      return FLAT_EOP_CHAIN;
    }
    return RETAIL_EOP_CHAIN;
  }

  static validateDrillKeys(
    chain: readonly HierarchyLevelSpec[],
    ids: Partial<Record<HierarchyIdKey, string | undefined>>,
    options?: { readonly startDepth?: number; readonly chainName?: string },
  ): DrillKeyValidationResult {
    const allowedKeys = new Set(chain.map((spec) => spec.idKey));
    for (const [key, val] of Object.entries(ids)) {
      if (val && !allowedKeys.has(key as HierarchyIdKey)) {
        throw new HierarchyChainMismatchException(
          `${key} is not valid for the ${options?.chainName ?? 'selected'} chain.`,
          { invalid_key: key, chain: options?.chainName ?? 'unknown' },
        );
      }
    }

    let deepestIndex = -1;
    let deepestKey: HierarchyIdKey | null = null;
    for (let i = 0; i < chain.length; i += 1) {
      const spec = chain[i];
      if (!spec) continue;
      if (ids[spec.idKey]) {
        deepestIndex = i;
        deepestKey = spec.idKey;
      }
    }

    const startDepth = Math.max(0, Math.min(options?.startDepth ?? 0, chain.length - 1));
    const effectiveDepth = Math.max(deepestIndex, startDepth - 1);
    const nextChildLevel =
      effectiveDepth + 1 < chain.length ? (chain[effectiveDepth + 1] ?? null) : null;
    const visibleFilterLevels = chain.slice(startDepth);

    return {
      deepestIndex,
      deepestKey,
      nextChildLevel,
      visibleFilterLevels,
    };
  }

  static assertAncestorConsistency(pairs: readonly AncestorConsistencyPair[]): void {
    for (const pair of pairs) {
      const expected = pair.expectedParentId.trim().toLowerCase();
      const actual = pair.actualParentId.trim().toLowerCase();
      if (expected.length > 0 && actual.length > 0 && expected !== actual) {
        throw new HierarchyChainMismatchException(
          `${pair.childLabel} "${pair.childId}" does not belong under ${pair.parentLabel} "${pair.expectedParentId}".`,
          {
            child_label: pair.childLabel,
            child_id: pair.childId,
            parent_label: pair.parentLabel,
            expected_parent_id: pair.expectedParentId,
            actual_parent_id: pair.actualParentId,
          },
        );
      }
    }
  }
}
