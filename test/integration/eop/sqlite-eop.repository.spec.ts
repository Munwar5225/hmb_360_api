import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MigrationRunner } from '../../../src/core/database/migration.runner';
import { SeedRunner } from '../../../src/core/database/seed.runner';
import { SqliteDatabaseService } from '../../../src/core/database/sqlite-database.service';
import { EopCalculatorDomainService } from '../../../src/modules/eop/domain/services/eop-calculator.domain-service';
import { SqliteEopRepository } from '../../../src/modules/eop/infrastructure/persistence/sqlite-eop.repository';
import { UserRoleScope } from '../../../src/shared/domain/role-scope.vo';

describe('SqliteEopRepository (:memory: SQLite integration)', () => {
  let db: SqliteDatabaseService;
  let repo: SqliteEopRepository;
  const calculator = new EopCalculatorDomainService();

  beforeAll(() => {
    db = new SqliteDatabaseService(':memory:');
    db.open();
    const migrationsDir = join(process.cwd(), 'migrations');
    const mockAssetsDir = join(process.cwd(), '..', 'hmb_360', 'assets', 'mock');
    new MigrationRunner(db, migrationsDir).runPending();
    new SeedRunner(db, mockAssetsDir).seed({ force: true });
    repo = new SqliteEopRepository(db);
  });

  afterAll(() => {
    db.close();
  });

  it('resolves latest snapshot, snaps weekend/holiday dates backward, and returns null before earliest snapshot', async () => {
    const latest = await repo.resolveSnapshot();
    expect(latest?.asOfDate).toBe('2026-09-22');
    expect(latest?.isLatest).toBe(true);
    expect(Object.keys(latest?.columnLabels ?? {})).toHaveLength(20);

    const exactSep15 = await repo.resolveSnapshot('2026-09-15');
    expect(exactSep15?.asOfDate).toBe('2026-09-15');
    expect(exactSep15?.columnLabels.cur).toBe('15-Sep-26');

    const snapped = await repo.resolveSnapshot('2026-09-19');
    expect(snapped?.asOfDate).toBe('2026-09-15');

    const tooEarly = await repo.resolveSnapshot('2020-01-01');
    expect(tooEarly).toBeNull();
  });

  it('aggregates ALL as Retail + SME (matching eop_summary.json) while excluding Diplomatic and Direct Sales', async () => {
    const allRaw = await repo.getSummaryAggregates({
      asOfDate: '2026-09-22',
      portfolio: 'ALL',
      stream: 'BOTH',
    });
    const retailRaw = await repo.getSummaryAggregates({
      asOfDate: '2026-09-22',
      portfolio: 'RETAIL',
      stream: 'BOTH',
    });
    const smeRaw = await repo.getSummaryAggregates({
      asOfDate: '2026-09-22',
      portfolio: 'SME',
      stream: 'BOTH',
    });
    const diploRaw = await repo.getSummaryAggregates({
      asOfDate: '2026-09-22',
      portfolio: 'DIPLOMATIC',
      stream: 'BOTH',
    });
    const dsRaw = await repo.getSummaryAggregates({
      asOfDate: '2026-09-22',
      portfolio: 'DIRECT_SALES',
      stream: 'BOTH',
    });

    expect(allRaw.branchCount).toBe(retailRaw.branchCount + smeRaw.branchCount);
    expect(retailRaw.branchCount).toBe(108);
    expect(smeRaw.branchCount).toBeGreaterThan(0);
    expect(diploRaw.branchCount).toBe(4);
    expect(dsRaw.branchCount).toBe(4);

    const allTotal = calculator.buildBalanceVector(
      calculator.sumBaseInputs([
        allRaw.books.CA,
        allRaw.books.SA,
        allRaw.books.HCS,
        allRaw.books.TD,
      ]),
    );
    expect(allTotal.cur).toBeCloseTo(415320.22, 1);
  });

  it('computes CASA and TOTAL dynamically via SQL without multiplying COUNT(DISTINCT branch_id)', async () => {
    const query = { asOfDate: '2026-09-22', portfolio: 'RETAIL' as const, stream: 'BOTH' as const };
    const [ca, sa, hcs, td, casa, total] = await Promise.all([
      repo.getNodeAggregate(query, 'CA'),
      repo.getNodeAggregate(query, 'SA'),
      repo.getNodeAggregate(query, 'HCS'),
      repo.getNodeAggregate(query, 'TD'),
      repo.getNodeAggregate(query, 'CASA'),
      repo.getNodeAggregate(query, 'TOTAL'),
    ]);

    expect(ca.branchCount).toBe(108);
    expect(casa.branchCount).toBe(108);
    expect(total.branchCount).toBe(108);

    expect(casa.balances.cur).toBeCloseTo(ca.balances.cur + sa.balances.cur, 2);
    expect(total.balances.cur).toBeCloseTo(
      ca.balances.cur + sa.balances.cur + hcs.balances.cur + td.balances.cur,
      2,
    );
  });

  it('preserves tree conservation: every parent node equals sum of its direct children across Retail and SME', async () => {
    const baseQuery = {
      asOfDate: '2026-09-22',
      portfolio: 'RETAIL' as const,
      stream: 'BOTH' as const,
    };
    const rootAgg = await repo.getNodeAggregate(baseQuery, 'TOTAL');
    const rbhs = await repo.getDirectChildren(baseQuery, 'TOTAL', 'RBH');

    expect(rbhs).toHaveLength(3);
    expect(rbhs.reduce((s, r) => s + r.branchCount, 0)).toBe(rootAgg.branchCount);
    expect(rbhs.reduce((s, r) => s + r.balances.cur, 0)).toBeCloseTo(rootAgg.balances.cur, 1);

    // Walk full Retail tree under RBH 343 -> Areas -> Clusters -> Service Centers
    const rbhQuery = { ...baseQuery, rbhId: '343' };
    const rbhAgg = await repo.getNodeAggregate(rbhQuery, 'CA');
    const areas = await repo.getDirectChildren(rbhQuery, 'CA', 'AREA_HEAD');
    expect(areas.reduce((s, a) => s + a.branchCount, 0)).toBe(rbhAgg.branchCount);
    expect(areas.reduce((s, a) => s + a.balances.cur, 0)).toBeCloseTo(rbhAgg.balances.cur, 1);

    for (const area of areas) {
      const areaQuery = { ...rbhQuery, areaId: area.id };
      const clusters = await repo.getDirectChildren(areaQuery, 'CA', 'CLUSTER_MANAGER');
      expect(clusters.reduce((s, c) => s + c.branchCount, 0)).toBe(area.branchCount);
      expect(clusters.reduce((s, c) => s + c.balances.cur, 0)).toBeCloseTo(area.balances.cur, 1);

      for (const cluster of clusters) {
        const clusterQuery = { ...areaQuery, clusterId: cluster.id };
        const branches = await repo.getDirectChildren(clusterQuery, 'CA', 'SERVICE_CENTER');
        expect(branches.reduce((s, b) => s + b.branchCount, 0)).toBe(cluster.branchCount);
        expect(branches.reduce((s, b) => s + b.balances.cur, 0)).toBeCloseTo(
          cluster.balances.cur,
          1,
        );
      }
    }

    // Walk full SME tree: Book -> RBH-SME -> Hub Manager -> Service Center
    const smeQuery = { asOfDate: '2026-09-22', portfolio: 'SME' as const, stream: 'BOTH' as const };
    const smeRoot = await repo.getNodeAggregate(smeQuery, 'CASA');
    const smeRbhs = await repo.getDirectChildren(smeQuery, 'CASA', 'RBH');
    expect(smeRbhs.length).toBeGreaterThanOrEqual(2);
    expect(smeRbhs.reduce((s, r) => s + r.branchCount, 0)).toBe(smeRoot.branchCount);
    expect(smeRbhs.reduce((s, r) => s + r.balances.cur, 0)).toBeCloseTo(smeRoot.balances.cur, 1);

    for (const rbh of smeRbhs) {
      const hubs = await repo.getDirectChildren(
        { ...smeQuery, rbhId: rbh.id },
        'CASA',
        'HUB_MANAGER',
      );
      expect(hubs.reduce((s, h) => s + h.branchCount, 0)).toBe(rbh.branchCount);
      expect(hubs.reduce((s, h) => s + h.balances.cur, 0)).toBeCloseTo(rbh.balances.cur, 1);
    }
  });

  it('splits Conventional + Islamic = Both and resolves role anchors by name or ID', async () => {
    const [both, conv, isl] = await Promise.all([
      repo.getNodeAggregate({ asOfDate: '2026-09-22', portfolio: 'RETAIL', stream: 'BOTH' }, 'CA'),
      repo.getNodeAggregate(
        { asOfDate: '2026-09-22', portfolio: 'RETAIL', stream: 'CONVENTIONAL' },
        'CA',
      ),
      repo.getNodeAggregate(
        { asOfDate: '2026-09-22', portfolio: 'RETAIL', stream: 'ISLAMIC' },
        'CA',
      ),
    ]);

    expect(conv.branchCount + isl.branchCount).toBe(both.branchCount);
    expect(conv.balances.cur + isl.balances.cur).toBeCloseTo(both.balances.cur, 1);

    const rbhAnchor = await repo.resolveRoleAnchor(
      UserRoleScope.fromRaw('RBH_RETAIL', 'Wasif Tanwir'),
    );
    expect(rbhAnchor.found).toBe(true);
    expect(rbhAnchor.rbhId).toBe('344');

    const hubAnchor = await repo.resolveRoleAnchor(
      UserRoleScope.fromRaw('HUB_MANAGER', 'Tariq Mehmood'),
    );
    expect(hubAnchor.found).toBe(true);
    expect(hubAnchor.portfolio).toBe('SME');
    expect(hubAnchor.clusterId).toBe('H101');
  });
});
