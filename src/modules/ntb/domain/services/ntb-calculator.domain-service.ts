import {
  type ComputedNtbMetrics,
  NTB_HEAD_ALL,
  NTB_HEAD_RETAIL,
  NTB_HEAD_SME,
  NTB_UNASSIGNED,
  type NtbAccordionResult,
  type NtbAccordionRowResult,
  type NtbAuthRoleCode,
  type NtbChartGroupResult,
  type NtbFilterDropdownResult,
  type NtbFilterResult,
  type NtbHierarchyIds,
  type NtbIdKey,
  type NtbLevel,
  type NtbListItemResult,
  type NtbMeasure,
  type NtbPortfolio,
  type NtbPortfolioBook,
  type NtbRoleCardResult,
  type NtbRoleKey,
  type NtbRoleSummaryRow,
  type NtbScopeContext,
  type NtbServiceCenterUnit,
  type NtbSheetStream,
  type NtbStream,
  type NtbSummaryResult,
  type NtbUnit,
  type NtbWireLevel,
  type RawNtbMetrics,
  ZERO_RAW_NTB_METRICS,
} from '../entities/ntb.entities';

const ROLE_LABELS: Readonly<Record<string, string>> = {
  Branch: 'Branch Roles',
  Total: 'All Roles',
  AH: 'Area Head',
  CM: 'Cluster Manager',
  BM: 'Branch Manager',
  HM: 'Hub Manager',
  RO: 'Relationship Officer',
};

const PORTFOLIO_LABELS: Readonly<Record<NtbPortfolio, string>> = {
  ALL: 'All',
  RETAIL: 'Retail',
  SME: 'SME',
  DIRECT_SALES: 'Direct Sales',
};

interface NtbGroupAggregate {
  readonly label: string;
  readonly sub: string;
  readonly level: NtbLevel;
  readonly units: readonly NtbUnit[];
  readonly rawMetrics: RawNtbMetrics;
  readonly metrics: ComputedNtbMetrics;
  readonly deeper: boolean;
}

function roundPct(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return 0;
  }
  const rounded = Math.round((numerator / denominator) * 10000) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function formatWholeCount(value: number): string {
  const whole = Math.round(Number.isFinite(value) ? value : 0);
  const absText = Math.abs(whole)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return whole < 0 ? `-${absText}` : absText;
}

