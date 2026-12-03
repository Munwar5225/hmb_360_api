export interface HierarchyTipInput {
  readonly area?: string | null;
  readonly areaHead?: string | null;
  readonly clusterManager?: string | null;
  readonly hubManager?: string | null;
  readonly rbh?: string | null;
  readonly rbhSme?: string | null;
  readonly stream?: string | null;
}

function nonEmpty(value?: string | null): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Exact multi-line tip builder matching Flutter's `eopHierarchyTip`:
 * Area → Area Head → Cluster Manager → Hub Manager → RBH → stream chip.
 * Blank fields are omitted.
 */
export function buildBranchHierarchyTip(input: HierarchyTipInput): string {
  const lines: string[] = [];

  const area = nonEmpty(input.area);
  if (area) lines.push(`Area: ${area}`);

  const areaHead = nonEmpty(input.areaHead);
  if (areaHead) lines.push(`Area Head: ${areaHead}`);

  const clusterManager = nonEmpty(input.clusterManager);
  if (clusterManager) lines.push(`Cluster Manager: ${clusterManager}`);

  const hubManager = nonEmpty(input.hubManager);
  if (hubManager) lines.push(`Hub Manager: ${hubManager}`);

  const rbh = nonEmpty(input.rbh) ?? nonEmpty(input.rbhSme);
  if (rbh) lines.push(`RBH: ${rbh}`);

  const stream = nonEmpty(input.stream);
  if (stream) lines.push(stream);

  return lines.join('\n');
}

export const buildHierarchyTip = buildBranchHierarchyTip;
