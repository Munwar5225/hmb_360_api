import { round1, round2 } from '../../../../shared/domain/numeric.utils';
import type { UserRoleScope } from '../../../../shared/domain/role-scope.vo';
import {
  EntityNotFoundDomainException,
  HierarchyChainMismatchException,
  ScopeForbiddenDomainException,
} from '../../../../shared/errors/domain.exceptions';
import type {
  BehindBaseBreakup,
  BehindBaseDataset,
  BehindBaseListItem,
  BehindBaseResponse,
} from '../entities/eop-child.entities';
import {
  buildChildEmptyNote,
  formatEopCount,
  isRetailOnlyScope,
  isSmeOnlyScope,
  matchesRetailScope,
  matchesSmeScope,
  normalizeId,
  orderedUnique,
  scopeShareSuffix,
  segmentDisplayLabel,
  segmentHeadLabel,
} from './eop-child-scope.helper';

export interface BehindBaseCalculateInput {
  readonly dataset: BehindBaseDataset;
  readonly scope: UserRoleScope;
  readonly rbhId?: string;
  readonly areaId?: string;
  readonly managerId?: string;
}

interface BaseTally {
  readonly n: number;
  readonly behind: number;
  readonly above: number;
  readonly base: number;
  readonly current: number;
  readonly ytd: number;
}

function baseTally(
  rows: ReadonlyArray<{
    readonly baseVal: number | null;
    readonly currentVal: number | null;
    readonly ytdVal: number | null;
  }>,
): BaseTally {
  let n = 0;
  let behind = 0;
  let above = 0;
  let base = 0;
  let current = 0;
  let ytd = 0;

  for (const r of rows) {
    n += 1;
    if (r.ytdVal !== null) {
      if (r.ytdVal < 0) {
        behind += 1;
      } else {
        above += 1;
      }
      ytd += r.ytdVal;
    }
    if (r.baseVal !== null) {
      base += r.baseVal;
    }
    if (r.currentVal !== null) {
      current += r.currentVal;
    }
  }

  return { n, behind, above, base, current, ytd };
}

