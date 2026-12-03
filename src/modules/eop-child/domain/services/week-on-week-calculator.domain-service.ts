import { round2 } from '../../../../shared/domain/numeric.utils';
import type { UserRoleScope } from '../../../../shared/domain/role-scope.vo';
import {
  EntityNotFoundDomainException,
  HierarchyChainMismatchException,
  ScopeForbiddenDomainException,
} from '../../../../shared/errors/domain.exceptions';
import type {
  WowBranchRecord,
  WowColumnLabels,
  WowDataset,
  WowListItem,
  WowResponse,
  WowValues,
} from '../entities/eop-child.entities';
import {
  buildChildEmptyNote,
  formatEopCount,
  isSmeOnlyScope,
  matchesRetailScope,
  normalizeId,
  orderedUnique,
  scopeShareSuffix,
} from './eop-child-scope.helper';

export interface WowCalculateInput {
  readonly dataset: WowDataset;
  readonly scope: UserRoleScope;
  readonly rbhId?: string;
  readonly areaId?: string;
  readonly managerId?: string;
}

interface WowRollup {
  readonly n: number;
  readonly on: number;
  readonly off: number;
  readonly values: WowValues;
}

function addNullable(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return a + b;
}

function wowRollup(rows: readonly WowBranchRecord[]): WowRollup {
  let n = 0;
  let on = 0;
  let sp: number | null = null;
  let today: number | null = null;
  let wtd: number | null = null;
  let commitment: number | null = null;
  let commVar: number | null = null;

  for (const b of rows) {
    n += 1;
    if ((b.commVar ?? -1) >= 0) {
      on += 1;
    }
    sp = addNullable(sp, b.sp);
    today = addNullable(today, b.today);
    wtd = addNullable(wtd, b.wtd);
    commitment = addNullable(commitment, b.weekComm);
    commVar = addNullable(commVar, b.commVar);
  }

  const values: WowValues = {
    ...(sp !== null ? { sp: round2(sp) } : {}),
    ...(today !== null ? { today: round2(today) } : {}),
    ...(wtd !== null ? { wtd: round2(wtd) } : {}),
    ...(commitment !== null ? { commitment: round2(commitment) } : {}),
    ...(commVar !== null ? { comm_var: round2(commVar) } : {}),
  };

  return {
    n,
    on,
    off: n - on,
    values,
  };
}

function compositeClusterKey(b: WowBranchRecord): string {
  return b.clusterCompositeKey || `${b.areaHead}|${b.clusterManager}|${b.clusterBranch}`;
}

export class WeekOnWeekCalculatorDomainService {
  calculate(input: WowCalculateInput): WowResponse {
    const { dataset, scope } = input;
    const { meta } = dataset;

    const reqRbhId = normalizeId(input.rbhId);
    const reqAreaId = normalizeId(input.areaId);
    const reqManagerId = normalizeId(input.managerId);
    const hasExplicitDrillId = Boolean(reqRbhId || reqAreaId || reqManagerId);

    const title = meta.title || 'Week on Week';
    const unit = meta.unit || 'Rs in Mn';
    const who = scopeShareSuffix(scope);
    const subtitle = `${meta.dated ? `dated ${meta.dated} · ` : ''}Retail · ${unit}${who}`;

    const colMap: Record<string, string> = {
      sp: 'SP',
      today: 'Today',
      wtd: 'WTD',
      commitment: 'Week Commitment',
      comm_var: 'Comm. Var',
    };
    for (const col of meta.columns) {
      if (col.key && col.label) {
        colMap[col.key] = col.label;
      }
    }
    const columnLabels: WowColumnLabels = {
      sp: colMap['sp'] ?? 'SP',
      today: colMap['today'] ?? 'Today',
      wtd: colMap['wtd'] ?? 'WTD',
      commitment: colMap['commitment'] ?? 'Week Commitment',
      comm_var: colMap['comm_var'] ?? 'Comm. Var',
    };

    const emptyResponse = (): WowResponse => ({
      title,
      subtitle,
      unit,
      column_labels: columnLabels,
      empty_note: buildChildEmptyNote('The Week on Week report', scope),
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
          `Role ${scope.role} is restricted to SME and cannot access Retail Week on Week hierarchy.`,
        );
      }
      return emptyResponse();
    }

