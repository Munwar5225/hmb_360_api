import { join } from 'node:path';
import type { SqliteDatabaseService } from '../sqlite-database.service';
import type { RawNtbReport } from './ntb.seeder';
import {
  createSeededRng,
  deriveEopMovements,
  distributeExact,
  type EopFullCols,
  type EopIndependentCols,
  readJsonFile,
  round2,
} from './seed-math.utils';

type EopAccountType = 'CA' | 'SA' | 'HCS' | 'TD';
type EopPortfolio = 'RETAIL' | 'SME' | 'DIPLOMATIC' | 'DIRECT_SALES';
type EopStream = 'CONVENTIONAL' | 'ISLAMIC';

const ACCOUNT_TYPES: readonly EopAccountType[] = ['CA', 'SA', 'HCS', 'TD'];
const ACCOUNT_SERIES_NAMES: Record<EopAccountType, string> = {
  CA: 'Total CA',
  SA: 'Total SA',
  HCS: 'Total HCS',
  TD: 'Total TD',
};

const INDEPENDENT_KEYS: ReadonlyArray<keyof EopIndependentCols> = [
  'dec25',
  'mar26',
  'jun26',
  'mstart',
  'lwd',
  'cur',
  'target',
  'sp_dec',
  'sp_aug',
  'ftm_sep',
  'ftm_oct',
  'ytd_sep',
  'ytd_oct',
];

interface RawEopSummaryChartSeries {
  readonly name: string;
  readonly target?: number;
  readonly values: readonly number[];
}

interface RawEopSummaryChart {
  readonly id: string;
  readonly labels: readonly string[];
  readonly data: readonly RawEopSummaryChartSeries[];
}

interface RawEopSummary {
  readonly as_of_date: string;
  readonly graph: {
    readonly charts: readonly RawEopSummaryChart[];
  };
}

interface RawEopFilterOption {
  readonly id: string;
  readonly name: string;
}

interface RawEopFilter {
  readonly level: string;
  readonly selected_id: string;
  readonly options: readonly RawEopFilterOption[];
}

interface RawEopAccordionRow {
  readonly name: string;
  readonly value: number;
  readonly tip?: string;
}

interface RawEopAccordion {
  readonly id: string;
  readonly rows: readonly RawEopAccordionRow[];
}

interface RawEopBook {
  readonly as_of_date: string;
  readonly column_labels: Record<string, string>;
  readonly list: {
    readonly items: ReadonlyArray<{ readonly id: string; readonly subtitle: string }>;
  };
}

interface RawEopBranchFile {
  readonly filters: readonly RawEopFilter[];
  readonly main_card: {
    readonly values: {
      readonly dec25: number;
      readonly mar26: number;
      readonly jun26: number;
      readonly mstart: number;
      readonly lwd: number;
      readonly cur: number;
      readonly target: number;
      readonly ytd: number;
      readonly spDec: number;
      readonly spAug: number;
      readonly ftmSep: number;
      readonly ftmOct: number;
      readonly ytdSep: number;
      readonly ytdOct: number;
    };
  };
  readonly graph: {
    readonly title: string;
  };
  readonly accordions: readonly RawEopAccordion[];
}

interface BranchSeedRecord {
  readonly branch_id: string;
  readonly code: string;
  readonly name: string;
  readonly portfolio: EopPortfolio;
  readonly stream: EopStream;
  readonly region: string;
  readonly rbh_id: string;
  readonly rbh_name: string;
  readonly area_id: string;
  readonly area_name: string;
  readonly area_head_name: string;
  readonly cluster_id: string;
  readonly cluster_name: string;
  readonly sort_order: number;
  readonly rawWeights: EopIndependentCols;
  readonly isBehindBase: boolean;
  readonly ntbCounts: {
    readonly day: number;
    readonly mtd: number;
    readonly ytd: number;
    readonly targetYtd: number;
    readonly varianceYtd: number;
  };
}

export interface EopSeedCounts {
  readonly eopSnapshots: number;
  readonly eopBranches: number;
  readonly eopBranchBalances: number;
  readonly eopBranchPortfolioExtras: number;
}

const RETAIL_SHARE_OF_ALL = 0.78 / (0.78 + 0.16);
const DIPLOMATIC_RATIO_OF_ALL = 0.04;
const DIRECT_SALES_RATIO_OF_ALL = 0.02;

