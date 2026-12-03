import { Injectable } from '@nestjs/common';
import { type PerBranchMetrics } from '../../../../shared/domain/numeric.utils';
import {
  type BalanceVector20,
  type ColumnLabelsMap,
  type EopAccordion,
  type EopAccordionRow,
  type EopFilterResult,
  type EopGraphChart,
  type EopGraphSeries,
  type EopListItem,
  type EopSummaryResult,
  type GrowthPctMap,
} from '../../domain/entities/eop.entities';

export interface EopSummaryWireResponse {
  readonly as_of_date: string;
  readonly total_deposit: {
    readonly eop: number;
    readonly target: number;
    readonly achievement_pct: number;
    readonly odc: number;
    readonly odc_pct?: number;
    readonly mtd: number;
    readonly mtd_pct?: number;
    readonly ytd: number;
    readonly ytd_pct?: number;
    readonly variance: number;
    readonly variance_pct?: number;
    readonly per_branch?: PerBranchMetrics;
    readonly breakdown: ReadonlyArray<{
      readonly id: string;
      readonly name: string;
      readonly share_pct: number;
    }>;
  };
  readonly child_reports: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly description: string;
  }>;
  readonly graph: {
    readonly tabs: readonly string[];
    readonly charts: readonly EopGraphChartWire[];
  };
  readonly accounts: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly eop: number;
    readonly target: number;
    readonly achievement_pct: number;
    readonly odc: number;
    readonly odc_pct?: number;
    readonly mtd: number;
    readonly mtd_pct?: number;
    readonly ytd: number;
    readonly ytd_pct?: number;
    readonly variance: number;
    readonly variance_pct?: number;
  }>;
}

export interface EopGraphSeriesWire {
  readonly name: string;
  readonly color?: string;
  readonly target?: number;
  readonly values: readonly number[];
}

export interface EopGraphChartWire {
  readonly id: string;
  readonly name: string;
  readonly labels: readonly string[];
  readonly data: readonly EopGraphSeriesWire[];
}

export interface EopAccordionRowWire {
  readonly name: string;
  readonly subtitle: string;
  readonly value: number;
  readonly type?: string;
  readonly neg_tone?: boolean;
  readonly tip?: string;
}

export interface EopAccordionWire {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly value: number;
  readonly caption: string;
  readonly type?: string;
  readonly neg_tone?: boolean;
  readonly footer?: string;
  readonly rows: readonly EopAccordionRowWire[];
}

export interface EopListItemWire {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly has_children: boolean;
  readonly branch_count: number;
  readonly tip?: string;
  readonly per_branch?: PerBranchMetrics;
  readonly values: BalanceVector20;
  readonly growth_pct?: GrowthPctMap;
}

export interface EopFilterWireResponse {
  readonly as_of_date: string;
  readonly column_labels: ColumnLabelsMap;
  readonly filters: ReadonlyArray<{
    readonly level: string;
    readonly label: string;
    readonly all_label: string;
    readonly selected_id: string;
    readonly options: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  }>;
  readonly main_card: {
    readonly subtitle: string;
    readonly branch_count: number;
    readonly achievement_pct: number;
    readonly per_branch?: PerBranchMetrics;
    readonly values: BalanceVector20;
    readonly growth_pct?: GrowthPctMap;
  };
  readonly graph: {
    readonly title: string;
    readonly charts: readonly EopGraphChartWire[];
  };
  readonly accordions: readonly EopAccordionWire[];
  readonly list: {
    readonly id_key: string;
    readonly items: readonly EopListItemWire[];
  };
}

/**
 * Serializes pure EOP domain results to the exact payload-optimized wire JSON
 * expected by Flutter's `EopSummaryMapper` and `EopFilterMapper` (zero legacy fields).
 */
