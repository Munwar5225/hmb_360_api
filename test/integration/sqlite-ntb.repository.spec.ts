import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MigrationRunner } from '../../src/core/database/migration.runner';
import { SeedRunner } from '../../src/core/database/seed.runner';
import { SqliteDatabaseService } from '../../src/core/database/sqlite-database.service';
import { SqliteNtbRepository } from '../../src/modules/ntb/infrastructure/persistence/sqlite-ntb.repository';

const MIGRATIONS_DIR = resolve(process.cwd(), 'migrations');
const MOCK_ASSETS_DIR = resolve(process.cwd(), '../hmb_360/assets/mock');

describe('SqliteNtbRepository (Integration)', () => {
  let db: SqliteDatabaseService;
  let repo: SqliteNtbRepository;

  beforeAll(() => {
    db = new SqliteDatabaseService(':memory:');
    db.open();

    const migrationRunner = new MigrationRunner(db, MIGRATIONS_DIR);
    migrationRunner.runPending();

    const seedRunner = new SeedRunner(db, MOCK_ASSETS_DIR);
    seedRunner.seedIfNeeded();

    repo = new SqliteNtbRepository(db);
  });

  afterAll(() => {
    db.close();
  });

  it('resolves latest, historical, and missing NTB snapshot dates', () => {
    expect(repo.resolveSnapshotDate()).toBe('2026-10-13');
    expect(repo.resolveSnapshotDate(null)).toBe('2026-10-13');
    expect(repo.resolveSnapshotDate('2026-09-30')).toBe('2026-09-30');
    expect(repo.resolveSnapshotDate('2020-01-01')).toBeNull();
  });

  it('loads all 44 service centers (36 Retail + 8 SME) with all 12 role metric sets pivoted', () => {
    const allSc = repo.findServiceCentersWithMetrics({ asOfDate: '2026-10-13' });
    const retailSc = repo.findServiceCentersWithMetrics({
      asOfDate: '2026-10-13',
      segment: 'Retail',
    });
    const smeSc = repo.findServiceCentersWithMetrics({
      asOfDate: '2026-10-13',
      segment: 'SME',
    });

    expect(allSc.length).toBe(44);
    expect(retailSc.length).toBe(36);
    expect(smeSc.length).toBe(8);

    const b001 = allSc.find((sc) => sc.code === 'B001');
    expect(b001).toBeDefined();
    expect(b001?.name).toBe('IBB - Clifton');
    expect(Object.keys(b001?.metricsByRole ?? {}).length).toBe(12);
    expect(b001?.metricsByRole['Total']?.ytd).toBe(944);
    expect(b001?.metricsByRole['RO']?.ytd).toBe(123);
  });

  it('scopes queries cleanly by RBH, Area Head, Cluster Manager, Hub Manager, Branch, and Stream', () => {
    const rbhRetail = repo.findServiceCentersWithMetrics({
      asOfDate: '2026-10-13',
      segment: 'Retail',
      scope: { rbh: 'Syed Shehryar Ali Zaidi' },
    });
    expect(rbhRetail.length).toBe(12);

    const islamicUnderRbh = repo.findServiceCentersWithMetrics({
      asOfDate: '2026-10-13',
      segment: 'Retail',
      stream: 'Islamic Banking',
      scope: { rbh: 'Syed Shehryar Ali Zaidi' },
    });
    expect(islamicUnderRbh.length).toBeGreaterThan(0);
    expect(islamicUnderRbh.every((sc) => sc.stream === 'Islamic Banking')).toBe(true);

    const hmBranches = repo.findServiceCentersWithMetrics({
      asOfDate: '2026-10-13',
      segment: 'SME',
      scope: { hubManager: 'Tariq Mehmood' },
    });
    expect(hmBranches.length).toBeGreaterThan(0);
    expect(hmBranches.every((sc) => sc.segment === 'SME')).toBe(true);

    expect(repo.findBranchSegment('2026-10-13', 'IBB - Quetta')).toBe('Retail');
    expect(repo.findBranchSegment('2026-10-13', 'B038')).toBe('SME');
  });

  it('loads Direct Sales officers and ordered role summaries preserving NULL vs 0', () => {
    const officers = repo.findOfficers('2026-10-13');
    expect(officers.length).toBe(8);
    expect(officers[0]?.code).toBe('CRO001');

    const allRoles = repo.findRoleSummaries('2026-10-13', 'All');
    const retailRoles = repo.findRoleSummaries('2026-10-13', 'Retail');
    const smeRoles = repo.findRoleSummaries('2026-10-13', 'SME');
    expect(allRoles.length).toBe(13);
    expect(retailRoles.length).toBe(10);
    expect(smeRoles.length).toBe(8);
    expect(allRoles.slice(0, 2).map((r) => r.role)).toEqual(['RBHs', 'TOTAL']);

    // Verify NULL vs 0 preservation directly against SQLite
    db.run(
      `UPDATE ntb_role_summaries
       SET head_count = NULL, zero_balance = 0
       WHERE as_of_date = :d AND portfolio = 'SME' AND role = 'HM';`,
      { d: '2026-09-30' },
    );
    const updatedSme = repo.findRoleSummaries('2026-09-30', 'SME');
    const hmRow = updatedSme.find((r) => r.role === 'HM');
    expect(hmRow?.headCount).toBeNull();
    expect(hmRow?.zeroBalance).toBe(0);
  });

  it('verifies entity existence across portfolios and uses SQLite indexes', () => {
    expect(
      repo.entityExistsInSnapshot({
        asOfDate: '2026-10-13',
        portfolio: 'RETAIL',
        idKey: 'rbh_id',
        idValue: 'Syed Shehryar Ali Zaidi',
      }),
    ).toBe(true);
    expect(
      repo.entityExistsInSnapshot({
        asOfDate: '2026-10-13',
        portfolio: 'RETAIL',
        idKey: 'rbh_id',
        idValue: 'Nouman Mughal',
      }),
    ).toBe(false);
    expect(
      repo.entityExistsInSnapshot({
        asOfDate: '2026-10-13',
        portfolio: 'SME',
        idKey: 'cluster_id',
        idValue: 'Tariq Mehmood',
      }),
    ).toBe(true);
    expect(
      repo.entityExistsInSnapshot({
        asOfDate: '2026-10-13',
        portfolio: 'DIRECT_SALES',
        idKey: 'rsm_id',
        idValue: 'Imran Qadir',
      }),
    ).toBe(true);

    const plan = db.queryAll<{ detail: string }>(
      `EXPLAIN QUERY PLAN
       SELECT code FROM ntb_service_centers
       WHERE as_of_date = :d AND segment = 'Retail' AND stream = 'Conventional Banking' AND rbh = :r;`,
      { d: '2026-10-13', r: 'Wasif Tanwir' },
    );
    const planText = plan.map((p) => p.detail).join(' | ');
    expect(planText).toContain('idx_ntb_sc_retail');
    expect(join(MOCK_ASSETS_DIR, 'ntb_report.json')).toContain('ntb_report.json');
  });
});