function extractSummaryTotals(summary: RawEopSummary): Record<EopAccountType, EopIndependentCols> {
  const eopChart = summary.graph.charts.find((c) => c.id === 'eop');
  const mtdChart = summary.graph.charts.find((c) => c.id === 'mtd_avg');
  const ytdChart = summary.graph.charts.find((c) => c.id === 'ytd_avg');

  if (!eopChart || !mtdChart || !ytdChart) {
    throw new Error('eop_summary.json is missing required eop/mtd_avg/ytd_avg charts.');
  }

  const totals = {} as Record<EopAccountType, EopIndependentCols>;

  for (const acct of ACCOUNT_TYPES) {
    const seriesName = ACCOUNT_SERIES_NAMES[acct];
    const eopS = eopChart.data.find((s) => s.name === seriesName);
    const mtdS = mtdChart.data.find((s) => s.name === seriesName);
    const ytdS = ytdChart.data.find((s) => s.name === seriesName);

    if (!eopS || !mtdS || !ytdS) {
      throw new Error(`eop_summary.json missing series "${seriesName}" for ${acct}.`);
    }

    totals[acct] = {
      dec25: eopS.values[0] ?? 0,
      mar26: eopS.values[1] ?? 0,
      jun26: eopS.values[2] ?? 0,
      mstart: eopS.values[3] ?? 0,
      lwd: eopS.values[4] ?? 0,
      cur: eopS.values[5] ?? 0,
      target: eopS.target ?? 0,
      ftm_sep: mtdS.values[0] ?? 0,
      ftm_oct: mtdS.values[1] ?? 0,
      sp_dec: ytdS.values[0] ?? 0,
      sp_aug: ytdS.values[1] ?? 0,
      ytd_sep: ytdS.values[2] ?? 0,
      ytd_oct: ytdS.values[3] ?? 0,
    };
  }

  return totals;
}

function parseRetailBranches(
  mockAssetsDir: string,
  book: RawEopBook,
): BranchSeedRecord[] {
  const regionByRbhId = new Map<string, string>();
  for (const item of book.list.items) {
    const parts = item.subtitle.split('·').map((s) => s.trim());
    regionByRbhId.set(item.id, parts[1] ?? parts[0] ?? '');
  }

  const branches: BranchSeedRecord[] = [];
  for (let i = 1; i <= 108; i += 1) {
    const code = `B${String(i).padStart(3, '0')}`;
    const raw = readJsonFile<RawEopBranchFile>(join(mockAssetsDir, 'eop', `${code}.json`));

    const rbhFilter = raw.filters.find((f) => f.level === 'RBH');
    const ahFilter = raw.filters.find((f) => f.level === 'AREA_HEAD');
    const cmFilter = raw.filters.find((f) => f.level === 'CLUSTER_MANAGER');

    const rbhId = rbhFilter?.selected_id ?? '';
    const rbhName = rbhFilter?.options.find((o) => o.id === rbhId)?.name ?? '';
    const areaId = ahFilter?.selected_id ?? '';
    const areaHeadName = ahFilter?.options.find((o) => o.id === areaId)?.name ?? '';
    const clusterId = cmFilter?.selected_id ?? '';
    const clusterName = cmFilter?.options.find((o) => o.id === clusterId)?.name ?? '';

    const topAcc = raw.accordions.find((a) => a.id === 'top_branches');
    const tip = topAcc?.rows[0]?.tip ?? '';
    const tipLines = tip.split('\n').map((l) => l.trim());
    const areaLine = tipLines.find((l) => l.startsWith('Area: '))?.slice(6).trim() ?? '';
    const stream: EopStream = tip.includes('Islamic Banking') ? 'ISLAMIC' : 'CONVENTIONAL';

    const ntbAcc = raw.accordions.find((a) => a.id === 'ntb');
    const ntbValue = (label: string): number =>
      Math.round(ntbAcc?.rows.find((r) => r.name === label)?.value ?? 0);

    const v = raw.main_card.values;
    const isBehind = v.ytd < 0;

    branches.push({
      branch_id: code,
      code,
      name: raw.graph.title,
      portfolio: 'RETAIL',
      stream,
      region: regionByRbhId.get(rbhId) ?? '',
      rbh_id: rbhId,
      rbh_name: rbhName,
      area_id: areaId,
      area_name: areaLine,
      area_head_name: areaHeadName,
      cluster_id: clusterId,
      cluster_name: clusterName,
      sort_order: i - 1,
      rawWeights: {
        dec25: Math.max(1, v.dec25),
        mar26: Math.max(1, v.mar26),
        jun26: Math.max(1, v.jun26),
        mstart: Math.max(1, v.mstart * (isBehind ? 0.87 : 1)),
        lwd: Math.max(1, v.lwd * (isBehind ? 0.86 : 1)),
        cur: Math.max(1, v.cur * (isBehind ? 0.85 : 1)),
        target: Math.max(1, v.target),
        sp_dec: Math.max(1, v.spDec),
        sp_aug: Math.max(1, v.spAug),
        ftm_sep: Math.max(1, v.ftmSep),
        ftm_oct: Math.max(1, v.ftmOct),
        ytd_sep: Math.max(1, v.ytdSep),
        ytd_oct: Math.max(1, v.ytdOct),
      },
      isBehindBase: isBehind,
      ntbCounts: {
        day: ntbValue('Accounts opened today'),
        mtd: ntbValue('Opened MTD'),
        ytd: ntbValue('Opened YTD'),
        targetYtd: ntbValue('Target YTD'),
        varianceYtd: ntbValue('Variance YTD'),
      },
    });
  }

  return branches;
}