export class BehindBaseCalculatorDomainService {
  calculate(input: BehindBaseCalculateInput): BehindBaseResponse {
    const { dataset, scope } = input;
    const { meta, segment } = dataset;
    const isSme = segment === 'SME';

    const reqRbhId = normalizeId(input.rbhId);
    const reqAreaId = normalizeId(input.areaId);
    const reqManagerId = normalizeId(input.managerId);
    const hasExplicitDrillId = Boolean(reqRbhId || reqAreaId || reqManagerId);

    const title = meta.title || 'Behind Base Analysis';
    const unit = meta.unit || 'PKR Mn';
    const columns = meta.columns.length > 0 ? [...meta.columns] : ['01-Dec-25', '26-Jul-26', 'YTD'];
    const segLabel = segmentDisplayLabel(segment);
    const who = scopeShareSuffix(scope);
    const subtitle = `${meta.asOfDisplay ? `as of ${meta.asOfDisplay} · ` : ''}${segLabel} · ${unit}${who}`;

    if (isSme && reqAreaId) {
      throw new HierarchyChainMismatchException(
        'area_id is not valid for the SME segment (SME drills RBH-SME → Hub Manager → Service Center).',
      );
    }

    const emptyResponse = (): BehindBaseResponse => ({
      title,
      subtitle,
      unit,
      columns,
      empty_note: buildChildEmptyNote('The Behind Base report', scope),
      list: {
        heading: '',
        count_label: '',
        hint: '',
        id_key: '',
        items: [],
      },
    });

    if ((isSme && isRetailOnlyScope(scope)) || (!isSme && isSmeOnlyScope(scope))) {
      if (hasExplicitDrillId) {
        throw new ScopeForbiddenDomainException(
          `Role ${scope.role} cannot access ${segment} Behind Base hierarchy.`,
        );
      }
      return emptyResponse();
    }

    const segMeta = meta.segments[segment];
    const bookHead = segMeta.bookHead;
    const totalLabel = segMeta.totalLabel || (isSme ? 'Total HM' : 'Total CM');
    const volumeLabel = segMeta.volumeLabel || (isSme ? 'Total - AHP' : 'Total - FE');
    const summaryLabel = segMeta.summaryLabel || (isSme ? 'SUMMARY – AHP' : 'SUMMARY – FE');

    const scopedSc = dataset.serviceCenters.filter((sc) =>
      isSme
        ? matchesSmeScope(scope, {
            rbhSme: sc.head,
            hubManager: sc.managerName,
            branchName: sc.name,
          })
        : matchesRetailScope(scope, {
            rbh: sc.head,
            areaHead: sc.areaHead,
            clusterManager: sc.managerName,
            branchName: sc.name,
          }),
    );

    const allowedMgrKeys = new Set(
      scopedSc.map((sc) => sc.managerKey).filter((k) => k.length > 0),
    );

    const scopedMgrs = scope.isWholeBook
      ? dataset.managers
      : dataset.managers.filter((m) => allowedMgrKeys.has(m.managerKey));

    const scopedSelf = scope.isWholeBook
      ? dataset.managersSelf
      : dataset.managersSelf.filter((m) => allowedMgrKeys.has(m.managerKey));

    const allHeads = orderedUnique([
      ...segMeta.heads.filter((h) => dataset.serviceCenters.some((s) => s.head === h)),
      ...dataset.serviceCenters.map((s) => s.head),
    ]);
    const scopedHeads = orderedUnique([
      ...segMeta.heads.filter((h) => scopedSc.some((s) => s.head === h)),
      ...scopedSc.map((s) => s.head),
    ]);

    if (scopedHeads.length === 0 && !hasExplicitDrillId) {
      return emptyResponse();
    }

    // 1. Validate & resolve rbh_id
    let rbhId = reqRbhId;
    if (rbhId) {
      if (!allHeads.includes(rbhId)) {
        throw new EntityNotFoundDomainException(
          `${segmentHeadLabel(segment)} "${rbhId}" was not found in Behind Base (${segment}).`,
        );
      }
      if (!scopedHeads.includes(rbhId)) {
        throw new ScopeForbiddenDomainException(
          `${segmentHeadLabel(segment)} "${rbhId}" is outside your authorized scope.`,
        );
      }
    } else if (scope.eopStartDepth(segment) >= 1 && scopedHeads.length === 1) {
      rbhId = scopedHeads[0] ?? '';
    }

    if (!rbhId && (reqAreaId || reqManagerId)) {
      throw new HierarchyChainMismatchException(
        'rbh_id is required when drilling into area_id or manager_id.',
      );
    }

    const mgrShort = isSme ? 'HM' : 'CM';
    const rbhLbl = segmentHeadLabel(segment);

    // ── Level 1: RBH / RBH-SME list ────────────────────────────────────────
    if (!rbhId) {
      const totMgr = baseTally(scopedMgrs);
      const totSelf = baseTally(scopedSelf);
      const totSc = baseTally(scopedSc);

      const sortableHeads = scopedHeads.map((h) => {
        const hm = baseTally(scopedMgrs.filter((r) => r.head === h));
        const hs = baseTally(scopedSelf.filter((r) => r.head === h));
        const hsc = baseTally(scopedSc.filter((r) => r.head === h));
        const item: BehindBaseListItem = {
          id: h,
          name: h,
          has_children: true,
          tip: `${segLabel} · under ${bookHead}\n${mgrShort}: ${hm.n}\nService Center: ${hsc.n}`,
          counts: [
            { label: `${mgrShort} (${formatEopCount(hm.n)})`, behind: hm.behind, above: hm.above },
            { label: `${mgrShort} SELF`, behind: hs.behind, above: hs.above },
            { label: `SC (${formatEopCount(hsc.n)})`, behind: hsc.behind, above: hsc.above },
          ],
        };
        return { item, sortBehind: hsc.behind, sortYtd: hsc.ytd };
      });

      sortableHeads.sort(
        (a, b) => b.sortBehind - a.sortBehind || a.sortYtd - b.sortYtd,
      );

      let breakup: BehindBaseBreakup | undefined;
      if (scope.isWholeBook) {
        const makeRow = (label: string, tally: BaseTally) => ({
          label,
          behind: tally.behind,
          total: tally.n,
          behind_pct: tally.n > 0 ? round1((tally.behind / tally.n) * 100) : 0,
        });

        breakup = {
          heading: 'CONSOLIDATED – BREAKUP',
          trailing: 'Behind base',
          title: summaryLabel,
          badge: segLabel,
          rows: [
            makeRow(isSme ? 'Hub Mgr.' : 'Cluster Mgr.', totMgr),
            makeRow(isSme ? 'Hub Mgr. Self' : 'Cluster Mgr. Self', totSelf),
            makeRow('Service Center', totSc),
          ],
        };
      }

      return {
        title,
        subtitle,
        unit,
        columns,
        summary: {
          style: 'overview',
          title: totalLabel,
          volume_heading: 'RBH WISE SUMMARY · VOLUME',
          volume_label: `${volumeLabel.toUpperCase()} (${segLabel.toUpperCase()})`,
          counts: [
            {
              label: `${mgrShort} (${formatEopCount(totMgr.n)})`,
              short_label: mgrShort,
              total: totMgr.n,
              behind: totMgr.behind,
              above: totMgr.above,
            },
            {
              label: `${mgrShort} SELF`,
              short_label: `${mgrShort} Self`,
              behind: totSelf.behind,
              above: totSelf.above,
            },
            {
              label: `SC (${formatEopCount(totSc.n)})`,
              short_label: 'Service Center',
              total: totSc.n,
              behind: totSc.behind,
              above: totSc.above,
            },
          ],
          base: round2(totSc.base),
          current: round2(totSc.current),
          ytd: round2(totSc.ytd),
        },
        ...(breakup ? { breakup } : {}),
        list: {
          heading: `BY ${rbhLbl} · ${segLabel.toUpperCase()} · ${bookHead.toUpperCase()}`,
          count_label: `${formatEopCount(sortableHeads.length)} ${rbhLbl}s`,
          hint: `Behind / Above counts · tap ${isSme ? 'an RBH-SME to view Hub Managers' : 'an RBH to view Area Heads'}`,
          id_key: 'rbh_id',
          items: sortableHeads.map((entry) => entry.item),
        },
      };
    }

    const allHeadSc = dataset.serviceCenters.filter((s) => s.head === rbhId);
    const headSc = scopedSc.filter((s) => s.head === rbhId);
    const headMgrs = scopedMgrs.filter((r) => r.head === rbhId);
    const headSelf = scopedSelf.filter((r) => r.head === rbhId);
    const hmTally = baseTally(headMgrs);
    const hsTally = baseTally(headSelf);
    const hscTally = baseTally(headSc);

    // ── Retail Level 2: Area Heads under RBH ───────────────────────────────
    let areaId = reqAreaId;
    if (!isSme) {
      const allAreaHeads = orderedUnique(dataset.serviceCenters.map((s) => s.areaHead));
      const headAreaHeads = orderedUnique(allHeadSc.map((s) => s.areaHead));
      const scopedAreaHeads = orderedUnique(headSc.map((s) => s.areaHead));

      if (areaId) {
        if (!allAreaHeads.includes(areaId)) {
          throw new EntityNotFoundDomainException(
            `Area Head "${areaId}" was not found in Behind Base (RETAIL).`,
          );
        }
        if (!headAreaHeads.includes(areaId)) {
          throw new HierarchyChainMismatchException(
            `Area Head "${areaId}" does not belong under RBH "${rbhId}".`,
          );
        }
        if (!scopedAreaHeads.includes(areaId)) {
          throw new ScopeForbiddenDomainException(
            `Area Head "${areaId}" is outside your authorized scope.`,
          );
        }
      } else if (scope.eopStartDepth('RETAIL') >= 2 && scopedAreaHeads.length === 1) {
        areaId = scopedAreaHeads[0] ?? '';
      }

      if (!areaId && reqManagerId) {
        throw new HierarchyChainMismatchException(
          'area_id is required when drilling into manager_id on Retail.',
        );
      }

      if (!areaId) {
        const areaItems: BehindBaseListItem[] = scopedAreaHeads
          .map((ah) => {
            const asc = headSc.filter((s) => s.areaHead === ah);
            const areaLabel = asc.find((s) => s.area.length > 0)?.area ?? '';
            const clusters = orderedUnique(asc.map((s) => s.managerKey));
            const t = baseTally(asc);
            return {
              id: ah,
              name: ah,
              subtitle: `${areaLabel ? `${areaLabel} · ` : ''}${formatEopCount(clusters.length)} clusters · ${formatEopCount(t.n)} br`,
              has_children: true,
              behind: t.behind,
              above: t.above,
              ytd: round2(t.ytd),
            };
          })
          .sort((a, b) => (b.behind ?? 0) - (a.behind ?? 0) || (a.ytd ?? 0) - (b.ytd ?? 0));

        return {
          title,
          subtitle,
          context_pill: `Retail · ${rbhId} · Behind Base${who}`,
          unit,
          columns,
          summary: {
            style: 'detail',
            kicker: `RETAIL · UNDER ${bookHead.toUpperCase()}`,
            title: rbhId,
            volume_label: 'VOLUME · PKR MN',
            counts: [
              {
                label: `CM (${formatEopCount(hmTally.n)})`,
                short_label: 'CM',
                total: hmTally.n,
                behind: hmTally.behind,
                above: hmTally.above,
              },
              {
                label: 'CM SELF',
                short_label: 'CM Self',
                behind: hsTally.behind,
                above: hsTally.above,
              },
              {
                label: `SC (${formatEopCount(hscTally.n)})`,
                short_label: 'Service Center',
                total: hscTally.n,
                behind: hscTally.behind,
                above: hscTally.above,
              },
            ],
            base: round2(hscTally.base),
            current: round2(hscTally.current),
            ytd: round2(hscTally.ytd),
          },
          list: {
            heading: `BY AREA HEAD · ${rbhId.toUpperCase()}`,
            count_label: `${formatEopCount(areaItems.length)} area heads`,
            hint: 'Service Center behind / above base & volume · tap an Area Head to view Cluster Managers',
            id_key: 'area_id',
            items: areaItems,
          },
        };
      }
    }

    // ── Manager Level (Retail Level 3: CM | SME Level 2: HM) ───────────────
    const allParentSc = isSme
      ? allHeadSc
      : allHeadSc.filter((s) => s.areaHead === areaId);
    const parentSc = isSme
      ? headSc
      : headSc.filter((s) => s.areaHead === areaId);

    const allMgrKeys = new Set(dataset.serviceCenters.map((s) => s.managerKey));
    const parentMgrKeys = new Set(allParentSc.map((s) => s.managerKey));
    const scopedMgrKeys = orderedUnique(parentSc.map((s) => s.managerKey));

    let managerId = reqManagerId;
    if (managerId) {
      if (!allMgrKeys.has(managerId)) {
        throw new EntityNotFoundDomainException(
          `${isSme ? 'Hub Manager' : 'Cluster Manager'} "${managerId}" was not found in Behind Base (${segment}).`,
        );
      }
      if (!parentMgrKeys.has(managerId)) {
        throw new HierarchyChainMismatchException(
          isSme
            ? `Hub "${managerId}" does not belong under RBH-SME "${rbhId}".`
            : `Cluster "${managerId}" does not belong under Area Head "${areaId}" and RBH "${rbhId}".`,
        );
      }
      if (!scopedMgrKeys.includes(managerId)) {
        throw new ScopeForbiddenDomainException(
          `${isSme ? 'Hub' : 'Cluster'} "${managerId}" is outside your authorized scope.`,
        );
      }
    } else if (
      scope.eopStartDepth(segment) >= (isSme ? 2 : 3) &&
      scopedMgrKeys.length === 1
    ) {
      managerId = scopedMgrKeys[0] ?? '';
    }

    const areaLabel = isSme
      ? ''
      : parentSc.find((s) => s.area.length > 0)?.area ?? '';

    if (!managerId) {
      const mgrItems: BehindBaseListItem[] = scopedMgrKeys
        .map((mk) => {
          const msc = parentSc.filter((s) => s.managerKey === mk);
          const first = msc[0];
          const mName = first?.managerName ?? mk;
          const branchName = first?.managerBranch ?? '';
          const t = baseTally(msc);
          const unitWord = t.n === 1 ? 'branch' : 'branches';
          const tip = isSme
            ? `Hub Manager: ${mName}\nHub branch: ${branchName}\nRBH-SME: ${rbhId}`
            : [
                `Cluster Manager: ${mName}`,
                `Cluster branch: ${branchName}`,
                `Area Head: ${areaId}`,
                ...(areaLabel ? [`Area: ${areaLabel}`] : []),
                `RBH: ${rbhId}`,
              ].join('\n');

          return {
            id: mk,
            name: mName,
            subtitle: `${branchName} · ${formatEopCount(t.n)} ${unitWord}`,
            has_children: true,
            tip,
            behind: t.behind,
            above: t.above,
            ytd: round2(t.ytd),
          };
        })
        .sort((a, b) => (b.behind ?? 0) - (a.behind ?? 0) || (a.ytd ?? 0) - (b.ytd ?? 0));

      const areaTally = baseTally(parentSc);

      return {
        title,
        subtitle,
        context_pill: isSme
          ? `SME · ${rbhId} · Behind Base${who}`
          : `Retail · ${rbhId} · ${areaId}${who}`,
        unit,
        columns,
        summary: isSme
          ? {
              style: 'detail',
              kicker: `SME · UNDER ${bookHead.toUpperCase()}`,
              title: rbhId,
              volume_label: 'VOLUME · PKR MN',
              counts: [
                {
                  label: `HM (${formatEopCount(hmTally.n)})`,
                  short_label: 'HM',
                  total: hmTally.n,
                  behind: hmTally.behind,
                  above: hmTally.above,
                },
                {
                  label: 'HM SELF',
                  short_label: 'HM Self',
                  behind: hsTally.behind,
                  above: hsTally.above,
                },
                {
                  label: `SC (${formatEopCount(hscTally.n)})`,
                  short_label: 'Service Center',
                  total: hscTally.n,
                  behind: hscTally.behind,
                  above: hscTally.above,
                },
              ],
              base: round2(hscTally.base),
              current: round2(hscTally.current),
              ytd: round2(hscTally.ytd),
            }
          : {
              style: 'detail',
              kicker: 'RETAIL · AREA HEAD',
              title: areaId,
              ...(areaLabel
                ? { subtitle: `${areaLabel} · ${formatEopCount(mgrItems.length)} clusters` }
                : {}),
              counts: [
                {
                  label: `SC (${formatEopCount(areaTally.n)})`,
                  short_label: 'Service Center',
                  total: areaTally.n,
                  behind: areaTally.behind,
                  above: areaTally.above,
                },
              ],
              base: round2(areaTally.base),
              current: round2(areaTally.current),
              ytd: round2(areaTally.ytd),
            },
        list: {
          heading: isSme
            ? `BY HUB MANAGER · ${rbhId.toUpperCase()}`
            : `BY CLUSTER MANAGER · ${areaId.toUpperCase()}`,
          count_label: isSme
            ? `${formatEopCount(mgrItems.length)} hub managers`
            : `${formatEopCount(mgrItems.length)} clusters`,
          hint: isSme
            ? 'Tap a Hub Manager to view Service Centers'
            : 'Tap a Cluster Manager to view Service Centers',
          id_key: 'manager_id',
          items: mgrItems,
        },
      };
    }

    // ── Leaf Level: Service Centers under CM / HM ──────────────────────────
    const leafSc = parentSc.filter((s) => s.managerKey === managerId);
    const first = leafSc[0];
    const mgrName = first?.managerName || managerId;
    const mgrBranch = first?.managerBranch ?? '';
    const leafTally = baseTally(leafSc);
    const unitWord = leafTally.n === 1 ? 'branch' : 'branches';

    const leafItems: BehindBaseListItem[] = leafSc
      .map((s) => {
        const tipLines: string[] = [];
        if (s.area) tipLines.push(`Area: ${s.area}`);
        if (!isSme && areaId) tipLines.push(`Area Head: ${areaId}`);
        if (!isSme && mgrName) tipLines.push(`Cluster Manager: ${mgrName}`);
        if (isSme && mgrName) tipLines.push(`Hub Manager: ${mgrName}`);
        if (!isSme && rbhId) tipLines.push(`RBH: ${rbhId}`);
        if (isSme && rbhId) tipLines.push(`RBH-SME: ${rbhId}`);
        if (s.stream) tipLines.push(s.stream);
        const tip = tipLines.join('\n');

        return {
          id: s.scKey,
          name: s.name,
          ...(s.stream ? { subtitle: s.stream } : {}),
          has_children: false,
          ...(tip ? { tip } : {}),
          base: s.baseVal,
          current: s.currentVal,
          ytd: s.ytdVal,
          is_behind: (s.ytdVal ?? 0) < 0,
        };
      })
      .sort((a, b) => (a.ytd ?? 0) - (b.ytd ?? 0));

    return {
      title,
      subtitle,
      context_pill: isSme
        ? `SME · ${rbhId} · ${mgrName}${who}`
        : `Retail · ${rbhId} · ${areaId} · ${mgrName}${who}`,
      unit,
      columns,
      summary: {
        style: 'leaf_total',
        title: `Total · ${formatEopCount(leafTally.n)} ${unitWord}`,
        behind: leafTally.behind,
        above: leafTally.above,
        base: round2(leafTally.base),
        current: round2(leafTally.current),
        ytd: round2(leafTally.ytd),
      },
      list: {
        heading: `BY SERVICE CENTER · ${mgrName.toUpperCase()}`,
        count_label: `${formatEopCount(leafItems.length)} ${unitWord}`,
        hint: `${mgrBranch} · Behind Base = YTD < 0 vs ${columns[0] ?? 'Base'} · ${unit}`,
        id_key: '',
        items: leafItems,
      },
    };
  }
}
