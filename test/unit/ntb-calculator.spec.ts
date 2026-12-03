import { describe, expect, it } from 'vitest';
import type {
  NtbOfficerUnit,
  NtbRoleSummaryRow,
  NtbScopeContext,
  NtbServiceCenterUnit,
  RawNtbMetrics,
} from '../../src/modules/ntb/domain/entities/ntb.entities';
import { NtbCalculatorDomainService } from '../../src/modules/ntb/domain/services/ntb-calculator.domain-service';

const calc = new NtbCalculatorDomainService();

const GE_SCOPE: NtbScopeContext = {
  roleCode: 'GE_RETAIL',
  person: 'Head Office',
  isWholeBookLogin: true,
};

function mkMetrics(overrides: Partial<RawNtbMetrics> = {}): RawNtbMetrics {
  return {
    day: 0,
    mtd: 0,
    ytd: 0,
    fday: 0,
    fmtd: 0,
    fytd: 0,
    tmtd: 0,
    tytd: 0,
    vmtd: 0,
    vytd: 0,
    ...overrides,
  };
}

function mkRetailSc(
  code: string,
  opts: {
    name?: string;
    stream?: 'Conventional Banking' | 'Islamic Banking';
    rbh: string;
    areaHead: string;
    cm: string;
    total: RawNtbMetrics;
    ro?: RawNtbMetrics;
    ah?: RawNtbMetrics;
    sortOrder?: number;
  },
): NtbServiceCenterUnit {
  return {
    kind: 'service_center',
    code,
    name: opts.name ?? `SC ${code}`,
    segment: 'Retail',
    stream: opts.stream ?? 'Conventional Banking',
    region: 'South Region',
    area: 'Karachi Area 1',
    areaHead: opts.areaHead,
    rbh: opts.rbh,
    clusterManager: opts.cm,
    clusterBranch: `CB ${opts.cm}`,
    rbhSme: '',
    smeRegion: '',
    hubCode: '',
    hubName: '',
    hubManager: '',
    sortOrder: opts.sortOrder ?? 0,
    metricsByRole: {
      Total: opts.total,
      RO: opts.ro ?? mkMetrics(),
      AH: opts.ah ?? mkMetrics(),
    },
  };
}

function mkSmeSc(
  code: string,
  opts: {
    name?: string;
    stream?: 'Conventional Banking' | 'Islamic Banking';
    rbhSme: string;
    hm: string;
    total: RawNtbMetrics;
    ro?: RawNtbMetrics;
    sortOrder?: number;
  },
): NtbServiceCenterUnit {
  return {
    kind: 'service_center',
    code,
    name: opts.name ?? `SME ${code}`,
    segment: 'SME',
    stream: opts.stream ?? 'Conventional Banking',
    region: 'SME North',
    area: 'SME North',
    areaHead: '',
    rbh: '',
    clusterManager: '',
    clusterBranch: '',
    rbhSme: opts.rbhSme,
    smeRegion: 'SME North',
    hubCode: 'H101',
    hubName: 'Lahore Hub',
    hubManager: opts.hm,
    sortOrder: opts.sortOrder ?? 0,
    metricsByRole: {
      Total: opts.total,
      RO: opts.ro ?? mkMetrics(),
    },
  };
}

function mkOfficer(
  code: string,
  name: string,
  rsm: string,
  region: string,
  metrics: RawNtbMetrics,
  sortOrder = 0,
): NtbOfficerUnit {
  return {
    kind: 'officer',
    code,
    name,
    rsm,
    region,
    sortOrder,
    metrics,
  };
}