function buildSmeBranches(ntbRaw: RawNtbReport, startOrder: number): BranchSeedRecord[] {
  const rng = createSeededRng(20260922);
  const existingSme = ntbRaw.service_centers.filter((sc) => sc.segment === 'SME');

  const extraTemplates: ReadonlyArray<{
    readonly name: string;
    readonly rbhName: string;
    readonly region: string;
    readonly hubCode: string;
    readonly hubName: string;
    readonly hubManager: string;
    readonly stream: EopStream;
  }> = [
    {
      name: 'Gulberg SME Center',
      rbhName: 'Nouman Mughal',
      region: 'SME North',
      hubCode: 'H101',
      hubName: 'DHA Branch Lahore',
      hubManager: 'Tariq Mehmood',
      stream: 'CONVENTIONAL',
    },
    {
      name: 'Johar Town SME Branch',
      rbhName: 'Nouman Mughal',
      region: 'SME North',
      hubCode: 'H101',
      hubName: 'DHA Branch Lahore',
      hubManager: 'Tariq Mehmood',
      stream: 'ISLAMIC',
    },
    {
      name: 'Sialkot Industrial SME',
      rbhName: 'Nouman Mughal',
      region: 'SME North',
      hubCode: 'H102',
      hubName: 'Saddar Rawalpindi',
      hubManager: 'Saima Akhtar',
      stream: 'CONVENTIONAL',
    },
    {
      name: 'Gujranwala Trade Hub SME',
      rbhName: 'Nouman Mughal',
      region: 'SME North',
      hubCode: 'H102',
      hubName: 'Saddar Rawalpindi',
      hubManager: 'Saima Akhtar',
      stream: 'ISLAMIC',
    },
    {
      name: 'SITE Industrial SME',
      rbhName: 'Aamir Raza',
      region: 'SME South',
      hubCode: 'H103',
      hubName: 'Shahrah-e-Faisal SME Hub',
      hubManager: 'Khalid Shah',
      stream: 'CONVENTIONAL',
    },
    {
      name: 'Korangi Trade SME',
      rbhName: 'Aamir Raza',
      region: 'SME South',
      hubCode: 'H103',
      hubName: 'Shahrah-e-Faisal SME Hub',
      hubManager: 'Khalid Shah',
      stream: 'ISLAMIC',
    },
    {
      name: 'Multan Industrial SME',
      rbhName: 'Aamir Raza',
      region: 'SME South',
      hubCode: 'H104',
      hubName: 'Clifton Business Hub',
      hubManager: 'Mehwish Ali',
      stream: 'CONVENTIONAL',
    },
    {
      name: 'Quetta Commercial SME',
      rbhName: 'Aamir Raza',
      region: 'SME South',
      hubCode: 'H104',
      hubName: 'Clifton Business Hub',
      hubManager: 'Mehwish Ali',
      stream: 'CONVENTIONAL',
    },
  ];

  const rbhIdFor = (name: string): string =>
    name === 'Nouman Mughal' ? 'SME_RBH_1' : 'SME_RBH_2';

  interface SmeTemplate {
    readonly name: string;
    readonly rbhName: string;
    readonly region: string;
    readonly hubCode: string;
    readonly hubName: string;
    readonly hubManager: string;
    readonly stream: EopStream;
  }

  const combined: SmeTemplate[] = [
    ...existingSme.map(
      (sc): SmeTemplate => ({
        name: sc.name,
        rbhName: sc.rbh_sme || 'Nouman Mughal',
        region: sc.sme_region || sc.region || 'SME North',
        hubCode: sc.hub_code || 'H101',
        hubName: sc.hub_name || 'SME Hub',
        hubManager: sc.hub_manager || 'Tariq Mehmood',
        stream: sc.stream === 'Islamic Banking' ? 'ISLAMIC' : 'CONVENTIONAL',
      }),
    ),
    ...extraTemplates,
  ];

  return combined.map((item, idx) => {
    const code = `S${String(idx + 1).padStart(3, '0')}`;
    const baseScale = 0.75 + rng() * 0.55;
    const isBehind = idx % 4 === 2;
    const curBias = isBehind ? 0.84 : 1.04 + rng() * 0.1;

    const dec25 = round2(1000 * baseScale);
    const cur = round2(dec25 * curBias);
    const ntbYtd = Math.round(70 + rng() * 55);
    const ntbTarget = Math.round(ntbYtd * (0.95 + rng() * 0.25));

    return {
      branch_id: code,
      code,
      name: item.name,
      portfolio: 'SME',
      stream: item.stream,
      region: item.region,
      rbh_id: rbhIdFor(item.rbhName),
      rbh_name: item.rbhName,
      area_id: '',
      area_name: item.region,
      area_head_name: '',
      cluster_id: item.hubCode,
      cluster_name: item.hubManager,
      sort_order: startOrder + idx,
      rawWeights: {
        dec25,
        mar26: round2(dec25 * (0.96 + rng() * 0.08)),
        jun26: round2(dec25 * (0.99 + rng() * 0.09)),
        mstart: round2(cur * 0.985),
        lwd: round2(cur * 0.996),
        cur,
        target: round2(dec25 * 1.16),
        sp_dec: round2(dec25 * 0.96),
        sp_aug: round2(cur * 0.94),
        ftm_sep: round2(cur * 0.975),
        ftm_oct: round2(cur * 0.99),
        ytd_sep: round2(cur * 0.95),
        ytd_oct: round2(cur * 0.965),
      },
      isBehindBase: isBehind,
      ntbCounts: {
        day: Math.max(1, Math.round(ntbYtd / 95)),
        mtd: Math.max(4, Math.round(ntbYtd / 9)),
        ytd: ntbYtd,
        targetYtd: ntbTarget,
        varianceYtd: ntbYtd - ntbTarget,
      },
    };
  });
}