function compareCodeUnits(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function joinParts(parts: readonly (string | undefined)[]): string {
  return parts
    .map((part) => (part ?? '').trim())
    .filter((part) => part.length > 0)
    .join(' · ');
}

function buildServiceCenterTip(unit: NtbServiceCenterUnit): string {
  const lines: string[] = [];
  if (unit.area.trim()) lines.push(`Area: ${unit.area.trim()}`);
  if (unit.areaHead.trim()) lines.push(`Area Head: ${unit.areaHead.trim()}`);
  if (unit.clusterManager.trim()) lines.push(`Cluster Manager: ${unit.clusterManager.trim()}`);
  if (unit.hubManager.trim()) lines.push(`Hub Manager: ${unit.hubManager.trim()}`);
  const rbhValue = unit.rbh.trim() || unit.rbhSme.trim();
  if (rbhValue) lines.push(`RBH: ${rbhValue}`);
  if (unit.stream.trim()) lines.push(unit.stream.trim());
  return lines.join('\n');
}

/**
 * Pure, framework-free Domain Calculation Engine for NTB Performance.
 *
 * Guarantees 100% backend calculation (zero client math) and 1:1 numerical
 * and structural parity with Flutter's NtbSummaryMapper and NtbFilterMapper.
 */
export class NtbCalculatorDomainService {
  streamToSheet(stream: NtbStream): NtbSheetStream {
    switch (stream) {
      case 'CONVENTIONAL':
        return 'Conventional Banking';
      case 'ISLAMIC':
        return 'Islamic Banking';
      case 'BOTH':
        return '';
    }
  }

  portfolioToBook(portfolio: NtbPortfolio): NtbPortfolioBook | null {
    switch (portfolio) {
      case 'ALL':
        return 'All';
      case 'RETAIL':
        return 'Retail';
      case 'SME':
        return 'SME';
      case 'DIRECT_SALES':
        return null;
    }
  }

  sheetRoleToKey(sheetRole: string): NtbRoleKey {
    const upper = sheetRole.toUpperCase();
    if (upper === 'RBHS') return 'Branch';
    if (upper === 'TOTAL') return 'Total';
    return sheetRole as NtbRoleKey;
  }

  roleLabel(roleKey: string): string {
    return ROLE_LABELS[roleKey] ?? roleKey;
  }

  portfolioLabel(portfolio: NtbPortfolio): string {
    return PORTFOLIO_LABELS[portfolio];
  }

  levelLabel(level: NtbLevel): string {
    switch (level) {
      case 'RBH':
      case 'RBH_ANY':
        return 'RBH';
      case 'RBH_SME':
        return 'RBH — SME';
      case 'AREA_HEAD':
        return 'Area Head';
      case 'CLUSTER_MANAGER':
        return 'Cluster Manager';
      case 'HUB_MANAGER':
        return 'Hub Manager';
      case 'SERVICE_CENTER':
        return 'Service Center';
      case 'RSM':
        return 'RSM';
      case 'RO':
        return 'Relationship Officer';
    }
  }

  wireLevel(level: NtbLevel): NtbWireLevel {
    switch (level) {
      case 'RBH':
      case 'RBH_SME':
      case 'RBH_ANY':
        return 'RBH';
      case 'AREA_HEAD':
        return 'AREA_HEAD';
      case 'CLUSTER_MANAGER':
        return 'CLUSTER_MANAGER';
      case 'HUB_MANAGER':
        return 'HUB_MANAGER';
      case 'SERVICE_CENTER':
        return 'SERVICE_CENTER';
      case 'RSM':
        return 'RSM';
      case 'RO':
        return 'RO';
    }
  }

  idKeyForLevel(level: NtbLevel): NtbIdKey {
    switch (level) {
      case 'RBH':
      case 'RBH_SME':
      case 'RBH_ANY':
        return 'rbh_id';
      case 'AREA_HEAD':
        return 'area_id';
      case 'CLUSTER_MANAGER':
      case 'HUB_MANAGER':
        return 'cluster_id';
      case 'SERVICE_CENTER':
        return 'branch_id';
      case 'RSM':
        return 'rsm_id';
      case 'RO':
        return 'ro_id';
    }
  }

  /** Element-wise subtraction: Branch roles = Total − RO. */
  subtractRawMetrics(total: RawNtbMetrics, ro: RawNtbMetrics): RawNtbMetrics {
    return {
      day: total.day - ro.day,
      mtd: total.mtd - ro.mtd,
      ytd: total.ytd - ro.ytd,
      fday: total.fday - ro.fday,
      fmtd: total.fmtd - ro.fmtd,
      fytd: total.fytd - ro.fytd,
      tmtd: total.tmtd - ro.tmtd,
      tytd: total.tytd - ro.tytd,
      vmtd: total.vmtd - ro.vmtd,
      vytd: total.vytd - ro.vytd,
    };
  }

  /** Sums all 10 keys, preserving published vmtd/vytd without recomputation. */
  sumRawMetrics(items: readonly RawNtbMetrics[]): RawNtbMetrics {
    let day = 0;
    let mtd = 0;
    let ytd = 0;
    let fday = 0;
    let fmtd = 0;
    let fytd = 0;
    let tmtd = 0;
    let tytd = 0;
    let vmtd = 0;
    let vytd = 0;

    for (const item of items) {
      day += item.day;
      mtd += item.mtd;
      ytd += item.ytd;
      fday += item.fday;
      fmtd += item.fmtd;
      fytd += item.fytd;
      tmtd += item.tmtd;
      tytd += item.tytd;
      vmtd += item.vmtd;
      vytd += item.vytd;
    }

    return { day, mtd, ytd, fday, fmtd, fytd, tmtd, tytd, vmtd, vytd };
  }

  /** Computes the 4 percentage keys from the 10 raw keys (14-key output). */
  enrichMetrics(raw: RawNtbMetrics): ComputedNtbMetrics {
    return {
      day: raw.day,
      mtd: raw.mtd,
      ytd: raw.ytd,
      fday: raw.fday,
      fmtd: raw.fmtd,
      fytd: raw.fytd,
      tmtd: raw.tmtd,
      tytd: raw.tytd,
      vmtd: raw.vmtd,
      vytd: raw.vytd,
      amtd: roundPct(raw.fmtd, raw.tmtd),
      aytd: roundPct(raw.fytd, raw.tytd),
      mtd_ach_pct: roundPct(raw.mtd, raw.tmtd),
      opened_ach_pct: roundPct(raw.ytd, raw.tytd),
    };
  }

  resolveUnitMetrics(unit: NtbUnit, roleKey: NtbRoleKey): RawNtbMetrics {
    if (unit.kind === 'officer') {
      return unit.metrics;
    }
    const total = unit.metricsByRole['Total'] ?? ZERO_RAW_NTB_METRICS;
    if (roleKey === 'Branch') {
      const ro = unit.metricsByRole['RO'] ?? ZERO_RAW_NTB_METRICS;
      return this.subtractRawMetrics(total, ro);
    }
    return unit.metricsByRole[roleKey] ?? ZERO_RAW_NTB_METRICS;
  }

  leadOf(metrics: RawNtbMetrics, measure: NtbMeasure): number {
    return measure === 'OPENED' ? metrics.ytd : metrics.fytd;
  }

  trendOf(metrics: RawNtbMetrics, measure: NtbMeasure): readonly [number, number, number] {
    return measure === 'OPENED'
      ? [metrics.day, metrics.mtd, metrics.ytd]
      : [metrics.fday, metrics.fmtd, metrics.fytd];
  }

  shortfallOf(metrics: RawNtbMetrics, measure: NtbMeasure): number {
    if (metrics.tytd <= 0) {
      return 0;
    }
    const gap = this.leadOf(metrics, measure) - metrics.tytd;
    return gap < 0 ? gap : 0;
  }

  valueAt(unit: NtbUnit, level: NtbLevel): string {
    if (unit.kind === 'officer') {
      const val = level === 'RSM' ? unit.rsm : unit.name;
      return val.trim().length > 0 ? val : NTB_UNASSIGNED;
    }
    let rawValue = '';
    switch (level) {
      case 'RBH':
        rawValue = unit.rbh;
        break;
      case 'AREA_HEAD':
        rawValue = unit.areaHead;
        break;
      case 'CLUSTER_MANAGER':
        rawValue = unit.clusterManager;
        break;
      case 'SERVICE_CENTER':
        rawValue = unit.name;
        break;
      case 'RBH_SME':
        rawValue = unit.rbhSme;
        break;
      case 'HUB_MANAGER':
        rawValue = unit.hubManager;
        break;
      case 'RBH_ANY':
        rawValue = unit.segment === 'SME' ? unit.rbhSme : unit.rbh;
        break;
      case 'RSM':
      case 'RO':
        rawValue = unit.name;
        break;
    }
    return rawValue.trim().length > 0 ? rawValue : NTB_UNASSIGNED;
  }

  subFor(unit: NtbUnit, level: NtbLevel): string {
    if (unit.kind === 'officer') {
      if (level === 'RSM') {
        return joinParts([unit.region, 'RSM']);
      }
      return joinParts([unit.code, unit.rsm]);
    }
    const isSme = unit.segment === 'SME';
    switch (level) {
      case 'RBH_ANY':
        return joinParts([unit.segment, unit.smeRegion || unit.region]);
      case 'SERVICE_CENTER':
        return joinParts([unit.code, unit.area]);
      case 'AREA_HEAD':
        return joinParts([unit.area, isSme ? '' : unit.region]);
      case 'CLUSTER_MANAGER':
        return unit.clusterBranch || unit.area;
      case 'HUB_MANAGER':
        return joinParts([unit.hubName, unit.smeRegion]);
      case 'RBH_SME':
        return unit.smeRegion || unit.region;
      case 'RBH':
        return unit.region;
      case 'RSM':
      case 'RO':
        return joinParts([unit.code, unit.area]);
    }
  }

  accordionSubtitleFor(unit: NtbUnit): string {
    if (unit.kind === 'officer') {
      return joinParts([unit.code, unit.region]);
    }
    return this.subFor(unit, 'SERVICE_CENTER');
  }

  /**
   * Resolves the effective drill chain for the authenticated role and portfolio.
   * For `ALL` once an RBH is chosen, appends the Retail or SME tail so books never mix.
   */
  resolveLevels(
    roleCode: NtbAuthRoleCode,
    portfolio: NtbPortfolio,
    allPickedIsSme?: boolean,
  ): readonly NtbLevel[] {
    if (roleCode === 'GE_RETAIL') {
      switch (portfolio) {
        case 'RETAIL':
          return ['RBH', 'AREA_HEAD', 'CLUSTER_MANAGER', 'SERVICE_CENTER'];
        case 'SME':
          return ['RBH_SME', 'HUB_MANAGER', 'SERVICE_CENTER'];
        case 'DIRECT_SALES':
          return ['RSM', 'RO'];
        case 'ALL':
          if (allPickedIsSme === undefined) {
            return ['RBH_ANY'];
          }
          return allPickedIsSme
            ? ['RBH_ANY', 'HUB_MANAGER', 'SERVICE_CENTER']
            : ['RBH_ANY', 'AREA_HEAD', 'CLUSTER_MANAGER', 'SERVICE_CENTER'];
      }
    }

    switch (roleCode) {
      case 'RBH_RETAIL':
        return ['AREA_HEAD', 'CLUSTER_MANAGER', 'SERVICE_CENTER'];
      case 'RBH_SME':
        return ['HUB_MANAGER', 'SERVICE_CENTER'];
      case 'AREA_HEAD':
        return ['CLUSTER_MANAGER', 'SERVICE_CENTER'];
      case 'CLUSTER_MANAGER':
      case 'HUB_MANAGER':
      case 'BRANCH':
        return ['SERVICE_CENTER'];
    }
  }

  /**
   * Checks whether a single unit matches all supplied hierarchy IDs.
   */
  unitMatchesIds(
    unit: NtbUnit,
    portfolio: NtbPortfolio,
    ids: NtbHierarchyIds,
  ): boolean {
    if (unit.kind === 'officer') {
      if (ids.rsm_id && unit.rsm !== ids.rsm_id) return false;
      if (ids.ro_id && unit.name !== ids.ro_id) return false;
      return true;
    }

    const isSme = unit.segment === 'SME';
    if (ids.rbh_id) {
      const head =
        portfolio === 'ALL'
          ? isSme
            ? unit.rbhSme
            : unit.rbh
          : isSme
            ? unit.rbhSme
            : unit.rbh;
      if (head !== ids.rbh_id) return false;
    }
    if (ids.area_id) {
      if (isSme || unit.areaHead !== ids.area_id) return false;
    }
    if (ids.cluster_id) {
      const cmOrHm = isSme ? unit.hubManager : unit.clusterManager;
      if (cmOrHm !== ids.cluster_id) return false;
    }
    if (ids.branch_id && unit.name !== ids.branch_id) {
      return false;
    }
    return true;
  }

  /**
   * Resolves ordered path values matching the active chain from a validated set of matching units.
   */
  resolvePathFromMatches(params: {
    readonly roleCode: NtbAuthRoleCode;
    readonly portfolio: NtbPortfolio;
    readonly ids: NtbHierarchyIds;
    readonly matchedUnits: readonly NtbUnit[];
  }): { readonly levels: readonly NtbLevel[]; readonly path: readonly string[] } {
    const sample = params.matchedUnits[0];
    const sampleIsSme =
      sample && sample.kind === 'service_center' ? sample.segment === 'SME' : undefined;
    const hasAnyId = Object.values(params.ids).some((val) => Boolean(val));

    const levels = this.resolveLevels(
      params.roleCode,
      params.portfolio,
      params.portfolio === 'ALL' && hasAnyId ? sampleIsSme : undefined,
    );

    if (!hasAnyId || !sample) {
      return { levels, path: [] };
    }

    let deepest = -1;
    for (let i = 0; i < levels.length; i += 1) {
      const level = levels[i];
      if (!level) continue;
      const key = this.idKeyForLevel(level);
      if (params.ids[key]) {
        deepest = i;
      }
    }

    if (deepest < 0) {
      return { levels, path: [] };
    }

    const path: string[] = [];
    for (let i = 0; i <= deepest; i += 1) {
      const level = levels[i];
      if (level) {
        path.push(this.valueAt(sample, level));
      }
    }

    return { levels, path };
  }

  showsWholeBookFigures(params: {
    readonly scope: NtbScopeContext;
    readonly pathLength: number;
    readonly stream: NtbStream;
    readonly portfolio: NtbPortfolio;
  }): boolean {
    const streamSelected =
      params.portfolio !== 'DIRECT_SALES' && params.stream !== 'BOTH';
    return params.scope.isWholeBookLogin && params.pathLength === 0 && !streamSelected;
  }

  computeSummary(params: {
    readonly asOfDate: string;
    readonly scope: NtbScopeContext;
    readonly portfolio: NtbPortfolio;
    readonly stream: NtbStream;
    readonly units: readonly NtbUnit[];
    readonly roleSummaries: readonly NtbRoleSummaryRow[];
  }): NtbSummaryResult {
    const { asOfDate, scope, portfolio, stream, units, roleSummaries } = params;
    const levels = this.resolveLevels(scope.roleCode, portfolio);
    const listLevel = levels[0] ?? 'RBH';
    const levelLbl = this.levelLabel(listLevel);

    const wholeBookFigures = this.showsWholeBookFigures({
      scope,
      pathLength: 0,
      stream,
      portfolio,
    });

    const totalRaw = this.sumRawMetrics(
      units.map((u) => this.resolveUnitMetrics(u, 'Branch')),
    );
    const totalMetrics = this.enrichMetrics(totalRaw);

    const groups = this.buildGroups(units, listLevel, 'Branch', true);
    const sorted = [...groups].sort((a, b) => {
      const diff = b.rawMetrics.ytd - a.rawMetrics.ytd;
      if (diff !== 0) return diff;
      return compareCodeUnits(a.label, b.label);
    });
    const top = sorted.slice(0, 8);

    const chartGroups: NtbChartGroupResult[] = top.map((g) => ({
      label: g.label,
      values: this.trendOf(g.rawMetrics, 'OPENED'),
      target: g.rawMetrics.tytd,
    }));

    const roles: NtbRoleCardResult[] =
      units.length === 0 || portfolio === 'DIRECT_SALES'
        ? []
        : this.buildRoles(units, roleSummaries, wholeBookFigures);

    return {
      asOfDate,
      metrics: totalMetrics,
      chart: {
        title: `Accounts opened — by ${levelLbl}`,
        subtitle: `${this.portfolioLabel(portfolio)} · top ${top.length} ${levelLbl}s of ${groups.length} by year to date · dashed line is YTD target`,
        groups: chartGroups,
      },
      roles,
    };
  }

  computeFilter(params: {
    readonly asOfDate: string;
    readonly scope: NtbScopeContext;
    readonly portfolio: NtbPortfolio;
    readonly stream: NtbStream;
    readonly measure: NtbMeasure;
    readonly roleKey: NtbRoleKey;
    readonly baseUnits: readonly NtbUnit[];
    readonly levels: readonly NtbLevel[];
    readonly path: readonly string[];
    readonly roleSummaries: readonly NtbRoleSummaryRow[];
  }): NtbFilterResult {
    const {
      asOfDate,
      scope,
      portfolio,
      stream,
      measure,
      roleKey,
      baseUnits,
      levels,
      path,
      roleSummaries,
    } = params;

    const isDirectSales = portfolio === 'DIRECT_SALES';
    const unitsAt = (depth: number): readonly NtbUnit[] => {
      const limit = Math.max(0, Math.min(depth, path.length, levels.length));
      if (limit === 0) return baseUnits;
      return baseUnits.filter((unit) => {
        for (let i = 0; i < limit; i += 1) {
          const lv = levels[i];
          const expected = path[i];
          if (lv && expected !== undefined && this.valueAt(unit, lv) !== expected) {
            return false;
          }
        }
        return true;
      });
    };

    const scoped = unitsAt(path.length);
    const listIndex = Math.max(0, Math.min(path.length, levels.length - 1));
    const listLevel = levels[listIndex] ?? 'SERVICE_CENTER';
    const hasChildren = listLevel === 'RBH_ANY' || listIndex < levels.length - 1;

    const wholeBookFigures = this.showsWholeBookFigures({
      scope,
      pathLength: path.length,
      stream,
      portfolio,
    });

    const totalRaw = this.sumRawMetrics(
      scoped.map((u) => this.resolveUnitMetrics(u, roleKey)),
    );
    const totalMetrics = this.enrichMetrics(totalRaw);

    const headName = this.resolveHeadName(scope, portfolio);
    const roleLabelText = this.roleLabel(roleKey);
    const portfolioLbl = this.portfolioLabel(portfolio);
    const deepestPathName = path.length > 0 ? path[path.length - 1] : undefined;
    const where = deepestPathName ?? (headName || portfolioLbl);

    const parentLevel = path.length > 0 ? levels[path.length - 1] : undefined;
    const firstScoped = scoped[0];
    const whereSub =
      path.length === 0
        ? `${portfolioLbl} · ${roleLabelText}`
        : !firstScoped || !parentLevel
          ? ''
          : this.subFor(firstScoped, parentLevel);

    const groups = this.buildGroups(scoped, listLevel, roleKey, hasChildren);
    const sortedGroups = [...groups].sort((a, b) => {
      const diff = this.leadOf(b.rawMetrics, measure) - this.leadOf(a.rawMetrics, measure);
      if (diff !== 0) return diff;
      return compareCodeUnits(a.label, b.label);
    });

    const topChartGroups: NtbChartGroupResult[] = sortedGroups.slice(0, 8).map((g) => ({
      label: g.label,
      values: this.trendOf(g.rawMetrics, measure),
      target: g.rawMetrics.tytd,
    }));

    const listLevelLbl = this.levelLabel(listLevel);
    const chartSubtitle =
      sortedGroups.length > 8
        ? `Top 8 ${listLevelLbl}s of ${sortedGroups.length} · dashed line is YTD target`
        : 'dashed line is YTD target';

    const filters: NtbFilterDropdownResult[] = [];
    for (let i = 0; i <= path.length && i < levels.length; i += 1) {
      const lv = levels[i];
      if (!lv) continue;
      const choiceSet = new Set<string>();
      for (const unit of unitsAt(i)) {
        choiceSet.add(this.valueAt(unit, lv));
      }
      const choices = [...choiceSet].sort(compareCodeUnits);
      if (choices.length === 0) continue;
      const lvLbl = this.levelLabel(lv);
      filters.push({
        level: this.wireLevel(lv),
        idKey: this.idKeyForLevel(lv),
        label: lvLbl,
        allLabel: `All ${lvLbl}s`,
        selectedId: i < path.length ? (path[i] ?? '') : '',
        options: choices.map((c) => ({ id: c, name: c })),
      });
    }

    const accordions = this.buildAccordions({
      scoped,
      measure,
      roleKey,
      isDirectSales,
    });

    const measureLbl = measure === 'OPENED' ? 'Accounts Opened' : 'Accounts Funded';
    const listItems: NtbListItemResult[] = sortedGroups.map((g) => {
      const firstUnit = g.units[0];
      const tip =
        listLevel === 'SERVICE_CENTER' &&
        !isDirectSales &&
        firstUnit &&
        firstUnit.kind === 'service_center'
          ? buildServiceCenterTip(firstUnit)
          : '';
      return {
        id: g.label,
        name: g.label,
        subtitle: g.sub,
        unitCount: g.units.length,
        hasChildren: g.deeper,
        tip,
        metrics: g.metrics,
      };
    });

    const roles: NtbRoleCardResult[] = isDirectSales
      ? []
      : this.buildRoles(scoped, roleSummaries, wholeBookFigures);

    return {
      asOfDate,
      context: {
        headName,
        measure,
        roleLabel: roleLabelText,
        where,
        whereSub,
        isDirectSales,
        showsWholeBookFigures: wholeBookFigures,
        unitCount: scoped.length,
      },
      metrics: totalMetrics,
      filters,
      chart: {
        subtitle: chartSubtitle,
        groups: topChartGroups,
      },
      accordions,
      list: {
        heading: `${measureLbl} · ${roleLabelText} · BY ${listLevelLbl}`.toUpperCase(),
        idKey: this.idKeyForLevel(listLevel),
        items: listItems,
      },
      roles,
    };
  }

  private resolveHeadName(scope: NtbScopeContext, portfolio: NtbPortfolio): string {
    if (portfolio === 'DIRECT_SALES') {
      return '';
    }
    if (!scope.isWholeBookLogin) {
      return scope.person;
    }
    switch (portfolio) {
      case 'ALL':
        return NTB_HEAD_ALL;
      case 'RETAIL':
        return NTB_HEAD_RETAIL;
      case 'SME':
        return NTB_HEAD_SME;
    }
  }

  private buildGroups(
    units: readonly NtbUnit[],
    level: NtbLevel,
    roleKey: NtbRoleKey,
    deeper: boolean,
  ): NtbGroupAggregate[] {
    const byName = new Map<string, NtbUnit[]>();
    for (const unit of units) {
      const key = this.valueAt(unit, level);
      const bucket = byName.get(key);
      if (bucket) {
        bucket.push(unit);
      } else {
        byName.set(key, [unit]);
      }
    }

    const result: NtbGroupAggregate[] = [];
    for (const [label, bucket] of byName.entries()) {
      const first = bucket[0];
      if (!first) continue;
      const rawMetrics = this.sumRawMetrics(
        bucket.map((u) => this.resolveUnitMetrics(u, roleKey)),
      );
      result.push({
        label,
        sub: this.subFor(first, level),
        level,
        units: bucket,
        rawMetrics,
        metrics: this.enrichMetrics(rawMetrics),
        deeper,
      });
    }
    return result;
  }

  private buildAccordions(params: {
    readonly scoped: readonly NtbUnit[];
    readonly measure: NtbMeasure;
    readonly roleKey: NtbRoleKey;
    readonly isDirectSales: boolean;
  }): readonly NtbAccordionResult[] {
    const { scoped, measure, roleKey, isDirectSales } = params;
    const measureLbl = measure === 'OPENED' ? 'Accounts Opened' : 'Accounts Funded';

    const withMetrics = scoped.map((unit) => {
      const m = this.resolveUnitMetrics(unit, roleKey);
      return {
        unit,
        lead: this.leadOf(m, measure),
        shortfall: this.shortfallOf(m, measure),
      };
    });

    const topUnits = [...withMetrics]
      .sort((a, b) => {
        const diff = b.lead - a.lead;
        if (diff !== 0) return diff;
        return a.unit.sortOrder - b.unit.sortOrder;
      })
      .slice(0, 10);

    const behindUnits = withMetrics
      .filter((entry) => entry.shortfall < 0)
      .sort((a, b) => {
        const diff = a.shortfall - b.shortfall;
        if (diff !== 0) return diff;
        return a.unit.sortOrder - b.unit.sortOrder;
      });

    const totalShortfall = behindUnits.reduce((sum, entry) => sum + entry.shortfall, 0);

    const topRows: NtbAccordionRowResult[] = topUnits.map((entry) => ({
      name: entry.unit.name,
      subtitle: this.accordionSubtitleFor(entry.unit),
      value: entry.lead,
      negTone: false,
      tip:
        !isDirectSales && entry.unit.kind === 'service_center'
          ? buildServiceCenterTip(entry.unit)
          : '',
    }));

    const behindRows: NtbAccordionRowResult[] = behindUnits.slice(0, 6).map((entry) => ({
      name: entry.unit.name,
      subtitle: this.accordionSubtitleFor(entry.unit),
      value: entry.shortfall,
      negTone: true,
      tip:
        !isDirectSales && entry.unit.kind === 'service_center'
          ? buildServiceCenterTip(entry.unit)
          : '',
    }));

    const unitNounPlural = isDirectSales ? 'officers' : 'branches';

    return [
      {
        id: 'top',
        title: isDirectSales ? 'Top 10 officers' : `Top ${topUnits.length} branches`,
        subtitle: `${measureLbl} · year to date`,
        value: topUnits[0]?.lead ?? 0,
        caption: isDirectSales ? 'Top officer' : 'Biggest branch',
        negTone: false,
        footer: `${formatWholeCount(scoped.length)} ${unitNounPlural} in view`,
        rows: topRows,
      },
      {
        id: 'behind',
        title: 'Behind target',
        subtitle: `${formatWholeCount(behindUnits.length)} of ${formatWholeCount(scoped.length)} ${unitNounPlural} short of YTD target`,
        value: totalShortfall,
        caption: 'Total shortfall',
        negTone: true,
        footer: 'Accounts short of target',
        rows: behindRows,
      },
    ];
  }

  private buildRoles(
    scoped: readonly NtbUnit[],
    roleSummaries: readonly NtbRoleSummaryRow[],
    wholeBookFigures: boolean,
  ): NtbRoleCardResult[] {
    return roleSummaries.map((row) => {
      const rk = this.sheetRoleToKey(row.role);
      const metrics = this.sumRawMetrics(
        scoped.map((u) => this.resolveUnitMetrics(u, rk)),
      );
      return {
        role: row.role,
        metrics,
        headCount: wholeBookFigures ? row.headCount : null,
        zeroBalance: wholeBookFigures ? row.zeroBalance : null,
        prodMtd: wholeBookFigures ? row.prodMtd : null,
        prodYtd: wholeBookFigures ? row.prodYtd : null,
      };
    });
  }
}