    const rows = dataset.branches.filter((b) =>
      matchesRetailScope(scope, {
        rbh: b.rbh,
        areaHead: b.areaHead,
        clusterManager: b.clusterManager,
        branchName: b.name,
      }),
    );

    const allRbhs = orderedUnique(dataset.branches.map((b) => b.rbh));
    const scopedRbhs = orderedUnique(rows.map((b) => b.rbh));

    if (scopedRbhs.length === 0 && !hasExplicitDrillId) {
      return emptyResponse();
    }

    // 1. Validate & resolve rbh_id
    let rbhId = reqRbhId;
    if (rbhId) {
      if (!allRbhs.includes(rbhId)) {
        throw new EntityNotFoundDomainException(
          `RBH "${rbhId}" was not found in Week on Week report.`,
        );
      }
      if (!scopedRbhs.includes(rbhId)) {
        throw new ScopeForbiddenDomainException(
          `RBH "${rbhId}" is outside your authorized scope.`,
        );
      }
    } else if (scope.eopStartDepth('RETAIL') >= 1 && scopedRbhs.length === 1) {
      rbhId = scopedRbhs[0] ?? '';
    }

    if (!rbhId && (reqAreaId || reqManagerId)) {
      throw new HierarchyChainMismatchException(
        'rbh_id is required when drilling into area_id or manager_id.',
      );
    }

    // ── Level 1: Book Summary + RBH list ───────────────────────────────────
    if (!rbhId) {
      const total = wowRollup(rows);
      const items: WowListItem[] = scopedRbhs.map((rbh) => {
        const hb = rows.filter((b) => b.rbh === rbh);
        const r = wowRollup(hb);
        return {
          id: rbh,
          name: rbh,
          has_children: true,
          branch_count: r.n,
          on_commitment: r.on,
          off_commitment: r.off,
          values: r.values,
        };
      });

      return {
        title,
        subtitle,
        unit,
        column_labels: columnLabels,
        summary: {
          style: 'book',
          kicker: scope.isWholeBook ? 'THE BOOK THIS WEEK' : 'YOUR SHARE THIS WEEK',
          subtitle: scope.isWholeBook
            ? 'Rebuilt from Detail sheet · all Retail RBHs tie against workbook Summary'
            : `Branches under ${scope.person}, re-summed from the Detail sheet`,
          branch_count: total.n,
          on_commitment: total.on,
          off_commitment: total.off,
          values: total.values,
        },
        list: {
          heading: 'BY RBH · RETAIL',
          count_label: `${formatEopCount(items.length)} heads`,
          hint: `Headline figure is ${columnLabels.comm_var} · tap an RBH to view Area Heads`,
          id_key: 'rbh_id',
          items,
        },
      };
    }

    const allHb = dataset.branches.filter((b) => b.rbh === rbhId);
    const hb = rows.filter((b) => b.rbh === rbhId);
    const allAhs = orderedUnique(dataset.branches.map((b) => b.areaHead));
    const headAhs = orderedUnique(allHb.map((b) => b.areaHead));
    const scopedAhs = orderedUnique(hb.map((b) => b.areaHead));

