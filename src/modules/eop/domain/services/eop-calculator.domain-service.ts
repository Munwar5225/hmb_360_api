import {
  type EopAccountType,
  type EopChildReportType,
  type EopPortfolio,
  streamToDisplayLabel,
  visibleEopChildReportsForPortfolio,
} from '../../../../shared/domain/hierarchy-policy';
import { buildBranchHierarchyTip } from '../../../../shared/domain/hierarchy-tip.builder';
import {
  computePerBranch,
  computeVariance,
  round1,
  round2,
  safeAchievementPct,
  safeGrowthPct,
  safeSharePct,
} from '../../../../shared/domain/numeric.utils';
import {
  type BalanceBaseInputs,
  type BalanceVector20,
  type BaseAccountType,
  type ColumnLabelsMap,
  EOP_ACCOUNT_GROUP_LABELS,
  type EopAccordion,
  type EopAccordionRow,
  type EopAccountSummaryItem,
  type EopBranchPerformanceRow,
  type EopBranchRecord,
  type EopBreakdownItem,
  type EopChildReportSummaryItem,
  type EopChildRowAggregate,
  type EopFilterGroup,
  type EopFilterMainCard,
  type EopFilterResult,
  type EopGraphChart,
  type EopGraphSeries,
  type EopLevelGraph,
  type EopListIdKey,
  type EopListItem,
  type EopPortfolioExtrasAggregate,
  type EopSnapshotRecord,
  type EopSummaryGraph,
  type EopSummaryRawData,
  type EopSummaryResult,
  type GrowthPctMap,
  ZERO_BALANCE_BASE,
} from '../entities/eop.entities';

const SUMMARY_GRAPH_TABS = [
  'Total CA',
  'Total SA',
  'Total HCS',
  'Total TD',
  'Total CASA',
] as const;

const SUMMARY_SERIES_SPECS: ReadonlyArray<{
  readonly key: EopAccountType;
  readonly name: string;
  readonly color: string;
}> = [
  { key: 'TOTAL', name: 'Total Deposits', color: '#047857' },
  { key: 'CA', name: 'Total CA', color: '#059669' },
  { key: 'SA', name: 'Total SA', color: '#3867D6' },
  { key: 'HCS', name: 'Total HCS', color: '#C98A04' },
  { key: 'TD', name: 'Total TD', color: '#7C4DDB' },
  { key: 'CASA', name: 'Total CASA', color: '#0D9488' },
];

const SUMMARY_ACCOUNT_SPECS: ReadonlyArray<{
  readonly key: Exclude<EopAccountType, 'TOTAL'>;
  readonly id: EopAccountSummaryItem['id'];
  readonly name: string;
}> = [
  { key: 'CA', id: 'ca', name: 'Current Account' },
  { key: 'SA', id: 'sa', name: 'Savings Account' },
  { key: 'HCS', id: 'hcs', name: 'HCS' },
  { key: 'TD', id: 'td', name: 'Term Deposit' },
  { key: 'CASA', id: 'casa', name: 'CASA' },
];

const BREAKDOWN_SPECS: ReadonlyArray<{
  readonly key: BaseAccountType;
  readonly id: EopBreakdownItem['id'];
  readonly name: EopBreakdownItem['name'];
}> = [
  { key: 'CA', id: 'ca', name: 'CA' },
  { key: 'SA', id: 'sa', name: 'SA' },
  { key: 'HCS', id: 'hcs', name: 'HCS' },
  { key: 'TD', id: 'td', name: 'TD' },
];

const TOP_BRANCHES_LIMIT = 10;
const BEHIND_BASE_LIMIT = 6;

export interface BuildFilterResultInput {
  readonly snapshot: EopSnapshotRecord;
  readonly portfolio: EopPortfolio;
  readonly accountsType: EopAccountType;
  readonly openedNodeName: string;
  readonly openedNodeSubtitle: string;
  readonly isWholeBook: boolean;
  readonly filters: readonly EopFilterGroup[];
  readonly nodeBranchCount: number;
  readonly nodeBalances: BalanceBaseInputs;
  readonly listIdKey: EopListIdKey;
  readonly children: readonly EopChildRowAggregate[];
  readonly childrenHaveChildren: boolean;
  readonly scopedBranches: readonly EopBranchPerformanceRow[];
  readonly extras: EopPortfolioExtrasAggregate;
}

