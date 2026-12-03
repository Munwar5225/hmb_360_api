import { Injectable } from '@nestjs/common';
import type {
  ComputedNtbMetrics,
  NtbAccordionResult,
  NtbFilterResult,
  NtbRoleCardResult,
  NtbSummaryResult,
  RawNtbMetrics,
} from '../../domain/entities/ntb.entities';

export interface NtbSummaryWireResponse {
  readonly as_of_date: string;
  readonly metrics: ComputedNtbMetrics;
  readonly chart: {
    readonly title: string;
    readonly subtitle: string;
    readonly groups: ReadonlyArray<{
      readonly label: string;
      readonly values: readonly [number, number, number];
      readonly target?: number;
    }>;
  };
  readonly roles: ReadonlyArray<NtbRoleWireItem>;
}

export interface NtbRoleWireItem {
  readonly role: string;
  readonly metrics: RawNtbMetrics;
  readonly head_count?: number;
  readonly zero_balance?: number;
  readonly prod_mtd?: number;
  readonly prod_ytd?: number;
}

export interface NtbAccordionRowWireItem {
  readonly name: string;
  readonly subtitle: string;
  readonly value: number;
  readonly neg_tone?: true;
  readonly tip?: string;
}

export interface NtbAccordionWireItem {
  readonly id: 'top' | 'behind';
  readonly title: string;
  readonly subtitle: string;
  readonly value: number;
  readonly caption: string;
  readonly neg_tone?: true;
  readonly footer: string;
  readonly rows: ReadonlyArray<NtbAccordionRowWireItem>;
}

export interface NtbListItemWire {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly unit_count: number;
  readonly has_children: boolean;
  readonly tip?: string;
  readonly metrics: ComputedNtbMetrics;
}

export interface NtbFilterWireResponse {
  readonly as_of_date: string;
  readonly context: {
    readonly head_name: string;
    readonly measure: 'OPENED' | 'FUNDED';
    readonly role_label: string;
    readonly where: string;
    readonly where_sub: string;
    readonly is_direct_sales: boolean;
    readonly shows_whole_book_figures: boolean;
    readonly unit_count: number;
  };
  readonly metrics: ComputedNtbMetrics;
  readonly filters: ReadonlyArray<{
    readonly level: string;
    readonly id_key: string;
    readonly label: string;
    readonly all_label: string;
    readonly selected_id: string;
    readonly options: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  }>;
  readonly chart: {
    readonly subtitle: string;
    readonly groups: ReadonlyArray<{
      readonly label: string;
      readonly values: readonly [number, number, number];
      readonly target: number;
    }>;
  };
  readonly accordions: ReadonlyArray<NtbAccordionWireItem>;
  readonly list: {
    readonly heading: string;
    readonly id_key: string;
    readonly items: ReadonlyArray<NtbListItemWire>;
  };
  readonly roles: ReadonlyArray<NtbRoleWireItem>;
}

/**
 * Serializes pure NTB domain results into the exact payload-optimized JSON wire format
 * consumed by Flutter's `NtbSummaryMapper` and `NtbFilterMapper`.
 */
@Injectable()
export class NtbResponsePresenter {
  toSummaryResponse(result: NtbSummaryResult): NtbSummaryWireResponse {
    return {
      as_of_date: result.asOfDate,
      metrics: this.serializeComputedMetrics(result.metrics),
      chart: {
        title: result.chart.title,
        subtitle: result.chart.subtitle,
        groups: result.chart.groups.map((g) => ({
          label: g.label,
          values: [g.values[0], g.values[1], g.values[2]],
          ...(g.target > 0 ? { target: g.target } : {}),
        })),
      },
      roles: result.roles.map((r) => this.serializeRole(r)),
    };
  }

  toFilterResponse(result: NtbFilterResult): NtbFilterWireResponse {
    return {
      as_of_date: result.asOfDate,
      context: {
        head_name: result.context.headName,
        measure: result.context.measure,
        role_label: result.context.roleLabel,
        where: result.context.where,
        where_sub: result.context.whereSub,
        is_direct_sales: result.context.isDirectSales,
        shows_whole_book_figures: result.context.showsWholeBookFigures,
        unit_count: result.context.unitCount,
      },
      metrics: this.serializeComputedMetrics(result.metrics),
      filters: result.filters.map((f) => ({
        level: f.level,
        id_key: f.idKey,
        label: f.label,
        all_label: f.allLabel,
        selected_id: f.selectedId,
        options: f.options.map((o) => ({ id: o.id, name: o.name })),
      })),
      chart: {
        subtitle: result.chart.subtitle,
        groups: result.chart.groups.map((g) => ({
          label: g.label,
          values: [g.values[0], g.values[1], g.values[2]],
          target: g.target,
        })),
      },
      accordions: result.accordions.map((acc) => this.serializeAccordion(acc)),
      list: {
        heading: result.list.heading,
        id_key: result.list.idKey,
        items: result.list.items.map((item) => ({
          id: item.id,
          name: item.name,
          subtitle: item.subtitle,
          unit_count: item.unitCount,
          has_children: item.hasChildren,
          ...(item.tip.length > 0 ? { tip: item.tip } : {}),
          metrics: this.serializeComputedMetrics(item.metrics),
        })),
      },
      roles: result.roles.map((r) => this.serializeRole(r)),
    };
  }

  private serializeRawMetrics(m: RawNtbMetrics): RawNtbMetrics {
    return {
      day: m.day,
      mtd: m.mtd,
      ytd: m.ytd,
      fday: m.fday,
      fmtd: m.fmtd,
      fytd: m.fytd,
      tmtd: m.tmtd,
      tytd: m.tytd,
      vmtd: m.vmtd,
      vytd: m.vytd,
    };
  }

  private serializeComputedMetrics(m: ComputedNtbMetrics): ComputedNtbMetrics {
    return {
      ...this.serializeRawMetrics(m),
      amtd: m.amtd,
      aytd: m.aytd,
      mtd_ach_pct: m.mtd_ach_pct,
      opened_ach_pct: m.opened_ach_pct,
    };
  }

  private serializeRole(role: NtbRoleCardResult): NtbRoleWireItem {
    return {
      role: role.role,
      metrics: this.serializeRawMetrics(role.metrics),
      ...(role.headCount !== null ? { head_count: role.headCount } : {}),
      ...(role.zeroBalance !== null ? { zero_balance: role.zeroBalance } : {}),
      ...(role.prodMtd !== null ? { prod_mtd: role.prodMtd } : {}),
      ...(role.prodYtd !== null ? { prod_ytd: role.prodYtd } : {}),
    };
  }

  private serializeAccordion(acc: NtbAccordionResult): NtbAccordionWireItem {
    return {
      id: acc.id,
      title: acc.title,
      subtitle: acc.subtitle,
      value: acc.value,
      caption: acc.caption,
      ...(acc.negTone ? { neg_tone: true as const } : {}),
      footer: acc.footer,
      rows: acc.rows.map((row) => ({
        name: row.name,
        subtitle: row.subtitle,
        value: row.value,
        ...(row.negTone ? { neg_tone: true as const } : {}),
        ...(row.tip.length > 0 ? { tip: row.tip } : {}),
      })),
    };
  }
}