function buildDiplomaticBranches(startOrder: number): BranchSeedRecord[] {
  const defs: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly region: string;
    readonly stream: EopStream;
    readonly weight: number;
    readonly behind: boolean;
  }> = [
    {
      id: 'D001',
      name: 'Diplomatic Enclave Islamabad',
      region: 'Federal Region',
      stream: 'CONVENTIONAL',
      weight: 1.45,
      behind: false,
    },
    {
      id: 'D002',
      name: 'Clifton Diplomatic Branch',
      region: 'South Region',
      stream: 'CONVENTIONAL',
      weight: 1.15,
      behind: false,
    },
    {
      id: 'D003',
      name: 'Gulberg Consular Branch',
      region: 'Central Region',
      stream: 'ISLAMIC',
      weight: 0.9,
      behind: true,
    },
    {
      id: 'D004',
      name: 'Peshawar Diplomatic Desk',
      region: 'North Region',
      stream: 'CONVENTIONAL',
      weight: 0.65,
      behind: false,
    },
  ];

  return defs.map((d, idx) => {
    const dec25 = round2(1000 * d.weight);
    const cur = round2(dec25 * (d.behind ? 0.85 : 1.08));
    return {
      branch_id: d.id,
      code: d.id,
      name: d.name,
      portfolio: 'DIPLOMATIC',
      stream: d.stream,
      region: d.region,
      rbh_id: '',
      rbh_name: '',
      area_id: '',
      area_name: d.region,
      area_head_name: '',
      cluster_id: '',
      cluster_name: '',
      sort_order: startOrder + idx,
      rawWeights: {
        dec25,
        mar26: round2(dec25 * 1.01),
        jun26: round2(dec25 * 1.04),
        mstart: round2(cur * 0.985),
        lwd: round2(cur * 0.997),
        cur,
        target: round2(dec25 * 1.12),
        sp_dec: round2(dec25 * 0.97),
        sp_aug: round2(cur * 0.95),
        ftm_sep: round2(cur * 0.975),
        ftm_oct: round2(cur * 0.992),
        ytd_sep: round2(cur * 0.96),
        ytd_oct: round2(cur * 0.975),
      },
      isBehindBase: d.behind,
      ntbCounts: {
        day: 1,
        mtd: 6 + idx,
        ytd: 48 + idx * 7,
        targetYtd: 55 + idx * 7,
        varianceYtd: -7,
      },
    };
  });
}

