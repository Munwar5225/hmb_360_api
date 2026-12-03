import { describe, expect, it } from 'vitest';
import type {
  BehindBaseDataset,
  FlowsHeadPeriodSheet,
  FlowsMetaRecord,
  MovementDataset,
  WowDataset,
} from '../../../src/modules/eop-child/domain/entities/eop-child.entities';
import { BehindBaseCalculatorDomainService } from '../../../src/modules/eop-child/domain/services/behind-base-calculator.domain-service';
import {
  EOP_APOSTROPHE,
  EOP_MINUS,
  formatEopCount,
  formatEopNumber,
  formatEopPercent,
} from '../../../src/modules/eop-child/domain/services/eop-child-scope.helper';
import { FlowsCalculatorDomainService } from '../../../src/modules/eop-child/domain/services/flows-calculator.domain-service';
import { MovementCalculatorDomainService } from '../../../src/modules/eop-child/domain/services/movement-calculator.domain-service';
import { WeekOnWeekCalculatorDomainService } from '../../../src/modules/eop-child/domain/services/week-on-week-calculator.domain-service';
import { UserRoleScope } from '../../../src/shared/domain/role-scope.vo';
import {
  EntityNotFoundDomainException,
  HierarchyChainMismatchException,
  ScopeForbiddenDomainException,
} from '../../../src/shared/errors/domain.exceptions';