/**
 * Pure Domain Calculation Engine for EOP Summary & EOP Drill-Down.
 * Contains zero NestJS, HTTP, or SQLite dependencies.
 */
export class EopCalculatorDomainService {
  /**
   * Builds a deterministic 20-column balance vector from the 13 base additive columns,
   * deriving the 7 movement/variance columns from the rounded bases to avoid float drift.
   */
  buildBalanceVector(input: BalanceBaseInputs): BalanceVector20 {
    const dec25 = round2(input.dec25);
    const mar26 = round2(input.mar26);
    const jun26 = round2(input.jun26);
    const mstart = round2(input.mstart);
    const lwd = round2(input.lwd);
    const cur = round2(input.cur);
    const target = round2(input.target);
    const spDec = round2(input.spDec);
    const spAug = round2(input.spAug);
    const ftmSep = round2(input.ftmSep);
    const ftmOct = round2(input.ftmOct);
    const ytdSep = round2(input.ytdSep);
    const ytdOct = round2(input.ytdOct);

    return {
      dec25,
      mar26,
      jun26,
      mstart,
      lwd,
      cur,
      target,
      odc: round2(cur - lwd),
      mtd: round2(cur - mstart),
      ytd: round2(cur - dec25),
      variance: computeVariance(cur, target),
      spDec,
      spAug,
      ftmSep,
      ftmOct,
      ytdSep,
      ytdOct,
      mtdAvg: round2(ftmOct - ftmSep),
      ytdAvg: round2(ytdOct - spDec),
      ytdAugAvg: round2(ytdOct - spAug),
    };
  }

  /** Sums multiple base balance inputs into a single aggregated base vector. */
  sumBaseInputs(vectors: readonly BalanceBaseInputs[]): BalanceBaseInputs {
    let dec25 = 0;
    let mar26 = 0;
    let jun26 = 0;
    let mstart = 0;
    let lwd = 0;
    let cur = 0;
    let target = 0;
    let spDec = 0;
    let spAug = 0;
    let ftmSep = 0;
    let ftmOct = 0;
    let ytdSep = 0;
    let ytdOct = 0;

    for (const v of vectors) {
      dec25 += v.dec25;
      mar26 += v.mar26;
      jun26 += v.jun26;
      mstart += v.mstart;
      lwd += v.lwd;
      cur += v.cur;
      target += v.target;
      spDec += v.spDec;
      spAug += v.spAug;
      ftmSep += v.ftmSep;
      ftmOct += v.ftmOct;
      ytdSep += v.ytdSep;
      ytdOct += v.ytdOct;
    }

    return {
      dec25,
      mar26,
      jun26,
      mstart,
      lwd,
      cur,
      target,
      spDec,
      spAug,
      ftmSep,
      ftmOct,
      ytdSep,
      ytdOct,
    };
  }

  /**
   * Computes the 6 signed growth percentages (`odc`, `mtd`, `ytd`, `variance`, `mtdAvg`, `ytdAvg`).
   * Omits any key whose denominator base column is 0.
   */
  computeGrowthPctMap(values: BalanceVector20): GrowthPctMap {
    const out: Partial<Record<keyof GrowthPctMap, number>> = {};

    const odcPct = safeGrowthPct(values.odc, values.lwd);
    if (odcPct !== undefined) out.odc = odcPct;

    const mtdPct = safeGrowthPct(values.mtd, values.mstart);
    if (mtdPct !== undefined) out.mtd = mtdPct;

    const ytdPct = safeGrowthPct(values.ytd, values.dec25);
    if (ytdPct !== undefined) out.ytd = ytdPct;

    const variancePct = safeGrowthPct(values.variance, values.target);
    if (variancePct !== undefined) out.variance = variancePct;

    const mtdAvgPct = safeGrowthPct(values.mtdAvg, values.ftmSep);
    if (mtdAvgPct !== undefined) out.mtdAvg = mtdAvgPct;

    const ytdAvgPct = safeGrowthPct(values.ytdAvg, values.spDec);
    if (ytdAvgPct !== undefined) out.ytdAvg = ytdAvgPct;

    return out;
  }