function buildDirectSalesUnits(startOrder: number): BranchSeedRecord[] {
  const defs: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly region: string;
    readonly weight: number;
    readonly behind: boolean;
  }> = [
    { id: 'RSM_01', name: 'Imran Qadir', region: 'South Region', weight: 1.3, behind: false },
    { id: 'RSM_02', name: 'Faisal Butt', region: 'North Region', weight: 1.15, behind: false },
    { id: 'RSM_03', name: 'Kamran Siddiqui', region: 'Central Region', weight: 0.95, behind: true },
    { id: 'RSM_04', name: 'Sadia Nawaz', region: 'Federal Region', weight: 0.85, behind: false },
  ];

  return defs.map((d, idx) => {
    const dec25 = round2(1000 * d.weight);
    const cur = round2(dec25 * (d.behind ? 0.86 : 1.09));
    return {
      branch_id: d.id,
      code: d.id,
      name: d.name,
      portfolio: 'DIRECT_SALES',
      stream: 'CONVENTIONAL',
      region: d.region,
      rbh_id: '',
      rbh_name: '',
      area_id: '',
      area_name: d.region,
      area_head_name: '',
      cluster_id: '',
      cluster_name: '',
      sort_order: startOrder + idx,
      rawWeights: {
        dec25,
        mar26: round2(dec25 * 1.02),
        jun26: round2(dec25 * 1.05),
        mstart: round2(cur * 0.985),
        lwd: round2(cur * 0.996),
        cur,
        target: round2(dec25 * 1.14),
        sp_dec: round2(dec25 * 0.96),
        sp_aug: round2(cur * 0.94),
        ftm_sep: round2(cur * 0.97),
        ftm_oct: round2(cur * 0.99),
        ytd_sep: round2(cur * 0.95),
        ytd_oct: round2(cur * 0.97),
      },
      isBehindBase: d.behind,
      ntbCounts: {
        day: 2,
        mtd: 18 + idx * 3,
        ytd: 140 + idx * 20,
        targetYtd: 155 + idx * 20,
        varianceYtd: -15,
      },
    };
  });
}

function allocateGroupBalances(
  branches: readonly BranchSeedRecord[],
  groupTotals: Record<EopAccountType, EopIndependentCols>,
): Map<string, Record<EopAccountType, EopFullCols>> {
  const result = new Map<string, Record<EopAccountType, EopFullCols>>();
  for (const b of branches) {
    result.set(b.branch_id, {} as Record<EopAccountType, EopFullCols>);
  }

  for (const acct of ACCOUNT_TYPES) {
    const totals = groupTotals[acct];
    const perCol = {} as Record<keyof EopIndependentCols, number[]>;
    for (const key of INDEPENDENT_KEYS) {
      const weights = branches.map((b) => b.rawWeights[key]);
      perCol[key] = distributeExact(totals[key], weights);
    }

    branches.forEach((b, idx) => {
      const base: EopIndependentCols = {
        dec25: perCol.dec25[idx] ?? 0,
        mar26: perCol.mar26[idx] ?? 0,
        jun26: perCol.jun26[idx] ?? 0,
        mstart: perCol.mstart[idx] ?? 0,
        lwd: perCol.lwd[idx] ?? 0,
        cur: perCol.cur[idx] ?? 0,
        target: perCol.target[idx] ?? 0,
        sp_dec: perCol.sp_dec[idx] ?? 0,
        sp_aug: perCol.sp_aug[idx] ?? 0,
        ftm_sep: perCol.ftm_sep[idx] ?? 0,
        ftm_oct: perCol.ftm_oct[idx] ?? 0,
        ytd_sep: perCol.ytd_sep[idx] ?? 0,
        ytd_oct: perCol.ytd_oct[idx] ?? 0,
      };
      const entry = result.get(b.branch_id);
      if (entry) {
        entry[acct] = deriveEopMovements(base);
      }
    });
  }

  return result;
}

function scaleTotals(
  totals: Record<EopAccountType, EopIndependentCols>,
  factor: number,
): Record<EopAccountType, EopIndependentCols> {
  const out = {} as Record<EopAccountType, EopIndependentCols>;
  for (const acct of ACCOUNT_TYPES) {
    const src = totals[acct];
    out[acct] = {
      dec25: round2(src.dec25 * factor),
      mar26: round2(src.mar26 * factor),
      jun26: round2(src.jun26 * factor),
      mstart: round2(src.mstart * factor),
      lwd: round2(src.lwd * factor),
      cur: round2(src.cur * factor),
      target: round2(src.target * factor),
      sp_dec: round2(src.sp_dec * factor),
      sp_aug: round2(src.sp_aug * factor),
      ftm_sep: round2(src.ftm_sep * factor),
      ftm_oct: round2(src.ftm_oct * factor),
      ytd_sep: round2(src.ytd_sep * factor),
      ytd_oct: round2(src.ytd_oct * factor),
    };
  }
  return out;
}