describe('EOP Child Pure Domain Calculators (Unit)', () => {
  describe('eop-child-scope formatting helpers', () => {
    it('formats numbers with Unicode minus, whole-number rounding, and 2dp for 0 < |v| < 0.5', () => {
      expect(formatEopNumber(1234.6)).toBe('1,235');
      expect(formatEopNumber(-447.81)).toBe(`${EOP_MINUS}448`);
      expect(formatEopNumber(0.25)).toBe('0.25');
      expect(formatEopNumber(-0.34)).toBe(`${EOP_MINUS}0.34`);
      expect(formatEopNumber(-0.0001)).toBe('0.00');
      expect(formatEopNumber(-0)).toBe('0');
      expect(formatEopCount(10500)).toBe('10,500');
      expect(formatEopPercent(27)).toBe('27.0%');
    });
  });

  describe('MovementCalculatorDomainService', () => {
    const calculator = new MovementCalculatorDomainService();

    const makeDataset = (partialClusters = false, clusterChange = -10): MovementDataset => ({
      meta: {
        asOfDate: '2026-09-22',
        title: 'CA Campaing Tracker - YTD',
        unit: 'PKR Million',
        displayDate: 'Deposit Profile as of - October, 31 2026',
        product: 'Current Account',
        segment: 'Retail',
        baselineLabel: '26-Aug-26',
        currentMonth: 'Oct',
        previousMonth: 'Sep',
        partialClusters,
      },
      clusters: [
        {
          clusterKey: 'B001',
          clusterBranch: 'IBB - Clifton',
          clusterManager: 'Zeeshan Ali',
          area: 'Karachi Area 1',
          areaHead: 'Soorat Khan',
          rbh: 'Syed Shehryar Ali Zaidi',
          spAvg: 800,
          ftmPrev: null,
          ftmCur: null,
          ytdAvg: 790,
          changeVal: clusterChange,
          sortOrder: 0,
        },
        {
          clusterKey: 'B013',
          clusterBranch: 'IBB - Gulberg',
          clusterManager: 'Muhammad Aamir Meraj',
          area: 'Lahore Area 1',
          areaHead: 'Adnan Tariq',
          rbh: 'Wasif Tanwir',
          spAvg: 1000,
          ftmPrev: 950,
          ftmCur: 970,
          ytdAvg: 1050,
          changeVal: 50,
          sortOrder: 1,
        },
      ],
      branches: [
        {
          branchKey: 'B001',
          name: 'IBB - Clifton',
          clusterKey: 'B001',
          clusterManager: 'Zeeshan Ali',
          area: 'Karachi Area 1',
          areaHead: 'Soorat Khan',
          rbh: 'Syed Shehryar Ali Zaidi',
          stream: 'Conventional Banking',
          spAvg: 500,
          ftmPrev: 490,
          ftmCur: 505,
          ytdAvg: 496,
          changeVal: -4,
          sortOrder: 0,
        },
        {
          branchKey: 'B002',
          name: 'IBB - Clifton Main',
          clusterKey: 'B001',
          clusterManager: 'Zeeshan Ali',
          area: 'Karachi Area 1',
          areaHead: 'Soorat Khan',
          rbh: 'Syed Shehryar Ali Zaidi',
          stream: 'Islamic Banking',
          spAvg: 300,
          ftmPrev: 300,
          ftmCur: 295,
          ytdAvg: 294,
          changeVal: -6,
          sortOrder: 1,
        },
      ],
    });

    it('sanitizes legacy Campaing typo and preserves null Δ MTD when FTM columns are absent', () => {
      const res = calculator.calculate({
        dataset: makeDataset(),
        scope: UserRoleScope.geRetail(),
        rbhId: 'Syed Shehryar Ali Zaidi',
      });

      expect(res.title).toBe('CA Campaign Tracker - YTD');
      expect(res.summary?.style).toBe('head');
      expect(res.list.items[0]?.mtd).toBeNull();
      expect(res.list.items[0]?.delta).toBe(-10);
    });

    it('emits reconciliation notice only when !partial && |sum(branch.delta) - cluster.delta| > 0.05', () => {
      const matched = calculator.calculate({
        dataset: makeDataset(false, -10),
        scope: UserRoleScope.geRetail(),
        rbhId: 'Syed Shehryar Ali Zaidi',
        areaId: 'Soorat Khan',
        managerId: 'B001',
      });
      expect(matched.notice).toBeUndefined();

      const mismatched = calculator.calculate({
        dataset: makeDataset(false, -25),
        scope: UserRoleScope.geRetail(),
        rbhId: 'Syed Shehryar Ali Zaidi',
        areaId: 'Soorat Khan',
        managerId: 'B001',
      });
      expect(mismatched.notice?.message).toContain(`${EOP_MINUS}10`);
      expect(mismatched.notice?.message).toContain(`${EOP_MINUS}25`);

      const suppressedPartial = calculator.calculate({
        dataset: makeDataset(true, -25),
        scope: UserRoleScope.geRetail(),
        rbhId: 'Syed Shehryar Ali Zaidi',
        areaId: 'Soorat Khan',
        managerId: 'B001',
      });
      expect(suppressedPartial.notice).toBeUndefined();

      const suppressedBranchRole = calculator.calculate({
        dataset: makeDataset(false, -25),
        scope: UserRoleScope.fromRaw('BRANCH', 'IBB - Clifton'),
      });
      expect(suppressedBranchRole.notice).toBeUndefined();
      expect(suppressedBranchRole.list.items).toHaveLength(1);
    });

    it('returns empty_note for SME root request and throws 403/404/422 on invalid drill inputs', () => {
      const smeScope = UserRoleScope.fromRaw('RBH_SME', 'Nouman Mughal');
      const empty = calculator.calculate({ dataset: makeDataset(), scope: smeScope });
      expect(empty.empty_note?.title).toContain('carries Retail branches only');
      expect(empty.list.items).toEqual([]);

      expect(() =>
        calculator.calculate({
          dataset: makeDataset(),
          scope: smeScope,
          rbhId: 'Wasif Tanwir',
        }),
      ).toThrow(ScopeForbiddenDomainException);

      expect(() =>
        calculator.calculate({
          dataset: makeDataset(),
          scope: UserRoleScope.geRetail(),
          rbhId: 'Unknown RBH',
        }),
      ).toThrow(EntityNotFoundDomainException);

      expect(() =>
        calculator.calculate({
          dataset: makeDataset(),
          scope: UserRoleScope.geRetail(),
          areaId: 'Soorat Khan',
        }),
      ).toThrow(HierarchyChainMismatchException);

      expect(() =>
        calculator.calculate({
          dataset: makeDataset(),
          scope: UserRoleScope.geRetail(),
          rbhId: 'Wasif Tanwir',
          areaId: 'Soorat Khan',
        }),
      ).toThrow(HierarchyChainMismatchException);
    });
  });

  describe('FlowsCalculatorDomainService', () => {
    const calculator = new FlowsCalculatorDomainService();
    const meta: FlowsMetaRecord = {
      asOfDate: '2026-09-22',
      title: 'Top 5 Inflow & Outflow',
      unit: 'Rs in Mn',
      displayDate: '2026-08-06',
      declaredHeads: { RETAIL: ['Syed Shehryar Ali Zaidi'], SME: ['Nouman Mughal'] },
    };

    it('computes 4 blocks in order, caps customer share at 100%, formats Unicode minus, and adds below-RBH notice', () => {
      const sheet: FlowsHeadPeriodSheet = {
        head: 'Nouman Mughal',
        period: 'ODC',
        branchInflow: [
          {
            id: 1,
            head: 'Nouman Mughal',
            period: 'ODC',
            flow: 'INFLOW',
            rankOrder: 2,
            branchName: 'Smaller Branch',
            amount: 10,
            region: 'SME North',
            area: 'SME North',
            areaHead: '',
            clusterBranch: '',
            clusterManager: '',
            rbh: '',
            hubName: 'DHA Branch Lahore',
            hubManager: 'Tariq Mehmood',
            rbhSme: 'Nouman Mughal',
            stream: 'Conventional Banking',
            customers: [],
          },
          {
            id: 2,
            head: 'Nouman Mughal',
            period: 'ODC',
            flow: 'INFLOW',
            rankOrder: 1,
            branchName: 'DHA Branch Lahore SME',
            amount: 30,
            region: 'SME North',
            area: 'SME North',
            areaHead: '',
            clusterBranch: '',
            clusterManager: '',
            rbh: '',
            hubName: 'DHA Branch Lahore',
            hubManager: 'Tariq Mehmood',
            rbhSme: 'Nouman Mughal',
            stream: 'Conventional Banking',
            customers: [
              { customerRank: 1, customerName: 'Big Corp', amount: 35 },
              { customerRank: 2, customerName: 'Small Corp', amount: 5 },
            ],
          },
        ],
        clientInflow: [],
        branchOutflow: [],
        clientOutflow: [
          {
            id: 3,
            head: 'Nouman Mughal',
            period: 'ODC',
            flow: 'OUTFLOW',
            rankOrder: 1,
            clientName: 'Outflow Client',
            amount: -120.4,
            branchName: 'DHA Branch Lahore SME',
            region: 'SME North',
            area: 'SME North',
            areaHead: '',
            clusterBranch: '',
            clusterManager: '',
            rbh: '',
            hubName: 'DHA Branch Lahore',
            hubManager: 'Tariq Mehmood',
            rbhSme: 'Nouman Mughal',
            stream: 'Islamic Banking',
          },
        ],
      };

      const hmScope = UserRoleScope.fromRaw('HUB_MANAGER', 'Tariq Mehmood');
      const res = calculator.buildLevel2Response({
        meta,
        segment: 'SME',
        scope: hmScope,
        sheet,
      });

      expect(res.notice).toEqual({
        title: 'Cut by RBH-SME only.',
        message: `This report publishes one Top-5 sheet per SME RBH, so Tariq Mehmood reads Nouman Mughal${EOP_APOSTROPHE}s sheet.`,
      });
      expect(res.blocks?.map((b) => `${b.side}:${b.flow}`)).toEqual([
        'Branch:Inflow',
        'Client:Inflow',
        'Branch:Outflow',
        'Client:Outflow',
      ]);

      const firstBranch = res.blocks?.[0]?.rows[0];
      expect(firstBranch?.rank).toBe(1);
      expect(firstBranch?.name).toBe('DHA Branch Lahore SME');
      expect(firstBranch?.share_pct).toBe(75);
      expect(firstBranch?.top_customers_sum).toBe(40);
      expect(firstBranch?.top_customers_pct).toBe(100);
      expect(firstBranch?.customers?.[0]?.share_pct).toBe(100);

      const firstClientOut = res.blocks?.[3]?.rows[0];
      expect(firstClientOut?.amount).toBe(120.4);
      expect(firstClientOut?.summary_details?.[0]?.value).toBe(`${EOP_MINUS}120 Rs in Mn`);
      expect(firstClientOut?.details?.some((d) => d.label === 'Cluster / Hub')).toBe(true);
      expect(firstClientOut?.stream_badge).toBe('Islamic Banking');
    });
  });

  describe('WeekOnWeekCalculatorDomainService', () => {
    const calculator = new WeekOnWeekCalculatorDomainService();

    const dataset: WowDataset = {
      meta: {
        asOfDate: '2026-09-22',
        title: 'Weekly Service Centre Performance Report',
        unit: 'Rs in Mn',
        dated: '2-Nov-2026',
        columns: [{ key: 'comm_var', label: 'Comm. Var' }],
      },
      branches: [
        {
          branchKey: 'B001',
          name: 'IBB - Clifton',
          rbh: 'Syed Shehryar Ali Zaidi',
          areaHead: 'Soorat Khan',
          area: 'Karachi Area 1',
          clusterManager: 'Zeeshan Ali',
          clusterBranch: 'IBB - Clifton',
          clusterCompositeKey: 'Soorat Khan|Zeeshan Ali|IBB - Clifton',
          stream: 'Conventional Banking',
          sp: null,
          today: 100,
          wtd: 10,
          weekComm: 10,
          commVar: 0,
          sortOrder: 0,
        },
        {
          branchKey: 'B002',
          name: 'IBB - Clifton Main',
          rbh: 'Syed Shehryar Ali Zaidi',
          areaHead: 'Soorat Khan',
          area: 'Karachi Area 1',
          clusterManager: 'Zeeshan Ali',
          clusterBranch: 'IBB - Clifton',
          clusterCompositeKey: 'Soorat Khan|Zeeshan Ali|IBB - Clifton',
          stream: 'Conventional Banking',
          sp: null,
          today: 200,
          wtd: -5,
          weekComm: 20,
          commVar: null,
          sortOrder: 1,
        },
      ],
    };

    it('omits all-null metrics, treats null comm_var as off-commitment, and resolves composite manager_id', () => {
      const l1 = calculator.calculate({ dataset, scope: UserRoleScope.geRetail() });
      expect(l1.summary?.kicker).toBe('THE BOOK THIS WEEK');
      expect(l1.summary?.on_commitment).toBe(1);
      expect(l1.summary?.off_commitment).toBe(1);
      expect(l1.summary?.values.sp).toBeUndefined();
      expect(l1.summary?.values.today).toBe(300);

      const l4 = calculator.calculate({
        dataset,
        scope: UserRoleScope.geRetail(),
        rbhId: 'Syed Shehryar Ali Zaidi',
        areaId: 'Soorat Khan',
        managerId: 'Soorat Khan|Zeeshan Ali|IBB - Clifton',
      });
      expect(l4.summary?.style).toBe('leaf_total');
      expect(l4.list.items[0]?.is_on_commitment).toBe(true);
      expect(l4.list.items[1]?.is_on_commitment).toBe(false);
    });
  });

  describe('BehindBaseCalculatorDomainService', () => {
    const calculator = new BehindBaseCalculatorDomainService();

    const smeDataset: BehindBaseDataset = {
      meta: {
        asOfDate: '2026-09-22',
        title: 'Behind Base Analysis',
        unit: 'PKR Mn',
        asOfDisplay: '24-Jul-26',
        columns: ['01-Dec-25', '26-Jul-26', 'YTD'],
        segments: {
          RETAIL: {
            bookHead: 'Faheem Elahi',
            totalLabel: 'Total CM',
            volumeLabel: 'Total - FE',
            summaryLabel: 'SUMMARY – FE',
            heads: [],
          },
          SME: {
            bookHead: 'Aamir Hameed Piracha',
            totalLabel: 'Total HM',
            volumeLabel: 'Total - AHP',
            summaryLabel: 'SUMMARY – AHP',
            heads: ['Nouman Mughal', 'Aamir Raza'],
          },
        },
      },
      segment: 'SME',
      managers: [
        {
          segment: 'SME',
          entryType: 'MANAGER',
          managerKey: 'H101',
          head: 'Nouman Mughal',
          baseVal: 100,
          currentVal: 110,
          ytdVal: 10,
          sortOrder: 0,
        },
        {
          segment: 'SME',
          entryType: 'MANAGER',
          managerKey: 'H201',
          head: 'Aamir Raza',
          baseVal: 100,
          currentVal: 80,
          ytdVal: -20,
          sortOrder: 1,
        },
      ],
      managersSelf: [
        {
          segment: 'SME',
          entryType: 'MANAGER_SELF',
          managerKey: 'H101',
          head: 'Nouman Mughal',
          baseVal: 50,
          currentVal: 50,
          ytdVal: 0,
          sortOrder: 0,
        },
        {
          segment: 'SME',
          entryType: 'MANAGER_SELF',
          managerKey: 'H201',
          head: 'Aamir Raza',
          baseVal: 50,
          currentVal: 40,
          ytdVal: -10,
          sortOrder: 1,
        },
      ],
      serviceCenters: [
        {
          segment: 'SME',
          scKey: 'B037',
          name: 'SC Positive',
          head: 'Nouman Mughal',
          area: 'SME North',
          areaHead: '',
          managerKey: 'H101',
          managerBranch: 'Hub 1',
          managerName: 'Tariq Mehmood',
          stream: 'Conventional Banking',
          baseVal: 100,
          currentVal: 120,
          ytdVal: 20,
          sortOrder: 0,
        },
        {
          segment: 'SME',
          scKey: 'B038',
          name: 'SC Zero',
          head: 'Nouman Mughal',
          area: 'SME North',
          areaHead: '',
          managerKey: 'H101',
          managerBranch: 'Hub 1',
          managerName: 'Tariq Mehmood',
          stream: 'Conventional Banking',
          baseVal: 100,
          currentVal: 100,
          ytdVal: 0,
          sortOrder: 1,
        },
        {
          segment: 'SME',
          scKey: 'B041',
          name: 'SC Negative',
          head: 'Aamir Raza',
          area: 'SME South',
          areaHead: '',
          managerKey: 'H201',
          managerBranch: 'Hub 2',
          managerName: 'Khalid Shah',
          stream: 'Conventional Banking',
          baseVal: 100,
          currentVal: 70,
          ytdVal: -30,
          sortOrder: 2,
        },
      ],
    };

    it('emits whole-book breakup on L1, sorts by behind DESC then ytd ASC, and rejects area_id on SME', () => {
      const l1 = calculator.calculate({ dataset: smeDataset, scope: UserRoleScope.geRetail() });
      expect(l1.breakup?.rows).toEqual([
        { label: 'Hub Mgr.', behind: 1, total: 2, behind_pct: 50 },
        { label: 'Hub Mgr. Self', behind: 1, total: 2, behind_pct: 50 },
        { label: 'Service Center', behind: 1, total: 3, behind_pct: 33.3 },
      ]);
      // Aamir Raza has 1 behind SC vs Nouman Mughal's 0 behind SCs -> sorted first
      expect(l1.list.items.map((i) => i.id)).toEqual(['Aamir Raza', 'Nouman Mughal']);

      // Scoped login auto-advances and omits breakup
      const scopedL2 = calculator.calculate({
        dataset: smeDataset,
        scope: UserRoleScope.fromRaw('RBH_SME', 'Nouman Mughal'),
      });
      expect(scopedL2.breakup).toBeUndefined();
      expect(scopedL2.list.id_key).toBe('manager_id');

      // Leaf sorts ytd ASC and ytd === 0 is Above Base (is_behind: false)
      const leaf = calculator.calculate({
        dataset: smeDataset,
        scope: UserRoleScope.geRetail(),
        rbhId: 'Nouman Mughal',
        managerId: 'H101',
      });
      expect(leaf.list.items.map((i) => i.id)).toEqual(['B038', 'B037']);
      expect(leaf.list.items[0]?.is_behind).toBe(false);

      expect(() =>
        calculator.calculate({
          dataset: smeDataset,
          scope: UserRoleScope.geRetail(),
          rbhId: 'Nouman Mughal',
          areaId: 'Some Area',
        }),
      ).toThrow(HierarchyChainMismatchException);
    });
  });
});