  /** Builds portfolio-scoped child report entries shown below the Hero card on EOP Home. */
  buildChildReports(portfolio: EopPortfolio): readonly EopChildReportSummaryItem[] {
    const visible = visibleEopChildReportsForPortfolio(portfolio);
    return visible.map((id) => this.describeChildReport(id, portfolio));
  }

  /** Builds the complete server-calculated response for `GET /eop_report/summary`. */
  buildSummaryResult(params: {
    readonly snapshot: EopSnapshotRecord;
    readonly portfolio: EopPortfolio;
    readonly raw: EopSummaryRawData;
  }): EopSummaryResult {
    const { snapshot, portfolio, raw } = params;
    const childReports = this.buildChildReports(portfolio);

    if (raw.branchCount <= 0) {
      return {
        asOfDate: snapshot.asOfDate,
        totalDeposit: {
          eop: 0,
          target: 0,
          achievementPct: 0,
          odc: 0,
          mtd: 0,
          ytd: 0,
          variance: 0,
          breakdown: [],
        },
        childReports,
        graph: {
          tabs: [...SUMMARY_GRAPH_TABS],
          charts: [],
        },
        accounts: [],
      };
    }

    const caVec = this.buildBalanceVector(raw.books.CA);
    const saVec = this.buildBalanceVector(raw.books.SA);
    const hcsVec = this.buildBalanceVector(raw.books.HCS);
    const tdVec = this.buildBalanceVector(raw.books.TD);
    const casaVec = this.buildBalanceVector(this.sumBaseInputs([raw.books.CA, raw.books.SA]));
    const totalVec = this.buildBalanceVector(
      this.sumBaseInputs([raw.books.CA, raw.books.SA, raw.books.HCS, raw.books.TD]),
    );

    const vectorsByBook: Readonly<Record<EopAccountType, BalanceVector20>> = {
      TOTAL: totalVec,
      CA: caVec,
      SA: saVec,
      HCS: hcsVec,
      TD: tdVec,
      CASA: casaVec,
    };

    const totalGrowth = this.computeGrowthPctMap(totalVec);
    const breakdown: EopBreakdownItem[] = BREAKDOWN_SPECS.map((spec) => ({
      id: spec.id,
      name: spec.name,
      sharePct: safeSharePct(vectorsByBook[spec.key].cur, totalVec.cur, 2),
    }));

    const perBranch = computePerBranch({
      currentTotal: totalVec.cur,
      baseTotal: totalVec.dec25,
      branchCount: raw.branchCount,
      baseLabel: snapshot.columnLabels.dec25,
    });

    const accounts: EopAccountSummaryItem[] = SUMMARY_ACCOUNT_SPECS.map((spec) => {
      const vec = vectorsByBook[spec.key];
      const pct = this.computeGrowthPctMap(vec);
      return {
        id: spec.id,
        name: spec.name,
        eop: vec.cur,
        target: vec.target,
        achievementPct: safeAchievementPct(vec.cur, vec.target),
        odc: vec.odc,
        ...(pct.odc !== undefined ? { odcPct: pct.odc } : {}),
        mtd: vec.mtd,
        ...(pct.mtd !== undefined ? { mtdPct: pct.mtd } : {}),
        ytd: vec.ytd,
        ...(pct.ytd !== undefined ? { ytdPct: pct.ytd } : {}),
        variance: vec.variance,
        ...(pct.variance !== undefined ? { variancePct: pct.variance } : {}),
      };
    });

    const graph = this.buildSummaryGraph(snapshot.columnLabels, vectorsByBook);

    return {
      asOfDate: snapshot.asOfDate,
      totalDeposit: {
        eop: totalVec.cur,
        target: totalVec.target,
        achievementPct: safeAchievementPct(totalVec.cur, totalVec.target),
        odc: totalVec.odc,
        ...(totalGrowth.odc !== undefined ? { odcPct: totalGrowth.odc } : {}),
        mtd: totalVec.mtd,
        ...(totalGrowth.mtd !== undefined ? { mtdPct: totalGrowth.mtd } : {}),
        ytd: totalVec.ytd,
        ...(totalGrowth.ytd !== undefined ? { ytdPct: totalGrowth.ytd } : {}),
        variance: totalVec.variance,
        ...(totalGrowth.variance !== undefined ? { variancePct: totalGrowth.variance } : {}),
        ...(perBranch !== undefined ? { perBranch } : {}),
        breakdown,
      },
      childReports,
      graph,
      accounts,
    };
  }

