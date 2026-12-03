import { round1, round2 } from '../../../../shared/domain/numeric.utils';
import type { UserRoleScope } from '../../../../shared/domain/role-scope.vo';
import type {
  EopChildSegment,
  FlowBlockItem,
  FlowBranchRowRecord,
  FlowClientRowRecord,
  FlowCustomerItem,
  FlowDetailItem,
  FlowHeadItem,
  FlowHeadSummaryRecord,
  FlowRowItem,
  FlowsHeadPeriodSheet,
  FlowsMetaRecord,
  FlowsResponse,
} from '../entities/eop-child.entities';
import {
  EOP_APOSTROPHE,
  EOP_MINUS,
  buildChildEmptyNote,
  formatEopCount,
  formatEopNumber,
  formatEopPercent,
  isBelowRbhScope,
  scopeShareSuffix,
  segmentDisplayLabel,
} from './eop-child-scope.helper';

export class FlowsCalculatorDomainService {
  buildEmptyResponse(params: {
    readonly meta: FlowsMetaRecord;
    readonly segment: EopChildSegment;
    readonly scope: UserRoleScope;
  }): FlowsResponse {
    const { meta, segment, scope } = params;
    const title = meta.title || 'Top 5 Inflow & Outflow';
    const unit = meta.unit || 'Rs in Mn';
    const subtitle = `${segmentDisplayLabel(segment)} · ${unit}${scopeShareSuffix(scope)}`;

    return {
      title,
      subtitle,
      unit,
      empty_note: buildChildEmptyNote('The Inflow / Outflow report', scope),
    };
  }

  buildLevel1Response(params: {
    readonly meta: FlowsMetaRecord;
    readonly segment: EopChildSegment;
    readonly scope: UserRoleScope;
    readonly heads: readonly FlowHeadSummaryRecord[];
  }): FlowsResponse {
    const { meta, segment, scope, heads } = params;
    const isSme = segment === 'SME';
    const title = meta.title || 'Top 5 Inflow & Outflow';
    const unit = meta.unit || 'Rs in Mn';
    const subtitle = `${segmentDisplayLabel(segment)} · ${unit}${scopeShareSuffix(scope)}`;

    if (heads.length === 0) {
      return this.buildEmptyResponse({ meta, segment, scope });
    }

    const items: FlowHeadItem[] = heads.map((h) => ({
      id: h.head,
      name: h.head,
      has_children: true,
      ...(h.topIn !== null ? { top_in: round2(Math.abs(h.topIn)) } : {}),
      ...(h.topOut !== null ? { top_out: round2(Math.abs(h.topOut)) } : {}),
    }));

    return {
      title,
      subtitle,
      unit,
      list: {
        heading: isSme ? 'BY RBH-SME · SME' : 'BY RBH · RETAIL',
        count_label: `${formatEopCount(items.length)} heads`,
        hint: `Top 5 Branch & Client Inflow / Outflow · tap ${isSme ? 'an RBH-SME' : 'an RBH'} to view ODC, MTD and YTD`,
        id_key: 'rbh_id',
        items,
      },
    };
  }

  buildLevel2Response(params: {
    readonly meta: FlowsMetaRecord;
    readonly segment: EopChildSegment;
    readonly scope: UserRoleScope;
    readonly sheet: FlowsHeadPeriodSheet;
  }): FlowsResponse {
    const { meta, segment, scope, sheet } = params;
    const isSme = segment === 'SME';
    const segLabel = segmentDisplayLabel(segment);
    const title = meta.title || 'Top 5 Inflow & Outflow';
    const unit = meta.unit || 'Rs in Mn';
    const who = scopeShareSuffix(scope);
    const subtitle = `${segLabel} · ${unit}${who}`;
    const periodLabel = sheet.period;
    const headName = sheet.head;

    const blocks: FlowBlockItem[] = [
      this.buildBranchBlock({
        flow: 'Inflow',
        rawRows: sheet.branchInflow,
        isSme,
        headName,
        periodLabel,
        unit,
      }),
      this.buildClientBlock({
        flow: 'Inflow',
        rawRows: sheet.clientInflow,
        isSme,
        headName,
        periodLabel,
        unit,
      }),
      this.buildBranchBlock({
        flow: 'Outflow',
        rawRows: sheet.branchOutflow,
        isSme,
        headName,
        periodLabel,
        unit,
      }),
      this.buildClientBlock({
        flow: 'Outflow',
        rawRows: sheet.clientOutflow,
        isSme,
        headName,
        periodLabel,
        unit,
      }),
    ];

    return {
      title,
      subtitle,
      context_pill: `${segLabel} · ${headName} · Inflow & Outflow${who}`,
      unit,
      ...(isBelowRbhScope(scope)
        ? {
            notice: {
              title: `Cut by ${isSme ? 'RBH-SME' : 'RBH'} only.`,
              message: `This report publishes one Top-5 sheet per ${isSme ? 'SME RBH' : 'Retail RBH'}, so ${scope.person} reads ${headName}${EOP_APOSTROPHE}s sheet.`,
            },
          }
        : {}),
      active_period: sheet.period,
      period_label: periodLabel,
      blocks,
    };
  }