    // 2. Validate & resolve area_id
    let areaId = reqAreaId;
    if (areaId) {
      if (!allAhs.includes(areaId)) {
        throw new EntityNotFoundDomainException(
          `Area Head "${areaId}" was not found in Week on Week report.`,
        );
      }
      if (!headAhs.includes(areaId)) {
        throw new HierarchyChainMismatchException(
          `Area Head "${areaId}" does not belong under RBH "${rbhId}".`,
        );
      }
      if (!scopedAhs.includes(areaId)) {
        throw new ScopeForbiddenDomainException(
          `Area Head "${areaId}" is outside your authorized scope.`,
        );
      }
    } else if (scope.eopStartDepth('RETAIL') >= 2 && scopedAhs.length === 1) {
      areaId = scopedAhs[0] ?? '';
    }

    if (!areaId && reqManagerId) {
      throw new HierarchyChainMismatchException(
        'area_id is required when drilling into manager_id.',
      );
    }

    // ── Level 2: RBH Rollup + Area Heads ───────────────────────────────────
    if (!areaId) {
      const hr = wowRollup(hb);
      const items: WowListItem[] = scopedAhs.map((ah) => {
        const ab = hb.filter((b) => b.areaHead === ah);
        const ar = wowRollup(ab);
        const areaName = ab.find((b) => b.area.length > 0)?.area ?? '';
        const clusterKeys = orderedUnique(
          ab.map((b) => `${b.clusterManager}|${b.clusterBranch}`),
        );
        return {
          id: ah,
          name: ah,
          subtitle: `${areaName ? `${areaName} · ` : ''}${formatEopCount(clusterKeys.length)} clusters`,
          has_children: true,
          branch_count: ar.n,
          on_commitment: ar.on,
          off_commitment: ar.off,
          values: ar.values,
        };
      });

      return {
        title,
        subtitle,
        context_pill: `Retail · ${rbhId} · Week on Week${who}`,
        unit,
        column_labels: columnLabels,
        summary: {
          style: 'rollup',
          kicker: 'RETAIL · REGIONAL BUSINESS HEAD',
          title: rbhId,
          branch_count: hr.n,
          on_commitment: hr.on,
          off_commitment: hr.off,
          values: hr.values,
        },
        list: {
          heading: `BY AREA HEAD · ${rbhId.toUpperCase()}`,
          count_label: `${formatEopCount(items.length)} area heads`,
          hint: `${columnLabels.today}, ${columnLabels.wtd} and ${columnLabels.comm_var} · tap an Area Head to view Cluster Managers`,
          id_key: 'area_id',
          items,
        },
      };
    }

    const allAb = allHb.filter((b) => b.areaHead === areaId);
    const ab = hb.filter((b) => b.areaHead === areaId);
    const areaName = ab.find((b) => b.area.length > 0)?.area ?? '';

    const allCmKeys = new Set(dataset.branches.map(compositeClusterKey));
    const areaCmKeys = new Set(allAb.map(compositeClusterKey));
    const scopedCmKeys = orderedUnique(ab.map(compositeClusterKey));

    // 3. Validate & resolve manager_id
    let managerId = reqManagerId;
    if (managerId) {
      if (!allCmKeys.has(managerId)) {
        throw new EntityNotFoundDomainException(
          `Cluster Manager "${managerId}" was not found in Week on Week report.`,
        );
      }
      if (!areaCmKeys.has(managerId)) {
        throw new HierarchyChainMismatchException(
          `Cluster "${managerId}" does not belong under Area Head "${areaId}" and RBH "${rbhId}".`,
        );
      }
      if (!scopedCmKeys.includes(managerId)) {
        throw new ScopeForbiddenDomainException(
          `Cluster "${managerId}" is outside your authorized scope.`,
        );
      }
    } else if (scope.eopStartDepth('RETAIL') >= 3 && scopedCmKeys.length === 1) {
      managerId = scopedCmKeys[0] ?? '';
    }