  /** Builds the complete server-calculated response for `POST /eop_report/filter`. */
  buildFilterResult(input: BuildFilterResultInput): EopFilterResult {
    const { snapshot, portfolio, accountsType } = input;
    const isDirectSales = portfolio === 'DIRECT_SALES';
    const nodeValues =
      input.nodeBranchCount > 0
        ? this.buildBalanceVector(input.nodeBalances)
        : this.buildBalanceVector(ZERO_BALANCE_BASE);
    const nodeGrowth = this.computeGrowthPctMap(nodeValues);

    const perBranch = computePerBranch({
      currentTotal: nodeValues.cur,
      baseTotal: nodeValues.dec25,
      branchCount: input.nodeBranchCount,
      baseLabel: snapshot.columnLabels.dec25,
    });

    const mainCard: EopFilterMainCard = {
      subtitle: input.openedNodeSubtitle,
      branchCount: input.nodeBranchCount,
      achievementPct: safeAchievementPct(nodeValues.cur, nodeValues.target),
      ...(perBranch !== undefined ? { perBranch } : {}),
      values: nodeValues,
      growthPct: nodeGrowth,
    };

    const graph: EopLevelGraph = {
      title: input.openedNodeName,
      charts:
        input.nodeBranchCount > 0
          ? this.buildFilterCharts(snapshot.columnLabels, input.openedNodeName, nodeValues)
          : [],
    };

    const accordions = this.buildAccordions({
      snapshot,
      accountsType,
      isDirectSales,
      isWholeBook: input.isWholeBook,
      openedNodeName: input.openedNodeName,
      branchCount: input.nodeBranchCount,
      scopedBranches: input.scopedBranches,
      extras: input.extras,
    });

    const includePerBranchOnItems = input.listIdKey === 'rbh_id';
    const items: EopListItem[] = input.children
      .map((child) => {
        const values = this.buildBalanceVector(child.balances);
        const growthPct = this.computeGrowthPctMap(values);
        const itemPerBranch = includePerBranchOnItems
          ? computePerBranch({
              currentTotal: values.cur,
              baseTotal: values.dec25,
              branchCount: child.branchCount,
              baseLabel: snapshot.columnLabels.dec25,
            })
          : undefined;
        const tip =
          !input.childrenHaveChildren && child.leafBranch
            ? this.buildHierarchyTip(child.leafBranch)
            : undefined;

        return {
          id: child.id,
          name: child.name,
          subtitle: child.subtitle,
          hasChildren: input.childrenHaveChildren,
          branchCount: child.branchCount,
          ...(tip !== undefined ? { tip } : {}),
          ...(itemPerBranch !== undefined ? { perBranch: itemPerBranch } : {}),
          values,
          growthPct,
        };
      })
      .sort((a, b) => b.values.cur - a.values.cur || a.name.localeCompare(b.name));

    return {
      asOfDate: snapshot.asOfDate,
      columnLabels: snapshot.columnLabels,
      filters: input.filters,
      mainCard,
      graph,
      accordions,
      list: {
        idKey: input.listIdKey,
        items,
      },
    };
  }

  /** Builds the exact `ⓘ` hierarchy tip for a branch (omitted on Direct Sales). */
  buildHierarchyTip(branch: EopBranchRecord): string | undefined {
    if (branch.portfolio === 'DIRECT_SALES') {
      return undefined;
    }

    const streamLabel = streamToDisplayLabel(branch.stream);

    if (branch.portfolio === 'SME') {
      return buildBranchHierarchyTip({
        area: branch.areaName || branch.region,
        hubManager: branch.clusterName,
        rbhSme: branch.rbhName,
        stream: streamLabel,
      });
    }

    if (branch.portfolio === 'DIPLOMATIC') {
      return buildBranchHierarchyTip({
        area: branch.areaName || branch.region,
        stream: streamLabel,
      });
    }

    return buildBranchHierarchyTip({
      area: branch.areaName,
      areaHead: branch.areaHeadName,
      clusterManager: branch.clusterName,
      rbh: branch.rbhName,
      stream: streamLabel,
    });
  }

