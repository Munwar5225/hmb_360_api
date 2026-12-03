import { describe, expect, it } from 'vitest';
import {
  type BalanceBaseInputs,
  DEFAULT_COLUMN_LABELS,
  type EopBranchPerformanceRow,
  type EopBranchRecord,
  type EopPortfolioExtrasAggregate,
  type EopSnapshotRecord,
  ZERO_BALANCE_BASE,
} from '../../../src/modules/eop/domain/entities/eop.entities';
import { EopCalculatorDomainService } from '../../../src/modules/eop/domain/services/eop-calculator.domain-service';
import { EopResponsePresenter } from '../../../src/modules/eop/presentation/presenters/eop-response.presenter';

const SNAPSHOT: EopSnapshotRecord = {
  asOfDate: '2026-09-22',
  isLatest: true,
  columnLabels: DEFAULT_COLUMN_LABELS,
  ntbAsOfLabel: '21-Sep-26',
  casaSummaryDate: '31-Jul-2026',
};

const SUMMARY_BOOKS: Record<'CA' | 'SA' | 'HCS' | 'TD', BalanceBaseInputs> = {
  CA: {
    dec25: 150210.45,
    mar26: 158032.11,
    jun26: 171440.9,
    mstart: 178902.37,
    lwd: 181210.02,
    cur: 181663.68,
    target: 190000.0,
    spDec: 145704.14,
    spAug: 169930.7,
    ftmSep: 176300.4,
    ftmOct: 179850.77,
    ytdSep: 168420.5,
    ytdOct: 170110.24,
  },
  SA: {
    dec25: 90130.0,
    mar26: 92450.2,
    jun26: 95010.75,
    mstart: 97039.85,
    lwd: 98130.0,
    cur: 98250.4,
    target: 105000.0,
    spDec: 87426.1,
    spAug: 93655.68,
    ftmSep: 95200.3,
    ftmOct: 96820.45,
    ytdSep: 92300.6,
    ytdOct: 93150.3,
  },
  HCS: {
    dec25: 39029.55,
    mar26: 39800.0,
    jun26: 40650.3,
    mstart: 41769.95,
    lwd: 42144.95,
    cur: 42180.15,
    target: 45000.0,
    spDec: 37858.66,
    spAug: 40225.35,
    ftmSep: 40980.1,
    ftmOct: 41760.2,
    ytdSep: 39800.4,
    ytdOct: 40250.1,
  },
  TD: {
    dec25: 83355.64,
    mar26: 86010.0,
    jun26: 88950.4,
    mstart: 92320.29,
    lwd: 93164.69,
    cur: 93225.99,
    target: 118754.75,
    spDec: 80854.97,
    spAug: 87025.3,
    ftmSep: 90110.25,
    ftmOct: 92010.8,
    ytdSep: 85100.2,
    ytdOct: 86300.5,
  },
};

function makeBranch(overrides: Partial<EopBranchRecord> = {}): EopBranchRecord {
  return {
    branchId: 'B001',
    code: 'B001',
    name: 'IBB - Clifton',
    portfolio: 'RETAIL',
    stream: 'CONVENTIONAL',
    region: 'South Region',
    rbhId: '343',
    rbhName: 'Syed Shehryar Ali Zaidi',
    areaId: '543225',
    areaName: 'Karachi Area 1',
    areaHeadName: 'Soorat Khan',
    clusterId: '5432251',
    clusterName: 'Zeeshan Ali',
    sortOrder: 0,
    ...overrides,
  };
}