function subtractTotals(
  allTotals: Record<EopAccountType, EopIndependentCols>,
  partTotals: Record<EopAccountType, EopIndependentCols>,
): Record<EopAccountType, EopIndependentCols> {
  const out = {} as Record<EopAccountType, EopIndependentCols>;
  for (const acct of ACCOUNT_TYPES) {
    const a = allTotals[acct];
    const p = partTotals[acct];
    out[acct] = {
      dec25: round2(a.dec25 - p.dec25),
      mar26: round2(a.mar26 - p.mar26),
      jun26: round2(a.jun26 - p.jun26),
      mstart: round2(a.mstart - p.mstart),
      lwd: round2(a.lwd - p.lwd),
      cur: round2(a.cur - p.cur),
      target: round2(a.target - p.target),
      sp_dec: round2(a.sp_dec - p.sp_dec),
      sp_aug: round2(a.sp_aug - p.sp_aug),
      ftm_sep: round2(a.ftm_sep - p.ftm_sep),
      ftm_oct: round2(a.ftm_oct - p.ftm_oct),
      ytd_sep: round2(a.ytd_sep - p.ytd_sep),
      ytd_oct: round2(a.ytd_oct - p.ytd_oct),
    };
  }
  return out;
}

function deriveHistoricalRow(
  latest: EopFullCols,
  snapshotDate: '2026-09-15' | '2026-08-31',
): EopFullCols {
  if (snapshotDate === '2026-09-15') {
    const cur = round2(latest.mstart + (latest.cur - latest.mstart) * 0.65);
    const lwd = round2(latest.mstart + (latest.cur - latest.mstart) * 0.58);
    const ftmOct = round2(latest.ftm_sep + (latest.ftm_oct - latest.ftm_sep) * 0.65);
    const ytdOct = round2(latest.ytd_sep + (latest.ytd_oct - latest.ytd_sep) * 0.65);

    return deriveEopMovements({
      dec25: latest.dec25,
      mar26: latest.mar26,
      jun26: latest.jun26,
      mstart: latest.mstart,
      lwd,
      cur,
      target: latest.target,
      sp_dec: latest.sp_dec,
      sp_aug: latest.sp_aug,
      ftm_sep: latest.ftm_sep,
      ftm_oct: ftmOct,
      ytd_sep: latest.ytd_sep,
      ytd_oct: ytdOct,
    });
  }

  const cur = latest.mstart;
  const lwd = round2(cur * 0.997);
  const prevMonthStart = round2(latest.jun26 + (latest.mstart - latest.jun26) * 0.55);
  const ftmPrev = round2(latest.ftm_sep * 0.985);
  const ytdPrev = round2(latest.ytd_sep * 0.99);

  return deriveEopMovements({
    dec25: latest.dec25,
    mar26: latest.mar26,
    jun26: latest.jun26,
    mstart: prevMonthStart,
    lwd,
    cur,
    target: latest.target,
    sp_dec: latest.sp_dec,
    sp_aug: latest.sp_aug,
    ftm_sep: ftmPrev,
    ftm_oct: latest.ftm_sep,
    ytd_sep: ytdPrev,
    ytd_oct: latest.ytd_sep,
  });
}

export class EopSeeder {
  static sourceFiles(mockAssetsDir: string): string[] {
    const files = [
      join(mockAssetsDir, 'eop_summary.json'),
      join(mockAssetsDir, 'eop', 'book.json'),
      join(mockAssetsDir, 'ntb_report.json'),
    ];
    for (let i = 1; i <= 108; i += 1) {
      files.push(join(mockAssetsDir, 'eop', `B${String(i).padStart(3, '0')}.json`));
    }
    return files;
  }