  private describeChildReport(
    id: EopChildReportType,
    portfolio: EopPortfolio,
  ): EopChildReportSummaryItem {
    switch (id) {
      case 'movement':
        return {
          id,
          name: 'RBH YTD Movement',
          description: 'CA Campaign Tracker · YTD avg change from 26-Aug-26',
        };
      case 'flows':
        return {
          id,
          name: 'Inflow / Outflow',
          description: 'Top 5 Branch & Client Inflow / Outflow · ODC / MTD / YTD',
        };
      case 'week_on_week':
        return {
          id,
          name: 'Week on Week',
          description: 'Weekly Service Centre Performance Report',
        };
      case 'behind_base': {
        const managerTag =
          portfolio === 'SME' ? 'HM' : portfolio === 'RETAIL' ? 'CM' : 'CM / HM';
        return {
          id,
          name: 'Behind Base',
          description: `Behind Base Analysis · ${managerTag} & Service Center`,
        };
      }
    }
  }

  private buildSummaryGraph(
    labels: ColumnLabelsMap,
    vectorsByBook: Readonly<Record<EopAccountType, BalanceVector20>>,
  ): EopSummaryGraph {
    const eopSeries: EopGraphSeries[] = SUMMARY_SERIES_SPECS.map((spec) => {
      const v = vectorsByBook[spec.key];
      return {
        name: spec.name,
        color: spec.color,
        target: v.target,
        values: [v.dec25, v.mar26, v.jun26, v.mstart, v.lwd, v.cur],
      };
    });

    const mtdAvgSeries: EopGraphSeries[] = SUMMARY_SERIES_SPECS.map((spec) => {
      const v = vectorsByBook[spec.key];
      return {
        name: spec.name,
        color: spec.color,
        values: [v.ftmSep, v.ftmOct],
      };
    });

    const ytdAvgSeries: EopGraphSeries[] = SUMMARY_SERIES_SPECS.map((spec) => {
      const v = vectorsByBook[spec.key];
      return {
        name: spec.name,
        color: spec.color,
        values: [v.spDec, v.spAug, v.ytdSep, v.ytdOct],
      };
    });

    return {
      tabs: [...SUMMARY_GRAPH_TABS],
      charts: [
        {
          id: 'eop',
          name: 'EOP',
          labels: [
            labels.dec25,
            labels.mar26,
            labels.jun26,
            labels.mstart,
            labels.lwd,
            labels.cur,
          ],
          data: eopSeries,
        },
        {
          id: 'mtd_avg',
          name: 'MTD Avg',
          labels: [labels.ftmSep, labels.ftmOct],
          data: mtdAvgSeries,
        },
        {
          id: 'ytd_avg',
          name: 'YTD Avg',
          labels: [labels.spDec, labels.spAug, labels.ytdSep, labels.ytdOct],
          data: ytdAvgSeries,
        },
      ],
    };
  }

  private buildFilterCharts(
    labels: ColumnLabelsMap,
    seriesName: string,
    v: BalanceVector20,
  ): readonly EopGraphChart[] {
    return [
      {
        id: 'eop',
        name: 'EOP',
        labels: [
          labels.dec25,
          labels.mar26,
          labels.jun26,
          labels.mstart,
          labels.lwd,
          labels.cur,
        ],
        data: [
          {
            name: seriesName,
            target: v.target,
            values: [v.dec25, v.mar26, v.jun26, v.mstart, v.lwd, v.cur],
          },
        ],
      },
      {
        id: 'mtd_avg',
        name: 'MTD Avg',
        labels: [labels.ftmSep, labels.ftmOct],
        data: [
          {
            name: seriesName,
            values: [v.ftmSep, v.ftmOct],
          },
        ],
      },
      {
        id: 'ytd_avg',
        name: 'YTD Avg',
        labels: [labels.spDec, labels.spAug, labels.ytdSep, labels.ytdOct],
        data: [
          {
            name: seriesName,
            values: [v.spDec, v.spAug, v.ytdSep, v.ytdOct],
          },
        ],
      },
    ];
  }

