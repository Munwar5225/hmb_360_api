import { round2 } from '../../../../shared/domain/numeric.utils';
import type { UserRoleScope } from '../../../../shared/domain/role-scope.vo';
import {
  EntityNotFoundDomainException,
  HierarchyChainMismatchException,
  ScopeForbiddenDomainException,
} from '../../../../shared/errors/domain.exceptions';
import type {
  MovementColumnLabels,
  MovementDataset,
  MovementListItem,
  MovementResponse,
} from '../entities/eop-child.entities';
import {
  EOP_APOSTROPHE,
  buildChildEmptyNote,
  formatEopCount,
  formatEopNumber,
  isSmeOnlyScope,
  matchesRetailScope,
  normalizeId,
  orderedUnique,
  scopeShareSuffix,
} from './eop-child-scope.helper';

export interface MovementCalculateInput {
  readonly dataset: MovementDataset;
  readonly scope: UserRoleScope;
  readonly rbhId?: string;
  readonly areaId?: string;
  readonly managerId?: string;
}

function rowMtd(row: {
  readonly ftmCur: number | null;
  readonly ftmPrev: number | null;
}): number | null {
  if (row.ftmCur === null || row.ftmPrev === null) {
    return null;
  }
  return round2(row.ftmCur - row.ftmPrev);
}