  seed(db: SqliteDatabaseService, mockAssetsDir: string): EopSeedCounts {
    const summary = readJsonFile<RawEopSummary>(join(mockAssetsDir, 'eop_summary.json'));
    const book = readJsonFile<RawEopBook>(join(mockAssetsDir, 'eop', 'book.json'));
    const ntbRaw = readJsonFile<RawNtbReport>(join(mockAssetsDir, 'ntb_report.json'));
    const seededAt = new Date().toISOString();

    const retailBranches = parseRetailBranches(mockAssetsDir, book);
    const smeBranches = buildSmeBranches(ntbRaw, retailBranches.length);
    const diploBranches = buildDiplomaticBranches(retailBranches.length + smeBranches.length);
    const dsBranches = buildDirectSalesUnits(
      retailBranches.length + smeBranches.length + diploBranches.length,
    );
    const allBranches = [...retailBranches, ...smeBranches, ...diploBranches, ...dsBranches];

    const allBookTotals = extractSummaryTotals(summary);
    const retailTotals = scaleTotals(allBookTotals, RETAIL_SHARE_OF_ALL);
    const smeTotals = subtractTotals(allBookTotals, retailTotals);
    const diploTotals = scaleTotals(allBookTotals, DIPLOMATIC_RATIO_OF_ALL);
    const dsTotals = scaleTotals(allBookTotals, DIRECT_SALES_RATIO_OF_ALL);

    const latestBalances = new Map<string, Record<EopAccountType, EopFullCols>>([
      ...allocateGroupBalances(retailBranches, retailTotals),
      ...allocateGroupBalances(smeBranches, smeTotals),
      ...allocateGroupBalances(diploBranches, diploTotals),
      ...allocateGroupBalances(dsBranches, dsTotals),
    ]);

    const insertBranch = db.prepare(`
      INSERT INTO eop_branches (
        branch_id, code, name, portfolio, stream, region, rbh_id, rbh_name,
        area_id, area_name, area_head_name, cluster_id, cluster_name, sort_order
      ) VALUES (
        :branch_id, :code, :name, :portfolio, :stream, :region, :rbh_id, :rbh_name,
        :area_id, :area_name, :area_head_name, :cluster_id, :cluster_name, :sort_order
      );
    `);

    for (const b of allBranches) {
      insertBranch.run({
        branch_id: b.branch_id,
        code: b.code,
        name: b.name,
        portfolio: b.portfolio,
        stream: b.stream,
        region: b.region,
        rbh_id: b.rbh_id,
        rbh_name: b.rbh_name,
        area_id: b.area_id,
        area_name: b.area_name,
        area_head_name: b.area_head_name,
        cluster_id: b.cluster_id,
        cluster_name: b.cluster_name,
        sort_order: b.sort_order,
      });
    }

    const latestLabels = book.column_labels;
    const sep15Labels: Record<string, string> = {
      ...latestLabels,
      lwd: '14-Sep-26',
      cur: '15-Sep-26',
    };
    const aug31Labels: Record<string, string> = {
      ...latestLabels,
      mstart: 'Jul-26',
      lwd: '28-Aug-26',
      cur: '31-Aug-26',
      ftmSep: 'FTM Avg Jul',
      ftmOct: 'FTM Avg Aug',
      ytdSep: 'YTD Avg Jul',
      ytdOct: 'YTD Avg Aug',
    };

    const snapshots: ReadonlyArray<{
      readonly asOfDate: '2026-09-22' | '2026-09-15' | '2026-08-31';
      readonly isLatest: 0 | 1;
      readonly labels: Record<string, string>;
      readonly ntbAsOfLabel: string;
      readonly casaSummaryDate: string;
      readonly ntbScale: number;
    }> = [
      {
        asOfDate: '2026-09-22',
        isLatest: 1,
        labels: latestLabels,
        ntbAsOfLabel: '21-Sep-26',
        casaSummaryDate: '31-Jul-2026',
        ntbScale: 1,
      },
      {
        asOfDate: '2026-09-15',
        isLatest: 0,
        labels: sep15Labels,
        ntbAsOfLabel: '14-Sep-26',
        casaSummaryDate: '31-Jul-2026',
        ntbScale: 0.94,
      },
      {
        asOfDate: '2026-08-31',
        isLatest: 0,
        labels: aug31Labels,
        ntbAsOfLabel: '30-Aug-26',
        casaSummaryDate: '31-Jul-2026',
        ntbScale: 0.86,
      },
    ];

    const insertSnapshot = db.prepare(`
      INSERT INTO eop_snapshots (
        as_of_date, is_latest, column_labels_json, ntb_as_of_label, casa_summary_date, seeded_at
      ) VALUES (
        :as_of_date, :is_latest, :column_labels_json, :ntb_as_of_label, :casa_summary_date, :seeded_at
      );
    `);

    const insertBalance = db.prepare(`
      INSERT INTO eop_branch_balances (
        as_of_date, branch_id, account_type,
        dec25, mar26, jun26, mstart, lwd, cur,
        target, odc, mtd, ytd, variance,
        sp_dec, sp_aug, ftm_sep, ftm_oct, ytd_sep, ytd_oct, mtd_avg, ytd_avg, ytd_aug_avg
      ) VALUES (
        :as_of_date, :branch_id, :account_type,
        :dec25, :mar26, :jun26, :mstart, :lwd, :cur,
        :target, :odc, :mtd, :ytd, :variance,
        :sp_dec, :sp_aug, :ftm_sep, :ftm_oct, :ytd_sep, :ytd_oct, :mtd_avg, :ytd_avg, :ytd_aug_avg
      );
    `);

    const insertExtras = db.prepare(`
      INSERT INTO eop_branch_portfolio_extras (
        as_of_date, branch_id,
        ntb_day, ntb_mtd, ntb_ytd, ntb_target_ytd, ntb_variance_ytd,
        ca_etb, ca_ntb, ca_ytd_etb, ca_ytd_ntb,
        sa_etb, sa_ntb, sa_ytd_etb, sa_ytd_ntb
      ) VALUES (
        :as_of_date, :branch_id,
        :ntb_day, :ntb_mtd, :ntb_ytd, :ntb_target_ytd, :ntb_variance_ytd,
        :ca_etb, :ca_ntb, :ca_ytd_etb, :ca_ytd_ntb,
        :sa_etb, :sa_ntb, :sa_ytd_etb, :sa_ytd_ntb
      );
    `);

    let balanceCount = 0;
    let extrasCount = 0;

    for (const snap of snapshots) {
      insertSnapshot.run({
        as_of_date: snap.asOfDate,
        is_latest: snap.isLatest,
        column_labels_json: JSON.stringify(snap.labels),
        ntb_as_of_label: snap.ntbAsOfLabel,
        casa_summary_date: snap.casaSummaryDate,
        seeded_at: seededAt,
      });

      for (const branch of allBranches) {
        const latestByAcct = latestBalances.get(branch.branch_id);
        if (!latestByAcct) {
          continue;
        }

        const snapRows = {} as Record<EopAccountType, EopFullCols>;
        for (const acct of ACCOUNT_TYPES) {
          const row =
            snap.asOfDate === '2026-09-22'
              ? latestByAcct[acct]
              : deriveHistoricalRow(latestByAcct[acct], snap.asOfDate);
          snapRows[acct] = row;

          insertBalance.run({
            as_of_date: snap.asOfDate,
            branch_id: branch.branch_id,
            account_type: acct,
            dec25: row.dec25,
            mar26: row.mar26,
            jun26: row.jun26,
            mstart: row.mstart,
            lwd: row.lwd,
            cur: row.cur,
            target: row.target,
            odc: row.odc,
            mtd: row.mtd,
            ytd: row.ytd,
            variance: row.variance,
            sp_dec: row.sp_dec,
            sp_aug: row.sp_aug,
            ftm_sep: row.ftm_sep,
            ftm_oct: row.ftm_oct,
            ytd_sep: row.ytd_sep,
            ytd_oct: row.ytd_oct,
            mtd_avg: row.mtd_avg,
            ytd_avg: row.ytd_avg,
            ytd_aug_avg: row.ytd_aug_avg,
          });
          balanceCount += 1;
        }

        const ca = snapRows.CA;
        const sa = snapRows.SA;
        const caEtb = round2(ca.cur * 0.7);
        const caNtb = round2(ca.cur - caEtb);
        const caYtdEtb = round2(ca.ytd * 0.35);
        const caYtdNtb = round2(ca.ytd - caYtdEtb);

        const saEtb = round2(sa.cur * 0.7);
        const saNtb = round2(sa.cur - saEtb);
        const saYtdEtb = round2(sa.ytd * 0.35);
        const saYtdNtb = round2(sa.ytd - saYtdEtb);

        const ntbDay = Math.max(0, Math.round(branch.ntbCounts.day * snap.ntbScale));
        const ntbMtd = Math.max(0, Math.round(branch.ntbCounts.mtd * snap.ntbScale));
        const ntbYtd = Math.max(0, Math.round(branch.ntbCounts.ytd * snap.ntbScale));
        const ntbTargetYtd = branch.ntbCounts.targetYtd;
        const ntbVarianceYtd =
          snap.ntbScale === 1 ? branch.ntbCounts.varianceYtd : ntbYtd - ntbTargetYtd;

        insertExtras.run({
          as_of_date: snap.asOfDate,
          branch_id: branch.branch_id,
          ntb_day: ntbDay,
          ntb_mtd: ntbMtd,
          ntb_ytd: ntbYtd,
          ntb_target_ytd: ntbTargetYtd,
          ntb_variance_ytd: ntbVarianceYtd,
          ca_etb: caEtb,
          ca_ntb: caNtb,
          ca_ytd_etb: caYtdEtb,
          ca_ytd_ntb: caYtdNtb,
          sa_etb: saEtb,
          sa_ntb: saNtb,
          sa_ytd_etb: saYtdEtb,
          sa_ytd_ntb: saYtdNtb,
        });
        extrasCount += 1;
      }
    }

    return {
      eopSnapshots: snapshots.length,
      eopBranches: allBranches.length,
      eopBranchBalances: balanceCount,
      eopBranchPortfolioExtras: extrasCount,
    };
  }
}