  private buildAccordions(params: {
    readonly snapshot: EopSnapshotRecord;
    readonly accountsType: EopAccountType;
    readonly isDirectSales: boolean;
    readonly isWholeBook: boolean;
    readonly openedNodeName: string;
    readonly branchCount: number;
    readonly scopedBranches: readonly EopBranchPerformanceRow[];
    readonly extras: EopPortfolioExtrasAggregate;
  }): readonly EopAccordion[] {
    const {
      snapshot,
      accountsType,
      isDirectSales,
      isWholeBook,
      openedNodeName,
      branchCount,
      scopedBranches,
      extras,
    } = params;

    const unitSingle = isDirectSales ? 'RSM' : 'branch';
    const unitPlural = isDirectSales ? 'RSMs' : 'branches';
    const groupLabel = EOP_ACCOUNT_GROUP_LABELS[accountsType];

    // 1. Top branches (or RSMs)
    const sortedByCur = [...scopedBranches].sort(
      (a, b) => b.cur - a.cur || a.branch.name.localeCompare(b.branch.name),
    );
    const topRows: EopAccordionRow[] = sortedByCur.slice(0, TOP_BRANCHES_LIMIT).map((row) => {
      const tip = this.buildHierarchyTip(row.branch);
      const areaContext = row.branch.areaName || row.branch.region;
      return {
        name: row.branch.name,
        subtitle: areaContext ? `${row.branch.code} · ${areaContext}` : row.branch.code,
        value: round2(row.cur),
        ...(tip !== undefined ? { tip } : {}),
      };
    });
    const topTitle =
      branchCount === 1
        ? `The one ${unitSingle}`
        : branchCount > 1 && branchCount <= TOP_BRANCHES_LIMIT
          ? `All ${branchCount} ${unitPlural}`
          : `Top ${TOP_BRANCHES_LIMIT} ${unitPlural}`;

    const topBranchesAccordion: EopAccordion = {
      id: 'top_branches',
      title: topTitle,
      subtitle: `${groupLabel} · ${snapshot.columnLabels.cur}`,
      value: sortedByCur[0] ? round2(sortedByCur[0].cur) : 0,
      caption: isDirectSales ? 'Biggest RSM' : 'Biggest branch',
      footer: `${branchCount} ${branchCount === 1 ? unitSingle : unitPlural} in view`,
      rows: topRows,
    };

    // 2. Behind base (branches where ytd < 0, i.e., cur < dec25)
    const behindAll = scopedBranches
      .filter((row) => row.ytd < 0)
      .sort((a, b) => a.ytd - b.ytd || a.branch.name.localeCompare(b.branch.name));
    const totalShortfall = round2(behindAll.reduce((sum, row) => sum + row.ytd, 0));
    const behindRows: EopAccordionRow[] = behindAll.slice(0, BEHIND_BASE_LIMIT).map((row) => {
      const tip = this.buildHierarchyTip(row.branch);
      const areaContext = row.branch.areaName || row.branch.region;
      return {
        name: row.branch.name,
        subtitle: areaContext ? `${row.branch.code} · ${areaContext}` : row.branch.code,
        value: round2(row.ytd),
        negTone: true,
        ...(tip !== undefined ? { tip } : {}),
      };
    });

    const behindBaseAccordion: EopAccordion = {
      id: 'behind_base',
      title: 'Behind base',
      subtitle: `${behindAll.length} of ${branchCount} ${unitPlural} below their 31-Dec base`,
      value: totalShortfall,
      caption: 'Total shortfall',
      negTone: true,
      footer: 'Worked out from this book',
      rows: behindRows,
    };

    // 3. NTB accounts
    const ntbDay = Math.trunc(extras.ntbDay);
    const ntbMtd = Math.trunc(extras.ntbMtd);
    const ntbYtd = Math.trunc(extras.ntbYtd);
    const ntbTargetYtd = Math.trunc(extras.ntbTargetYtd);
    const ntbVarianceYtd = ntbYtd - ntbTargetYtd;
    const ntbAchPct = safeAchievementPct(ntbYtd, ntbTargetYtd, 1);
    const ntbAsOfLabel = snapshot.ntbAsOfLabel || snapshot.columnLabels.lwd;

    const ntbRows: EopAccordionRow[] =
      branchCount <= 0
        ? []
        : [
            { name: 'Accounts opened today', subtitle: '', value: ntbDay, type: 'count' },
            { name: 'Opened MTD', subtitle: '', value: ntbMtd, type: 'count' },
            { name: 'Opened YTD', subtitle: '', value: ntbYtd, type: 'count' },
            {
              name: 'Target YTD',
              subtitle: `${round1(ntbAchPct).toFixed(1)}% of target`,
              value: ntbTargetYtd,
              type: 'count',
            },
            {
              name: 'Variance YTD',
              subtitle: 'from the sheet',
              value: ntbVarianceYtd,
              type: 'count',
              negTone: true,
            },
          ];

    const ntbAccordion: EopAccordion = {
      id: 'ntb',
      title: 'NTB accounts',
      subtitle: `New accounts as of ${ntbAsOfLabel}`,
      value: branchCount <= 0 ? 0 : ntbYtd,
      caption: 'Opened YTD',
      type: 'count',
      footer: `NTB Performance › SC sheet · ${extras.matchedBranchCount} of ${branchCount} ${unitPlural} in view`,
      rows: ntbRows,
    };

    // 4 & 5. CA portfolio & SA portfolio (ETB / NTB breakdown)
    const casaDatePart = snapshot.casaSummaryDate ? ` ${snapshot.casaSummaryDate}` : '';
    const casaFooter = `CASA Portfolio Summary${casaDatePart} · PKR Mn${isWholeBook ? ' · whole book' : ''}`;

    const caPortfolioAccordion = this.buildCasaPortfolioAccordion({
      id: 'ca_portfolio',
      title: 'CA portfolio',
      caption: 'Total CA',
      totalRowName: 'Total CA',
      openedNodeName,
      footer: casaFooter,
      branchCount,
      etb: extras.caEtb,
      ntb: extras.caNtb,
      ytdEtb: extras.caYtdEtb,
      ytdNtb: extras.caYtdNtb,
    });

    const saPortfolioAccordion = this.buildCasaPortfolioAccordion({
      id: 'sa_portfolio',
      title: 'SA portfolio',
      caption: 'Total saving',
      totalRowName: 'Total saving',
      openedNodeName,
      footer: casaFooter,
      branchCount,
      etb: extras.saEtb,
      ntb: extras.saNtb,
      ytdEtb: extras.saYtdEtb,
      ytdNtb: extras.saYtdNtb,
    });

    return [
      topBranchesAccordion,
      behindBaseAccordion,
      ntbAccordion,
      caPortfolioAccordion,
      saPortfolioAccordion,
    ];
  }