describe('EopCalculatorDomainService & EopResponsePresenter', () => {
  const calculator = new EopCalculatorDomainService();
  const presenter = new EopResponsePresenter();

  it('reproduces eop_summary.json totals, percentages, per_branch, breakdown, accounts, and 3-basis graph', () => {
    const result = calculator.buildSummaryResult({
      snapshot: SNAPSHOT,
      portfolio: 'ALL',
      raw: { branchCount: 108, books: SUMMARY_BOOKS },
    });
    const wire = presenter.presentSummary(result);

    expect(wire.as_of_date).toBe('2026-09-22');
    expect(wire.total_deposit.eop).toBe(415320.22);
    expect(wire.total_deposit.target).toBe(458754.75);
    expect(wire.total_deposit.achievement_pct).toBe(90.53);
    expect(wire.total_deposit.odc).toBe(670.56);
    expect(wire.total_deposit.odc_pct).toBe(0.16);
    expect(wire.total_deposit.mtd).toBe(5287.76);
    expect(wire.total_deposit.mtd_pct).toBe(1.29);
    expect(wire.total_deposit.ytd).toBe(52594.58);
    expect(wire.total_deposit.ytd_pct).toBe(14.5);
    expect(wire.total_deposit.variance).toBe(-43434.53);
    expect(wire.total_deposit.variance_pct).toBe(-9.47);

    expect(wire.total_deposit.per_branch).toEqual({
      branch_count: 108,
      current: 3845.56,
      base: 3358.57,
      base_label: 'Dec-25',
      step: 486.99,
      growth_pct: 14.5,
    });

    expect(wire.total_deposit.breakdown).toEqual([
      { id: 'ca', name: 'CA', share_pct: 43.74 },
      { id: 'sa', name: 'SA', share_pct: 23.66 },
      { id: 'hcs', name: 'HCS', share_pct: 10.16 },
      { id: 'td', name: 'TD', share_pct: 22.45 },
    ]);

    expect(wire.accounts.map((a) => a.id)).toEqual(['ca', 'sa', 'hcs', 'td', 'casa']);
    expect(wire.accounts[4]).toMatchObject({
      id: 'casa',
      name: 'CASA',
      eop: 279914.08,
      target: 295000,
      achievement_pct: 94.89,
      odc: 574.06,
      odc_pct: 0.21,
      mtd: 3971.86,
      mtd_pct: 1.44,
      ytd: 39573.63,
      ytd_pct: 16.47,
      variance: -15085.92,
      variance_pct: -5.11,
    });

    expect(wire.graph.tabs).toEqual([
      'Total CA',
      'Total SA',
      'Total HCS',
      'Total TD',
      'Total CASA',
    ]);
    expect(wire.graph.charts.map((c) => c.id)).toEqual(['eop', 'mtd_avg', 'ytd_avg']);
    expect(wire.graph.charts[0]?.labels).toHaveLength(6);
    expect(wire.graph.charts[1]?.labels).toHaveLength(2);
    expect(wire.graph.charts[2]?.labels).toHaveLength(4);
    expect(wire.graph.charts[0]?.data.map((s) => s.color)).toEqual([
      '#047857',
      '#059669',
      '#3867D6',
      '#C98A04',
      '#7C4DDB',
      '#0D9488',
    ]);
    expect(wire.graph.charts[0]?.data[0]?.target).toBe(458754.75);
    expect(wire.graph.charts[1]?.data.every((s) => !('target' in s))).toBe(true);
    expect(wire.graph.charts[2]?.data.every((s) => !('target' in s))).toBe(true);

    // Ensure zero legacy keys leak onto the wire payload
    expect(Object.keys(wire).sort()).toEqual([
      'accounts',
      'as_of_date',
      'child_reports',
      'graph',
      'total_deposit',
    ]);
    expect('values' in wire.total_deposit).toBe(false);
    expect('stats' in wire.total_deposit).toBe(false);
  });

  it('scopes child_reports by portfolio and adjusts Behind Base description', () => {
    const all = calculator.buildChildReports('ALL');
    expect(all.map((c) => c.id)).toEqual(['movement', 'flows', 'week_on_week', 'behind_base']);
    expect(all[3]?.description).toBe('Behind Base Analysis · CM / HM & Service Center');

    const retail = calculator.buildChildReports('RETAIL');
    expect(retail.map((c) => c.id)).toEqual(['movement', 'flows', 'week_on_week', 'behind_base']);
    expect(retail[3]?.description).toBe('Behind Base Analysis · CM & Service Center');

    const sme = calculator.buildChildReports('SME');
    expect(sme.map((c) => c.id)).toEqual(['flows', 'behind_base']);
    expect(sme[1]?.description).toBe('Behind Base Analysis · HM & Service Center');

    expect(calculator.buildChildReports('DIPLOMATIC')).toEqual([]);
    expect(calculator.buildChildReports('DIRECT_SALES')).toEqual([]);
  });

  it('handles empty scope and zero denominators cleanly without NaN or Infinity', () => {
    const emptySummary = presenter.presentSummary(
      calculator.buildSummaryResult({
        snapshot: SNAPSHOT,
        portfolio: 'RETAIL',
        raw: {
          branchCount: 0,
          books: {
            CA: ZERO_BALANCE_BASE,
            SA: ZERO_BALANCE_BASE,
            HCS: ZERO_BALANCE_BASE,
            TD: ZERO_BALANCE_BASE,
          },
        },
      }),
    );

    expect(emptySummary.total_deposit.eop).toBe(0);
    expect(emptySummary.total_deposit.per_branch).toBeUndefined();
    expect(emptySummary.total_deposit.breakdown).toEqual([]);
    expect(emptySummary.accounts).toEqual([]);
    expect(emptySummary.graph.charts).toEqual([]);

    const zeroDenomVec = calculator.buildBalanceVector({
      ...ZERO_BALANCE_BASE,
      cur: 500,
    });
    const growth = calculator.computeGrowthPctMap(zeroDenomVec);
    expect(growth).toEqual({});
  });

  it('builds all 5 accordions with dynamic titles, 6-row behind_base cap, ETB/NTB rows, and strict presenter omission rules', () => {
    const branches: EopBranchPerformanceRow[] = Array.from({ length: 12 }, (_, idx) => {
      const code = `B${String(idx + 1).padStart(3, '0')}`;
      const isBehind = idx < 8;
      const dec25 = 1000;
      const cur = isBehind ? 1000 - (idx + 1) * 20 : 1200 + idx * 50;
      return {
        branch: makeBranch({ branchId: code, code, name: `Branch ${code}` }),
        dec25,
        cur,
        ytd: cur - dec25,
      };
    });

    const extras: EopPortfolioExtrasAggregate = {
      matchedBranchCount: 12,
      ntbDay: 14,
      ntbMtd: 120,
      ntbYtd: 1000,
      ntbTargetYtd: 1200,
      caEtb: 7000,
      caNtb: 3000,
      caYtdEtb: 400,
      caYtdNtb: 600,
      saEtb: 3500,
      saNtb: 1500,
      saYtdEtb: 200,
      saYtdNtb: 300,
    };

    const filterResult = calculator.buildFilterResult({
      snapshot: SNAPSHOT,
      portfolio: 'RETAIL',
      accountsType: 'CA',
      openedNodeName: 'Faheem Elahi',
      openedNodeSubtitle: 'Retail · Whole book',
      isWholeBook: true,
      filters: [],
      nodeBranchCount: 12,
      nodeBalances: SUMMARY_BOOKS.CA,
      listIdKey: 'rbh_id',
      children: [
        {
          id: '343',
          name: 'Syed Shehryar Ali Zaidi',
          subtitle: 'Retail · South Region',
          portfolio: 'RETAIL',
          branchCount: 12,
          balances: SUMMARY_BOOKS.CA,
        },
      ],
      childrenHaveChildren: true,
      scopedBranches: branches,
      extras,
    });

    const wire = presenter.presentFilter(filterResult);

    expect(wire.accordions.map((a) => a.id)).toEqual([
      'top_branches',
      'behind_base',
      'ntb',
      'ca_portfolio',
      'sa_portfolio',
    ]);

    const top = wire.accordions[0]!;
    expect(top.title).toBe('Top 10 branches');
    expect(top.rows).toHaveLength(10);
    expect(top.rows[0]?.tip).toContain('Area: Karachi Area 1');

    const behind = wire.accordions[1]!;
    expect(behind.neg_tone).toBe(true);
    expect(behind.subtitle).toBe('8 of 12 branches below their 31-Dec base');
    expect(behind.rows).toHaveLength(6);
    expect(behind.rows[0]?.value).toBe(-160);

    const ntb = wire.accordions[2]!;
    expect(ntb.type).toBe('count');
    expect(ntb.value).toBe(1000);
    expect(ntb.rows[3]?.subtitle).toBe('83.3% of target');
    expect(ntb.rows[4]).toMatchObject({ value: -200, type: 'count', neg_tone: true });

    const caPort = wire.accordions[3]!;
    expect(caPort.value).toBe(10000);
    expect(caPort.rows[1]?.subtitle).toBe('NTB · 30.0% of the book');
    expect(caPort.footer).toContain('whole book');

    // RBH list items carry per_branch, filter charts omit color, non-EOP charts omit target
    expect(wire.list.items[0]?.per_branch?.branch_count).toBe(12);
    expect(wire.graph.charts[0]?.data[0]?.target).toBe(190000);
    expect('color' in (wire.graph.charts[0]?.data[0] ?? {})).toBe(false);
    expect('target' in (wire.graph.charts[1]?.data[0] ?? {})).toBe(false);
    expect('columns' in wire).toBe(false);
    expect('branch_lists' in wire).toBe(false);
  });

  it('uses "The one branch" at single-branch depth and omits tip on Direct Sales', () => {
    const dsBranch = makeBranch({
      branchId: 'RSM_01',
      code: 'RSM_01',
      name: 'Imran Qadir',
      portfolio: 'DIRECT_SALES',
      rbhId: '',
      rbhName: '',
      areaId: '',
      areaName: 'South Region',
      areaHeadName: '',
      clusterId: '',
      clusterName: '',
    });

    expect(calculator.buildHierarchyTip(dsBranch)).toBeUndefined();

    const singleRetail = calculator.buildFilterResult({
      snapshot: SNAPSHOT,
      portfolio: 'RETAIL',
      accountsType: 'TOTAL',
      openedNodeName: 'IBB - Clifton',
      openedNodeSubtitle: 'B001 · Karachi Area 1',
      isWholeBook: false,
      filters: [],
      nodeBranchCount: 1,
      nodeBalances: SUMMARY_BOOKS.CA,
      listIdKey: '',
      children: [],
      childrenHaveChildren: false,
      scopedBranches: [{ branch: makeBranch(), dec25: 1000, cur: 1100, ytd: 100 }],
      extras: {
        matchedBranchCount: 1,
        ntbDay: 1,
        ntbMtd: 5,
        ntbYtd: 50,
        ntbTargetYtd: 60,
        caEtb: 700,
        caNtb: 300,
        caYtdEtb: 30,
        caYtdNtb: 70,
        saEtb: 350,
        saNtb: 150,
        saYtdEtb: 15,
        saYtdNtb: 35,
      },
    });

    expect(singleRetail.accordions[0]?.title).toBe('The one branch');
    expect(singleRetail.accordions[1]?.rows).toEqual([]);
  });
});