    // ── Level 3: Area Head Rollup + Cluster Managers ───────────────────────
    if (!managerId) {
      const ar = wowRollup(ab);
      const items: WowListItem[] = scopedCmKeys.map((ck) => {
        const cb = ab.filter((b) => compositeClusterKey(b) === ck);
        const cr = wowRollup(cb);
        const first = cb[0];
        const cmName = first?.clusterManager ?? '';
        const cBranch = first?.clusterBranch ?? '';
        const tipLines = [
          `Cluster Manager: ${cmName}`,
          `Cluster branch: ${cBranch}`,
          `Area Head: ${areaId}`,
          ...(areaName ? [`Area: ${areaName}`] : []),
          `RBH: ${rbhId}`,
        ];
        return {
          id: ck,
          name: cmName,
          subtitle: `${cBranch} · ${formatEopCount(cr.n)} br`,
          has_children: true,
          tip: tipLines.join('\n'),
          branch_count: cr.n,
          on_commitment: cr.on,
          off_commitment: cr.off,
          values: cr.values,
        };
      });

      return {
        title,
        subtitle,
        context_pill: `Retail · ${rbhId} · ${areaId}${who}`,
        unit,
        column_labels: columnLabels,
        summary: {
          style: 'rollup',
          kicker: 'RETAIL · AREA HEAD',
          title: areaId,
          ...(areaName ? { subtitle: areaName } : {}),
          branch_count: ar.n,
          on_commitment: ar.on,
          off_commitment: ar.off,
          values: ar.values,
        },
        list: {
          heading: `BY CLUSTER MANAGER · ${areaId.toUpperCase()}`,
          count_label: `${formatEopCount(items.length)} clusters`,
          hint: 'Tap a Cluster Manager to view Service Centers',
          id_key: 'manager_id',
          items,
        },
      };
    }

    // ── Level 4: Cluster Total + Service Centers ───────────────────────────
    const cb = ab.filter((b) => compositeClusterKey(b) === managerId);
    const cr = wowRollup(cb);
    const cmName = cb[0]?.clusterManager || managerId;
    const cBranch = cb[0]?.clusterBranch ?? '';
    const unitWord = cb.length === 1 ? 'branch' : 'branches';

    const items: WowListItem[] = cb.map((b) => {
      const isOn = (b.commVar ?? -1) >= 0;
      const tipLines: string[] = [];
      if (b.branchKey) tipLines.push(`Branch key: ${b.branchKey}`);
      if (cmName) tipLines.push(`Cluster Manager: ${cmName}`);
      if (areaId) tipLines.push(`Area Head: ${areaId}`);
      if (areaName) tipLines.push(`Area: ${areaName}`);
      if (rbhId) tipLines.push(`RBH: ${rbhId}`);
      if (b.stream) tipLines.push(b.stream);

      const values: WowValues = {
        ...(b.sp !== null ? { sp: b.sp } : {}),
        ...(b.today !== null ? { today: b.today } : {}),
        ...(b.wtd !== null ? { wtd: b.wtd } : {}),
        ...(b.weekComm !== null ? { commitment: b.weekComm } : {}),
        ...(b.commVar !== null ? { comm_var: b.commVar } : {}),
      };

      return {
        id: b.branchKey,
        name: b.name,
        has_children: false,
        tip: tipLines.join('\n'),
        is_on_commitment: isOn,
        values,
      };
    });

    return {
      title,
      subtitle,
      context_pill: `Retail · ${rbhId} · ${areaId} · ${cmName}${who}`,
      unit,
      column_labels: columnLabels,
      summary: {
        style: 'leaf_total',
        title: `Total · ${formatEopCount(cb.length)} ${unitWord}`,
        branch_count: cr.n,
        on_commitment: cr.on,
        off_commitment: cr.off,
        values: cr.values,
      },
      list: {
        heading: `BY SERVICE CENTER · ${cmName.toUpperCase()}`,
        count_label: `${formatEopCount(cb.length)} ${unitWord}`,
        hint: `${cBranch} · On commitment = ${columnLabels.comm_var} ≥ 0`,
        id_key: '',
        items,
      },
    };
  }
}