  private buildBranchBlock(params: {
    readonly flow: 'Inflow' | 'Outflow';
    readonly rawRows: readonly FlowBranchRowRecord[];
    readonly isSme: boolean;
    readonly headName: string;
    readonly periodLabel: string;
    readonly unit: string;
  }): FlowBlockItem {
    const { flow, rawRows, isSme, headName, periodLabel, unit } = params;
    const sorted = [...rawRows].sort(
      (a, b) => Math.abs(b.amount) - Math.abs(a.amount) || a.rankOrder - b.rankOrder,
    );
    const blockTotal = sorted.reduce((sum, r) => sum + Math.abs(r.amount), 0);
    const isOut = flow === 'Outflow';
    const sign = isOut ? EOP_MINUS : '+';

    const rows: FlowRowItem[] = sorted.map((r, idx) => {
      const rank = idx + 1;
      const absAmt = round2(Math.abs(r.amount));
      const sharePct = blockTotal > 0 ? round1((absAmt / blockTotal) * 100) : 0;

      const hierLines: string[] = [];
      if (r.area) hierLines.push(`Area: ${r.area}`);
      if (!isSme && r.areaHead) hierLines.push(`Area Head: ${r.areaHead}`);
      if (!isSme && r.clusterManager) hierLines.push(`Cluster Manager: ${r.clusterManager}`);
      if (isSme && r.hubManager) hierLines.push(`Hub Manager: ${r.hubManager}`);
      if (!isSme && r.rbh) hierLines.push(`RBH: ${r.rbh}`);
      if (isSme && r.rbhSme) hierLines.push(`RBH-SME: ${r.rbhSme}`);
      if (r.stream) hierLines.push(r.stream);

      const tipParts: string[] = [];
      if (hierLines.length > 0) tipParts.push(hierLines.join('\n'));
      tipParts.push(`${flow} · ${periodLabel}: ${sign}${formatEopNumber(absAmt)} ${unit}`);
      tipParts.push(`Rank: ${rank} of ${sorted.length}`);
      tipParts.push(`Share of top ${sorted.length}: ${formatEopPercent(sharePct)}`);

      const headText = isSme ? r.rbhSme || headName : r.rbh || headName;
      const branchSubtitle = [periodLabel, r.area, headText].filter((s) => s.length > 0).join(' · ');

      const sortedCusts = [...r.customers].sort((a, b) => a.customerRank - b.customerRank);
      let topSum = 0;
      const customers: FlowCustomerItem[] = sortedCusts.map((c) => {
        const cAmt = round2(Math.abs(c.amount));
        topSum += cAmt;
        const cPct = absAmt > 0 ? round1(Math.min(100, (cAmt / absAmt) * 100)) : 0;
        return {
          name: c.customerName,
          amount: cAmt,
          share_pct: cPct,
        };
      });
      const topPct = absAmt > 0 ? round1(Math.min(100, (topSum / absAmt) * 100)) : undefined;

      return {
        rank,
        name: r.branchName,
        amount: absAmt,
        share_pct: sharePct,
        tip: tipParts.join('\n'),
        branch_subtitle: branchSubtitle,
        ...(customers.length > 0 ? { top_customers_sum: round2(topSum) } : {}),
        ...(customers.length > 0 && topPct !== undefined ? { top_customers_pct: topPct } : {}),
        ...(customers.length > 0 ? { customers } : {}),
      };
    });

    return {
      side: 'Branch',
      flow,
      rows,
    };
  }

  private buildClientBlock(params: {
    readonly flow: 'Inflow' | 'Outflow';
    readonly rawRows: readonly FlowClientRowRecord[];
    readonly isSme: boolean;
    readonly headName: string;
    readonly periodLabel: string;
    readonly unit: string;
  }): FlowBlockItem {
    const { flow, rawRows, isSme, headName, periodLabel, unit } = params;
    const sorted = [...rawRows].sort(
      (a, b) => Math.abs(b.amount) - Math.abs(a.amount) || a.rankOrder - b.rankOrder,
    );
    const blockTotal = sorted.reduce((sum, r) => sum + Math.abs(r.amount), 0);
    const isOut = flow === 'Outflow';
    const sign = isOut ? EOP_MINUS : '+';
    const rankScope = isSme ? 'RBH-SME' : 'Region';

    const rows: FlowRowItem[] = sorted.map((r, idx) => {
      const rank = idx + 1;
      const absAmt = round2(Math.abs(r.amount));
      const sharePct = blockTotal > 0 ? round1((absAmt / blockTotal) * 100) : 0;

      const details: FlowDetailItem[] = [
        { label: 'Branch', value: r.branchName || 'Unassigned' },
      ];
      if (r.area) details.push({ label: 'Area', value: r.area });
      if (isSme && r.hubName) details.push({ label: 'Cluster / Hub', value: r.hubName });
      if (isSme && r.hubManager) details.push({ label: 'Hub Manager', value: r.hubManager });
      if (!isSme && r.areaHead) details.push({ label: 'Area Head', value: r.areaHead });
      if (!isSme && r.clusterBranch) details.push({ label: 'Cluster', value: r.clusterBranch });
      if (!isSme && r.clusterManager) {
        details.push({ label: 'Cluster Manager', value: r.clusterManager });
      }
      if (r.region) details.push({ label: 'Region', value: r.region });
      details.push({
        label: isSme ? 'Region Head (RBH-SME)' : 'Region Head (RBH)',
        value: isSme
          ? r.rbhSme || headName || 'Unassigned'
          : r.rbh || headName || 'Unassigned',
      });

      const summaryDetails: FlowDetailItem[] = [
        {
          label: `${flow} · ${periodLabel}`,
          value: `${sign}${formatEopNumber(absAmt)} ${unit}`,
          accent: true,
        },
        {
          label: 'Rank',
          value: `#${rank} of ${sorted.length} (${rankScope})`,
        },
        {
          label: `Share of top ${sorted.length}`,
          value: formatEopPercent(sharePct),
        },
      ];

      return {
        rank,
        name: r.clientName,
        amount: absAmt,
        share_pct: sharePct,
        details,
        summary_details: summaryDetails,
        ...(r.stream ? { stream_badge: r.stream } : {}),
      };
    });

    return {
      side: 'Client',
      flow,
      rows,
    };
  }
}