export class MovementCalculatorDomainService {
  calculate(input: MovementCalculateInput): MovementResponse {
    const { dataset, scope } = input;
    const { meta } = dataset;

    const reqRbhId = normalizeId(input.rbhId);
    const reqAreaId = normalizeId(input.areaId);
    const reqManagerId = normalizeId(input.managerId);
    const hasExplicitDrillId = Boolean(reqRbhId || reqAreaId || reqManagerId);

    const title = (meta.title || 'CA Campaign Tracker').replace(/Campaing/gi, 'Campaign');
    const product = meta.product || 'Current Account';
    const segmentLabel = meta.segment || 'Retail';
    const unit = meta.unit || 'PKR Million';
    const baseline = meta.baselineLabel || '26-Aug-26';
    const curMonth = meta.currentMonth || 'Oct';
    const prevMonth = meta.previousMonth || 'Sep';
    const who = scopeShareSuffix(scope);
    const subtitle =
      `${product}, ${segmentLabel} · all values in ${unit}` +
      `${meta.displayDate ? ` · ${meta.displayDate}` : ''}${who}`;

    const columnLabels: MovementColumnLabels = {
      mtd: 'Δ MTD',
      sp_avg: `SP AVG ${baseline.toUpperCase()}`,
      ytd_avg: `YTD AVG ${curMonth.toUpperCase()}`,
      delta: 'Δ YTD',
    };

    const emptyResponse = (): MovementResponse => ({
      title,
      subtitle,
      unit,
      column_labels: columnLabels,
      empty_note: buildChildEmptyNote('The CA campaign tracker', scope),
      list: {
        heading: '',
        count_label: '',
        hint: '',
        id_key: '',
        items: [],
      },
    });

    if (isSmeOnlyScope(scope)) {
      if (hasExplicitDrillId) {
        throw new ScopeForbiddenDomainException(
          `Role ${scope.role} is restricted to SME and cannot access Retail Movement hierarchy.`,
        );
      }
      return emptyResponse();
    }

    const branches = dataset.branches.filter((b) =>
      matchesRetailScope(scope, {
        rbh: b.rbh,
        areaHead: b.areaHead,
        clusterManager: b.clusterManager,
        branchName: b.name,
      }),
    );

    const matchedClusterKeys = new Set(branches.map((b) => b.clusterKey));
    const clusters = dataset.clusters.filter((c) => {
      if (scope.isWholeBook) {
        return true;
      }
      if (scope.role === 'BRANCH') {
        return matchedClusterKeys.has(c.clusterKey);
      }
      return matchesRetailScope(scope, {
        rbh: c.rbh,
        areaHead: c.areaHead,
        clusterManager: c.clusterManager,
      });
    });

    const allRbhs = orderedUnique(dataset.clusters.map((c) => c.rbh));
    const scopedRbhs = orderedUnique(clusters.map((c) => c.rbh));

    if (scopedRbhs.length === 0 && !hasExplicitDrillId) {
      return emptyResponse();
    }

    // 1. Validate & resolve rbh_id
    let rbhId = reqRbhId;
    if (rbhId) {
      if (!allRbhs.includes(rbhId)) {
        throw new EntityNotFoundDomainException(`RBH "${rbhId}" was not found in Movement report.`);
      }
      if (!scopedRbhs.includes(rbhId)) {
        throw new ScopeForbiddenDomainException(`RBH "${rbhId}" is outside your authorized scope.`);
      }
    } else if (scope.eopStartDepth('RETAIL') >= 1 && scopedRbhs.length === 1) {
      rbhId = scopedRbhs[0] ?? '';
    }

    if (!rbhId && (reqAreaId || reqManagerId)) {
      throw new HierarchyChainMismatchException(
        'rbh_id is required when drilling into area_id or manager_id.',
      );
    }

    // ── Level 1: RBH list ──────────────────────────────────────────────────
    if (!rbhId) {
      const items: MovementListItem[] = scopedRbhs.map((rbh) => {
        const mine = clusters.filter((c) => c.rbh === rbh);
        const ahNames = orderedUnique(mine.map((c) => c.areaHead));
        let negAreas = 0;
        let totalDelta = 0;
        for (const ah of ahNames) {
          const acl = mine.filter((c) => c.areaHead === ah);
          const areaDelta = acl.reduce((sum, c) => sum + (c.changeVal ?? 0), 0);
          totalDelta += areaDelta;
          if (areaDelta < 0) {
            negAreas += 1;
          }
        }
        const negClusters = mine.filter((c) => (c.changeVal ?? 0) < 0).length;
        return {
          id: rbh,
          name: rbh,
          has_children: true,
          counts: [
            { label: 'Negative Areas', text: `${negAreas} out of ${ahNames.length}` },
            { label: 'Negative Clusters', text: `${negClusters} out of ${mine.length}` },
          ],
          delta: round2(totalDelta),
        };
      });

      return {
        title,
        subtitle,
        unit,
        column_labels: columnLabels,
        list: {
          heading: 'BY RBH · RETAIL',
          count_label: `${formatEopCount(items.length)} heads`,
          hint: `Δ YTD average vs ${baseline} · tap an RBH to view Area Heads`,
          id_key: 'rbh_id',
          items,
        },
      };
    }

    const allHeadClusters = dataset.clusters.filter((c) => c.rbh === rbhId);
    const headClusters = clusters.filter((c) => c.rbh === rbhId);
    const allAhNames = orderedUnique(dataset.clusters.map((c) => c.areaHead));
    const headAhNames = orderedUnique(allHeadClusters.map((c) => c.areaHead));
    const scopedAhNames = orderedUnique(headClusters.map((c) => c.areaHead));

    // 2. Validate & resolve area_id
    let areaId = reqAreaId;
    if (areaId) {
      if (!allAhNames.includes(areaId)) {
        throw new EntityNotFoundDomainException(
          `Area Head "${areaId}" was not found in Movement report.`,
        );
      }
      if (!headAhNames.includes(areaId)) {
        throw new HierarchyChainMismatchException(
          `Area Head "${areaId}" does not belong under RBH "${rbhId}".`,
        );
      }
      if (!scopedAhNames.includes(areaId)) {
        throw new ScopeForbiddenDomainException(
          `Area Head "${areaId}" is outside your authorized scope.`,
        );
      }
    } else if (scope.eopStartDepth('RETAIL') >= 2 && scopedAhNames.length === 1) {
      areaId = scopedAhNames[0] ?? '';
    }

    if (!areaId && reqManagerId) {
      throw new HierarchyChainMismatchException(
        'area_id is required when drilling into manager_id.',
      );
    }

    // ── Level 2: Area Heads under RBH ──────────────────────────────────────
    if (!areaId) {
      let negAreas = 0;
      let headDelta = 0;
      const areaItems: MovementListItem[] = scopedAhNames.map((ah) => {
        const cl = headClusters.filter((c) => c.areaHead === ah);
        let delta = 0;
        let mtd = 0;
        let anyMtd = false;
        for (const c of cl) {
          delta += c.changeVal ?? 0;
          const m = rowMtd(c);
          if (m !== null) {
            mtd += m;
            anyMtd = true;
          }
        }
        headDelta += delta;
        if (delta < 0) {
          negAreas += 1;
        }
        const areaName = cl.find((c) => c.area.length > 0)?.area ?? '';
        return {
          id: ah,
          name: ah,
          subtitle: `${areaName ? `${areaName} · ` : ''}${formatEopCount(cl.length)} clusters`,
          has_children: true,
          mtd: anyMtd ? round2(mtd) : null,
          delta: round2(delta),
        };
      });

      const negClusters = headClusters.filter((c) => (c.changeVal ?? 0) < 0).length;

      return {
        title,
        subtitle,
        context_pill: `Retail · ${rbhId} · RBH YTD Movement${who}`,
        unit,
        column_labels: columnLabels,
        summary: {
          style: 'head',
          kicker: 'RETAIL · REGIONAL BUSINESS HEAD',
          title: rbhId,
          subtitle: `Δ YTD average vs ${baseline} · PKR Mn`,
          delta: round2(headDelta),
          counts: [
            { label: 'Negative Areas', text: `${negAreas} out of ${scopedAhNames.length}` },
            { label: 'Negative Clusters', text: `${negClusters} out of ${headClusters.length}` },
          ],
        },
        list: {
          heading: `BY AREA HEAD · ${rbhId.toUpperCase()}`,
          count_label: `${formatEopCount(areaItems.length)} area heads`,
          hint: `Δ YTD vs ${baseline} · Δ MTD is ${curMonth} vs ${prevMonth} monthly average · tap an Area Head to view Cluster Managers`,
          id_key: 'area_id',
          items: areaItems,
        },
      };
    }

    const allAreaClusters = allHeadClusters.filter((c) => c.areaHead === areaId);
    const areaClusters = headClusters.filter((c) => c.areaHead === areaId);
    const allClusterKeys = new Set(dataset.clusters.map((c) => c.clusterKey));
    const areaClusterKeys = new Set(allAreaClusters.map((c) => c.clusterKey));
    const scopedClusterKeys = new Set(areaClusters.map((c) => c.clusterKey));

    // 3. Validate & resolve manager_id
    let managerId = reqManagerId;
    if (managerId) {
      if (!allClusterKeys.has(managerId)) {
        throw new EntityNotFoundDomainException(
          `Cluster Manager "${managerId}" was not found in Movement report.`,
        );
      }
      if (!areaClusterKeys.has(managerId)) {
        throw new HierarchyChainMismatchException(
          `Cluster "${managerId}" does not belong under Area Head "${areaId}" and RBH "${rbhId}".`,
        );
      }
      if (!scopedClusterKeys.has(managerId)) {
        throw new ScopeForbiddenDomainException(
          `Cluster "${managerId}" is outside your authorized scope.`,
        );
      }
    } else if (scope.eopStartDepth('RETAIL') >= 3 && areaClusters.length === 1) {
      managerId = areaClusters[0]?.clusterKey ?? '';
    }

    // ── Level 3: Cluster Managers under Area Head ──────────────────────────
    if (!managerId) {
      let areaDelta = 0;
      let areaMtd = 0;
      let anyMtd = false;
      const clusterItems: MovementListItem[] = areaClusters.map((c) => {
        const d = c.changeVal ?? 0;
        const m = rowMtd(c);
        areaDelta += d;
        if (m !== null) {
          areaMtd += m;
          anyMtd = true;
        }
        const cm = c.clusterManager;
        const cb = c.clusterBranch;
        const label = cm.length > 0 ? cm : cb;
        const tipLines: string[] = [];
        if (cm) tipLines.push(`Cluster Manager: ${cm}`);
        tipLines.push(`Cluster Branch: ${cb}`);
        if (areaId) tipLines.push(`Area Head: ${areaId}`);
        if (c.area) tipLines.push(`Area: ${c.area}`);

        return {
          id: c.clusterKey,
          name: label,
          subtitle: cb,
          has_children: true,
          tip: tipLines.join('\n'),
          mtd: m,
          delta: round2(d),
        };
      });

      const areaName = areaClusters.find((c) => c.area.length > 0)?.area ?? '';

      return {
        title,
        subtitle,
        context_pill: `Retail · ${rbhId} · ${areaId}${who}`,
        unit,
        column_labels: columnLabels,
        summary: {
          style: 'area',
          kicker: 'RETAIL · AREA HEAD',
          title: areaId,
          ...(areaName
            ? { subtitle: `${areaName} · ${formatEopCount(clusterItems.length)} clusters` }
            : {}),
          mtd: anyMtd ? round2(areaMtd) : null,
          delta: round2(areaDelta),
        },
        list: {
          heading: `BY CLUSTER MANAGER · ${areaId.toUpperCase()}`,
          count_label: `${formatEopCount(clusterItems.length)} clusters`,
          hint: 'Tap a Cluster Manager to view Service Centers',
          id_key: 'manager_id',
          items: clusterItems,
        },
      };
    }

    // ── Level 4: Service Centers under Cluster ─────────────────────────────
    const pickedCluster = areaClusters.find((c) => c.clusterKey === managerId) ?? areaClusters[0];
    const cm = pickedCluster?.clusterManager ?? '';
    const cb = pickedCluster?.clusterBranch ?? '';
    const cmLabel = cm.length > 0 ? cm : cb || managerId;

    const rows = branches.filter((b) => b.clusterKey === managerId);

    let sumSp = 0;
    let sumYtd = 0;
    let sumDelta = 0;
    let sumMtd = 0;

    const items: MovementListItem[] = rows.map((b) => {
      const m = rowMtd(b);
      sumSp += b.spAvg ?? 0;
      sumYtd += b.ytdAvg ?? 0;
      sumDelta += b.changeVal ?? 0;
      sumMtd += m ?? 0;

      const tipLines: string[] = [];
      if (b.area) tipLines.push(`Area: ${b.area}`);
      if (areaId) tipLines.push(`Area Head: ${areaId}`);
      if (cm) tipLines.push(`Cluster Manager: ${cm}`);
      if (rbhId) tipLines.push(`RBH: ${rbhId}`);
      if (b.stream) tipLines.push(b.stream);
      const tip = tipLines.join('\n');

      return {
        id: b.branchKey,
        name: b.name,
        ...(b.stream ? { subtitle: b.stream } : {}),
        has_children: false,
        ...(tip ? { tip } : {}),
        mtd: m,
        sp_avg: b.spAvg,
        ytd_avg: b.ytdAvg,
        delta: b.changeVal,
      };
    });

    const said = pickedCluster?.changeVal ?? null;
    const partial = scope.role === 'BRANCH' || meta.partialClusters;
    const showMismatch =
      rows.length > 0 && !partial && said !== null && Math.abs(sumDelta - said) > 0.05;
    const unitWord = rows.length === 1 ? 'branch' : 'branches';

    return {
      title,
      subtitle,
      context_pill: `Retail · ${rbhId} · ${areaId} · ${cmLabel}${who}`,
      unit,
      column_labels: columnLabels,
      ...(rows.length > 0
        ? {
            summary: {
              style: 'leaf_total' as const,
              title: `Total · ${formatEopCount(rows.length)} ${unitWord}`,
              mtd: round2(sumMtd),
              sp_avg: round2(sumSp),
              ytd_avg: round2(sumYtd),
              delta: round2(sumDelta),
            },
          }
        : {}),
      ...(showMismatch && said !== null
        ? {
            notice: {
              title: '',
              message:
                `These branches come to ${formatEopNumber(sumDelta)}, while the cluster line reads ${formatEopNumber(said)}. ` +
                `The workbook${EOP_APOSTROPHE}s cluster sheet and branch sheet put a branch in different clusters here; area and RBH totals tie exactly.`,
            },
          }
        : {}),
      list: {
        heading: `BY SERVICE CENTER · ${cmLabel.toUpperCase()}`,
        count_label: `${formatEopCount(rows.length)} ${unitWord}`,
        hint: `${cb} · tracker${EOP_APOSTROPHE}s own Service Center sheet · Δ MTD from live FTM Avg columns`,
        id_key: '',
        items,
      },
    };
  }
}