  private buildCasaPortfolioAccordion(params: {
    readonly id: 'ca_portfolio' | 'sa_portfolio';
    readonly title: string;
    readonly caption: string;
    readonly totalRowName: string;
    readonly openedNodeName: string;
    readonly footer: string;
    readonly branchCount: number;
    readonly etb: number;
    readonly ntb: number;
    readonly ytdEtb: number;
    readonly ytdNtb: number;
  }): EopAccordion {
    const etb = round2(params.etb);
    const ntb = round2(params.ntb);
    const total = round2(etb + ntb);
    const ytdEtb = round2(params.ytdEtb);
    const ytdNtb = round2(params.ytdNtb);
    const ntbSharePct = safeSharePct(ntb, total, 1);

    const rows: EopAccordionRow[] =
      params.branchCount <= 0
        ? []
        : [
            { name: 'Existing customers', subtitle: 'ETB', value: etb },
            {
              name: 'Brought in this year',
              subtitle: `NTB · ${round1(ntbSharePct).toFixed(1)}% of the book`,
              value: ntb,
            },
            { name: params.totalRowName, subtitle: 'EOP balance', value: total },
            { name: 'YTD ETB', subtitle: '', value: ytdEtb, negTone: true },
            { name: 'YTD NTB', subtitle: '', value: ytdNtb, negTone: true },
          ];

    return {
      id: params.id,
      title: params.title,
      subtitle: `CASA Portfolio Summary · ${params.openedNodeName}`,
      value: params.branchCount <= 0 ? 0 : total,
      caption: params.caption,
      footer: params.footer,
      rows,
    };
  }
}