@Injectable()
export class EopResponsePresenter {
  presentSummary(result: EopSummaryResult): EopSummaryWireResponse {
    const td = result.totalDeposit;
    return {
      as_of_date: result.asOfDate,
      total_deposit: {
        eop: td.eop,
        target: td.target,
        achievement_pct: td.achievementPct,
        odc: td.odc,
        ...(td.odcPct !== undefined ? { odc_pct: td.odcPct } : {}),
        mtd: td.mtd,
        ...(td.mtdPct !== undefined ? { mtd_pct: td.mtdPct } : {}),
        ytd: td.ytd,
        ...(td.ytdPct !== undefined ? { ytd_pct: td.ytdPct } : {}),
        variance: td.variance,
        ...(td.variancePct !== undefined ? { variance_pct: td.variancePct } : {}),
        ...(td.perBranch !== undefined ? { per_branch: td.perBranch } : {}),
        breakdown: td.breakdown.map((item) => ({
          id: item.id,
          name: item.name,
          share_pct: item.sharePct,
        })),
      },
      child_reports: result.childReports.map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
      })),
      graph: {
        tabs: result.graph.tabs,
        charts: result.graph.charts.map((chart) => this.presentChart(chart, true)),
      },
      accounts: result.accounts.map((acct) => ({
        id: acct.id,
        name: acct.name,
        eop: acct.eop,
        target: acct.target,
        achievement_pct: acct.achievementPct,
        odc: acct.odc,
        ...(acct.odcPct !== undefined ? { odc_pct: acct.odcPct } : {}),
        mtd: acct.mtd,
        ...(acct.mtdPct !== undefined ? { mtd_pct: acct.mtdPct } : {}),
        ytd: acct.ytd,
        ...(acct.ytdPct !== undefined ? { ytd_pct: acct.ytdPct } : {}),
        variance: acct.variance,
        ...(acct.variancePct !== undefined ? { variance_pct: acct.variancePct } : {}),
      })),
    };
  }

  presentFilter(result: EopFilterResult): EopFilterWireResponse {
    const hasMainGrowth = Object.keys(result.mainCard.growthPct).length > 0;
    return {
      as_of_date: result.asOfDate,
      column_labels: result.columnLabels,
      filters: result.filters.map((group) => ({
        level: group.level,
        label: group.label,
        all_label: group.allLabel,
        selected_id: group.selectedId,
        options: group.options.map((opt) => ({ id: opt.id, name: opt.name })),
      })),
      main_card: {
        subtitle: result.mainCard.subtitle,
        branch_count: result.mainCard.branchCount,
        achievement_pct: result.mainCard.achievementPct,
        ...(result.mainCard.perBranch !== undefined
          ? { per_branch: result.mainCard.perBranch }
          : {}),
        values: result.mainCard.values,
        ...(hasMainGrowth ? { growth_pct: result.mainCard.growthPct } : {}),
      },
      graph: {
        title: result.graph.title,
        charts: result.graph.charts.map((chart) => this.presentChart(chart, false)),
      },
      accordions: result.accordions.map((acc) => this.presentAccordion(acc)),
      list: {
        id_key: result.list.idKey,
        items: result.list.items.map((item) => this.presentListItem(item)),
      },
    };
  }

  private presentChart(chart: EopGraphChart, includeColor: boolean): EopGraphChartWire {
    const isEop = chart.id === 'eop';
    return {
      id: chart.id,
      name: chart.name,
      labels: chart.labels,
      data: chart.data.map((series) => this.presentSeries(series, includeColor, isEop)),
    };
  }

  private presentSeries(
    series: EopGraphSeries,
    includeColor: boolean,
    includeTarget: boolean,
  ): EopGraphSeriesWire {
    return {
      name: series.name,
      ...(includeColor && series.color ? { color: series.color } : {}),
      ...(includeTarget && series.target !== undefined ? { target: series.target } : {}),
      values: series.values,
    };
  }

  private presentAccordion(acc: EopAccordion): EopAccordionWire {
    return {
      id: acc.id,
      title: acc.title,
      subtitle: acc.subtitle,
      value: acc.value,
      caption: acc.caption,
      ...(acc.type && acc.type !== 'amount' ? { type: acc.type } : {}),
      ...(acc.negTone ? { neg_tone: true } : {}),
      ...(acc.footer ? { footer: acc.footer } : {}),
      rows: acc.rows.map((row) => this.presentAccordionRow(row)),
    };
  }

  private presentAccordionRow(row: EopAccordionRow): EopAccordionRowWire {
    return {
      name: row.name,
      subtitle: row.subtitle,
      value: row.value,
      ...(row.type && row.type !== 'amount' ? { type: row.type } : {}),
      ...(row.negTone ? { neg_tone: true } : {}),
      ...(row.tip ? { tip: row.tip } : {}),
    };
  }

  private presentListItem(item: EopListItem): EopListItemWire {
    const hasGrowth = Object.keys(item.growthPct).length > 0;
    return {
      id: item.id,
      name: item.name,
      subtitle: item.subtitle,
      has_children: item.hasChildren,
      branch_count: item.branchCount,
      ...(item.tip ? { tip: item.tip } : {}),
      ...(item.perBranch !== undefined ? { per_branch: item.perBranch } : {}),
      values: item.values,
      ...(hasGrowth ? { growth_pct: item.growthPct } : {}),
    };
  }
}