describe('NtbCalculatorDomainService (Unit)', () => {
  it('computes 14-key metrics with exact 2-decimal rounding and zero-safe denominators', () => {
    const computed = calc.enrichMetrics(
      mkMetrics({
        day: 172,
        mtd: 3161,
        ytd: 28934,
        fday: 104,
        fmtd: 1848,
        fytd: 17427,
        tmtd: 2742,
        tytd: 25776,
        vmtd: -36,
        vytd: -970,
      }),
    );

    expect(computed.amtd).toBe(67.4);
    expect(computed.aytd).toBe(67.61);
    expect(computed.mtd_ach_pct).toBe(115.28);
    expect(computed.opened_ach_pct).toBe(112.25);
    // Preserves published variances rather than recomputing mtd - tmtd / ytd - tytd
    expect(computed.vmtd).toBe(-36);
    expect(computed.vytd).toBe(-970);

    const zeroDenom = calc.enrichMetrics(mkMetrics({ mtd: 50, ytd: 500, fmtd: 20, fytd: 200 }));
    expect(zeroDenom.amtd).toBe(0);
    expect(zeroDenom.aytd).toBe(0);
    expect(zeroDenom.mtd_ach_pct).toBe(0);
    expect(zeroDenom.opened_ach_pct).toBe(0);
  });

  it('computes Branch roles as Total minus RO and keeps Direct Sales flat across roles', () => {
    const sc = mkRetailSc('S1', {
      rbh: 'R1',
      areaHead: 'A1',
      cm: 'C1',
      total: mkMetrics({
        day: 5,
        mtd: 120,
        ytd: 900,
        fday: 3,
        fmtd: 80,
        fytd: 600,
        tmtd: 100,
        tytd: 1000,
        vmtd: -20,
        vytd: -400,
      }),
      ro: mkMetrics({
        day: 2,
        mtd: 30,
        ytd: 300,
        fday: 1,
        fmtd: 20,
        fytd: 250,
        tmtd: 50,
        tytd: 200,
        vmtd: -30,
        vytd: 50,
      }),
      ah: mkMetrics({ ytd: 222 }),
    });

    const branch = calc.resolveUnitMetrics(sc, 'Branch');
    expect(branch).toEqual({
      day: 3,
      mtd: 90,
      ytd: 600,
      fday: 2,
      fmtd: 60,
      fytd: 350,
      tmtd: 50,
      tytd: 800,
      vmtd: 10,
      vytd: -450,
    });
    expect(calc.resolveUnitMetrics(sc, 'Total').ytd).toBe(900);
    expect(calc.resolveUnitMetrics(sc, 'AH').ytd).toBe(222);

    const officer = mkOfficer('O1', 'Officer O1', 'Q1', 'South Region', mkMetrics({ ytd: 70 }));
    expect(calc.resolveUnitMetrics(officer, 'Branch').ytd).toBe(70);
    expect(calc.resolveUnitMetrics(officer, 'AH').ytd).toBe(70);
  });

  it('computes Behind target shortfall accurately, sorts worst-first, and caps rows at 6', () => {
    const units = Array.from({ length: 8 }, (_, idx) =>
      mkRetailSc(`B0${idx + 1}`, {
        rbh: 'R1',
        areaHead: 'A1',
        cm: 'C1',
        sortOrder: idx,
        total: mkMetrics({
          ytd: 100 - (idx + 1) * 10,
          tytd: 100,
        }),
      }),
    );
    // Add an on-track branch and a zero-target branch (neither should appear in behind)
    units.push(
      mkRetailSc('B09', {
        rbh: 'R1',
        areaHead: 'A1',
        cm: 'C1',
        sortOrder: 8,
        total: mkMetrics({ ytd: 150, tytd: 100 }),
      }),
      mkRetailSc('B10', {
        rbh: 'R1',
        areaHead: 'A1',
        cm: 'C1',
        sortOrder: 9,
        total: mkMetrics({ ytd: 10, tytd: 0 }),
      }),
    );

    const res = calc.computeFilter({
      asOfDate: '2026-10-13',
      scope: GE_SCOPE,
      portfolio: 'RETAIL',
      stream: 'BOTH',
      measure: 'OPENED',
      roleKey: 'Branch',
      baseUnits: units,
      levels: ['RBH', 'AREA_HEAD', 'CLUSTER_MANAGER', 'SERVICE_CENTER'],
      path: [],
      roleSummaries: [],
    });

    const behind = res.accordions.find((a) => a.id === 'behind');
    expect(behind).toBeDefined();
    expect(behind?.negTone).toBe(true);
    expect(behind?.subtitle).toBe('8 of 10 branches short of YTD target');
    // Sum of -10..-80 = -360
    expect(behind?.value).toBe(-360);
    expect(behind?.rows.length).toBe(6);
    expect(behind?.rows[0]?.value).toBe(-80);
    expect(behind?.rows[5]?.value).toBe(-30);
    expect(behind?.rows[0]?.tip).toContain('RBH: R1');
  });

  it('enforces whole-book role figures rule (GE + path 0 + stream BOTH only)', () => {
    const sc = mkRetailSc('S1', {
      rbh: 'R1',
      areaHead: 'A1',
      cm: 'C1',
      total: mkMetrics({ ytd: 120, tytd: 100 }),
    });
    const roleSummaries: NtbRoleSummaryRow[] = [
      { role: 'RBHs', sortOrder: 0, headCount: 50, zeroBalance: 0, prodMtd: 0.64, prodYtd: null },
    ];

    const wholeBook = calc.computeSummary({
      asOfDate: '2026-10-13',
      scope: GE_SCOPE,
      portfolio: 'RETAIL',
      stream: 'BOTH',
      units: [sc],
      roleSummaries,
    });
    expect(wholeBook.roles[0]?.headCount).toBe(50);
    expect(wholeBook.roles[0]?.zeroBalance).toBe(0);
    expect(wholeBook.roles[0]?.prodMtd).toBe(0.64);
    expect(wholeBook.roles[0]?.prodYtd).toBeNull();

    const streamFiltered = calc.computeSummary({
      asOfDate: '2026-10-13',
      scope: GE_SCOPE,
      portfolio: 'RETAIL',
      stream: 'ISLAMIC',
      units: [sc],
      roleSummaries,
    });
    expect(streamFiltered.roles[0]?.headCount).toBeNull();
    expect(streamFiltered.roles[0]?.zeroBalance).toBeNull();
    expect(streamFiltered.roles[0]?.prodMtd).toBeNull();

    const scopedRole = calc.computeSummary({
      asOfDate: '2026-10-13',
      scope: { roleCode: 'RBH_RETAIL', person: 'R1', isWholeBookLogin: false },
      portfolio: 'RETAIL',
      stream: 'BOTH',
      units: [sc],
      roleSummaries,
    });
    expect(scopedRole.roles[0]?.headCount).toBeNull();
    expect(scopedRole.chart.title).toBe('Accounts opened — by Area Head');
  });

  it('keeps Direct Sales free of role cards, free of tips, and uses "{code} · {region}" in accordions vs "{code} · {rsm}" in RO list', () => {
    const officers = [
      mkOfficer('O1', 'Officer O1', 'Q1', 'South Region', mkMetrics({ ytd: 40, tytd: 50 }), 0),
      mkOfficer('O2', 'Officer O2', 'Q1', 'South Region', mkMetrics({ ytd: 30, tytd: 25 }), 1),
    ];

    const summary = calc.computeSummary({
      asOfDate: '2026-10-13',
      scope: GE_SCOPE,
      portfolio: 'DIRECT_SALES',
      stream: 'ISLAMIC',
      units: officers,
      roleSummaries: [],
    });
    expect(summary.roles).toEqual([]);
    expect(summary.chart.title).toBe('Accounts opened — by RSM');

    const drill = calc.computeFilter({
      asOfDate: '2026-10-13',
      scope: GE_SCOPE,
      portfolio: 'DIRECT_SALES',
      stream: 'BOTH',
      measure: 'OPENED',
      roleKey: 'Branch',
      baseUnits: officers,
      levels: ['RSM', 'RO'],
      path: ['Q1'],
      roleSummaries: [],
    });

    expect(drill.context.isDirectSales).toBe(true);
    expect(drill.context.headName).toBe('');
    expect(drill.roles).toEqual([]);
    expect(drill.list.idKey).toBe('ro_id');
    expect(drill.list.items[0]?.subtitle).toBe('O1 · Q1');
    expect(drill.list.items[0]?.tip).toBe('');
    expect(drill.list.items[0]?.hasChildren).toBe(false);
    expect(drill.accordions[0]?.title).toBe('Top 10 officers');
    expect(drill.accordions[0]?.rows[0]?.subtitle).toBe('O1 · South Region');
    expect(drill.accordions[0]?.rows[0]?.tip).toBe('');
  });

  it('handles SME and ALL dynamic tails without ever introducing Area Head for SME', () => {
    const retailUnit = mkRetailSc('S1', {
      rbh: 'R1',
      areaHead: 'A1',
      cm: 'C1',
      total: mkMetrics({ ytd: 200, tytd: 180 }),
    });
    const smeUnit = mkSmeSc('M1', {
      rbhSme: 'SME_R1',
      hm: 'HM1',
      total: mkMetrics({ ytd: 100, tytd: 90 }),
    });

    const smeResolved = calc.resolvePathFromMatches({
      roleCode: 'GE_RETAIL',
      portfolio: 'ALL',
      ids: { rbh_id: 'SME_R1' },
      matchedUnits: [smeUnit],
    });
    expect(smeResolved.levels).toEqual(['RBH_ANY', 'HUB_MANAGER', 'SERVICE_CENTER']);
    expect(smeResolved.path).toEqual(['SME_R1']);

    const retailResolved = calc.resolvePathFromMatches({
      roleCode: 'GE_RETAIL',
      portfolio: 'ALL',
      ids: { rbh_id: 'R1' },
      matchedUnits: [retailUnit],
    });
    expect(retailResolved.levels).toEqual([
      'RBH_ANY',
      'AREA_HEAD',
      'CLUSTER_MANAGER',
      'SERVICE_CENTER',
    ]);
    expect(retailResolved.path).toEqual(['R1']);
  });

  it('returns safe empty summary and empty filter results when 0 units match', () => {
    const summary = calc.computeSummary({
      asOfDate: '2026-10-13',
      scope: GE_SCOPE,
      portfolio: 'SME',
      stream: 'ISLAMIC',
      units: [],
      roleSummaries: [
        { role: 'RBHs', sortOrder: 0, headCount: 10, zeroBalance: 5, prodMtd: 0.5, prodYtd: 0.2 },
      ],
    });
    expect(summary.metrics.ytd).toBe(0);
    expect(summary.chart.groups).toEqual([]);
    expect(summary.roles).toEqual([]);
  });
});
