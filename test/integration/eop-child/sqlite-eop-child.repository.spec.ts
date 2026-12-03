import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MigrationRunner } from '../../../src/core/database/migration.runner';
import { SeedRunner } from '../../../src/core/database/seed.runner';
import { SqliteDatabaseService } from '../../../src/core/database/sqlite-database.service';
import { SqliteEopChildRepository } from '../../../src/modules/eop-child/infrastructure/persistence/sqlite-eop-child.repository';
import { UserRoleScope } from '../../../src/shared/domain/role-scope.vo';

describe('SqliteEopChildRepository (:memory: SQLite integration)', () => {
  let db: SqliteDatabaseService;
  let repo: SqliteEopChildRepository;

  beforeAll(() => {
    db = new SqliteDatabaseService(':memory:');
    db.open();
    const migrationsDir = join(process.cwd(), 'migrations');
    const mockAssetsDir = join(process.cwd(), '..', 'hmb_360', 'assets', 'mock');
    new MigrationRunner(db, migrationsDir).runPending();
    new SeedRunner(db, mockAssetsDir).seed({ force: true });
    repo = new SqliteEopChildRepository(db);
  });

  afterAll(() => {
    db.close();
  });

  it('resolves latest, exact, backward-snapped, and out-of-range snapshots for all 4 report types', async () => {
    for (const reportType of ['movement', 'flows', 'week_on_week', 'behind_base'] as const) {
      const latest = await repo.resolveSnapshot(reportType);
      expect(latest?.asOfDate).toBe('2026-09-22');
      expect(latest?.isLatest).toBe(true);

      const exact = await repo.resolveSnapshot(reportType, '2026-09-15');
      expect(exact?.asOfDate).toBe('2026-09-15');
      expect(exact?.isLatest).toBe(false);

      const snapped = await repo.resolveSnapshot(reportType, '2026-09-19');
      expect(snapped?.asOfDate).toBe('2026-09-15');

      const missing = await repo.resolveSnapshot(reportType, '2020-01-01');
      expect(missing).toBeNull();
    }
  });

  it('loads Movement, Week on Week, and Behind Base datasets with exact counts and sort order', async () => {
    const mvSnap = await repo.resolveSnapshot('movement');
    const mv = await repo.getMovementDataset(mvSnap!);
    expect(mv.clusters).toHaveLength(12);
    expect(mv.branches).toHaveLength(36);
    expect(mv.clusters[0]?.clusterKey).toBe('B001');

    const wowSnap = await repo.resolveSnapshot('week_on_week');
    const wow = await repo.getWowDataset(wowSnap!);
    expect(wow.branches).toHaveLength(36);
    expect(wow.branches[0]?.clusterCompositeKey).toBe('Soorat Khan|Zeeshan Ali|IBB - Clifton');

    const bbSnap = await repo.resolveSnapshot('behind_base');
    const bbRetail = await repo.getBehindBaseDataset(bbSnap!, 'RETAIL');
    expect(bbRetail.managers).toHaveLength(12);
    expect(bbRetail.managersSelf).toHaveLength(12);
    expect(bbRetail.serviceCenters).toHaveLength(36);

    const bbSme = await repo.getBehindBaseDataset(bbSnap!, 'SME');
    expect(bbSme.managers).toHaveLength(4);
    expect(bbSme.managersSelf).toHaveLength(4);
    expect(bbSme.serviceCenters).toHaveLength(8);
  });

  it('pushes down Flows catalog scoping, Level 1 YTD rank-1 summaries, and batched Level 2 customers', async () => {
    const flSnap = await repo.resolveSnapshot('flows');
    const geRetail = await repo.getFlowsHeadCatalog(flSnap!, 'RETAIL', UserRoleScope.geRetail());
    expect(geRetail.allHeads).toEqual([
      'Syed Shehryar Ali Zaidi',
      'Wasif Tanwir',
      'Sahir Afif Khan',
    ]);
    expect(geRetail.scopedHeads).toEqual(geRetail.allHeads);

    const ahCatalog = await repo.getFlowsHeadCatalog(
      flSnap!,
      'RETAIL',
      UserRoleScope.fromRaw('AREA_HEAD', 'Soorat Khan'),
    );
    expect(ahCatalog.scopedHeads).toEqual(['Syed Shehryar Ali Zaidi']);

    const hmCatalog = await repo.getFlowsHeadCatalog(
      flSnap!,
      'SME',
      UserRoleScope.fromRaw('HUB_MANAGER', 'Tariq Mehmood'),
    );
    expect(hmCatalog.scopedHeads).toEqual(['Nouman Mughal']);

    const l1 = await repo.getFlowsLevel1Summaries(
      flSnap!.asOfDate,
      'RETAIL',
      geRetail.scopedHeads,
    );
    expect(l1).toEqual([
      { head: 'Syed Shehryar Ali Zaidi', topIn: 453.77, topOut: -447.81 },
      { head: 'Wasif Tanwir', topIn: 437.49, topOut: -164.56 },
      { head: 'Sahir Afif Khan', topIn: 383.07, topOut: -450.91 },
    ]);

    const sheet = await repo.getFlowsHeadPeriodSheet(
      flSnap!.asOfDate,
      'RETAIL',
      'Syed Shehryar Ali Zaidi',
      'YTD',
    );
    expect(sheet.branchInflow).toHaveLength(5);
    expect(sheet.clientInflow).toHaveLength(5);
    expect(sheet.branchOutflow).toHaveLength(5);
    expect(sheet.clientOutflow).toHaveLength(5);
    expect(sheet.branchInflow[0]?.customers.length).toBeGreaterThan(0);
  });
});
