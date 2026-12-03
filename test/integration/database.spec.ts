import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DatabaseClosedError,
  MigrationChecksumMismatchError,
  SeedSourceNotFoundError,
} from '../../src/core/database/database.errors';
import { MigrationRunner } from '../../src/core/database/migration.runner';
import { SeedRunner } from '../../src/core/database/seed.runner';
import { SqliteDatabaseService } from '../../src/core/database/sqlite-database.service';

const MIGRATIONS_PATH = resolve(process.cwd(), 'migrations');
const MOCK_ASSETS_PATH = resolve(process.cwd(), '../hmb_360/assets/mock');

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('SqliteDatabaseService (Integration)', () => {
  it('supports :memory:, bare named parameters, foreign keys, plain-object rows, and graceful close', () => {
    const db = new SqliteDatabaseService(':memory:');
    db.open();

    const fkRow = db.queryOne<{ foreign_keys: number }>('PRAGMA foreign_keys;');
    expect(fkRow?.foreign_keys).toBe(1);

    db.exec(`
      CREATE TABLE parents (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE children (
        id INTEGER PRIMARY KEY,
        parent_id INTEGER NOT NULL REFERENCES parents(id) ON DELETE CASCADE
      );
    `);

    const insertParent = db.run('INSERT INTO parents (id, name) VALUES (:id, :name);', {
      id: 1,
      name: 'Alpha',
    });
    expect(insertParent.changes).toBe(1);

    const row = db.queryOne<{ id: number; name: string }>(
      'SELECT id, name FROM parents WHERE id = :id;',
      { id: 1 },
    );
    expect(row).toEqual({ id: 1, name: 'Alpha' });
    expect(Object.getPrototypeOf(row)).toBe(Object.prototype);

    expect(() =>
      db.run('INSERT INTO children (id, parent_id) VALUES (:id, :parent_id);', {
        id: 10,
        parent_id: 999,
      }),
    ).toThrow(/FOREIGN KEY/i);

    const ping = db.ping();
    expect(ping.ok).toBe(true);
    expect(ping.tableCount).toBe(2);

    db.close();
    db.close();
    expect(() => db.queryOne('SELECT 1;')).toThrow(DatabaseClosedError);
  });

  it('enables WAL mode on file-backed databases and supports nested savepoint transactions', () => {
    const dir = createTempDir('hmb360-sqlite-');
    const filePath = join(dir, 'nested', 'test.sqlite');
    const db = new SqliteDatabaseService(filePath);

    try {
      db.open();
      const ping = db.ping();
      expect(ping.ok).toBe(true);
      expect(ping.journalMode?.toLowerCase()).toBe('wal');

      db.exec('CREATE TABLE ledger (id INTEGER PRIMARY KEY, note TEXT NOT NULL);');

      // Outer transaction succeeds even when inner savepoint rolls back
      db.withTransaction(() => {
        db.run('INSERT INTO ledger (id, note) VALUES (:id, :note);', { id: 1, note: 'outer-ok' });

        expect(() =>
          db.withTransaction(() => {
            db.run('INSERT INTO ledger (id, note) VALUES (:id, :note);', {
              id: 2,
              note: 'inner-rollback',
            });
            throw new Error('force inner rollback');
          }),
        ).toThrow('force inner rollback');
      });

      expect(db.queryAll('SELECT id, note FROM ledger ORDER BY id;')).toEqual([
        { id: 1, note: 'outer-ok' },
      ]);

      // Outer throw rolls back everything inside it
      expect(() =>
        db.withTransaction(() => {
          db.run('INSERT INTO ledger (id, note) VALUES (:id, :note);', {
            id: 3,
            note: 'outer-rollback',
          });
          throw new Error('force outer rollback');
        }),
      ).toThrow('force outer rollback');

      expect(db.queryAll('SELECT id, note FROM ledger ORDER BY id;')).toEqual([
        { id: 1, note: 'outer-ok' },
      ]);
    } finally {
      db.close();
    }
  });
});

describe('MigrationRunner (Integration)', () => {
  it('applies 001..003 idempotently and verifies schema_migrations + foreign keys', () => {
    const db = new SqliteDatabaseService(':memory:');
    try {
      const runner = new MigrationRunner(db, MIGRATIONS_PATH);

      const first = runner.runPending();
      expect(first.applied).toEqual(['001', '002', '003']);
      expect(first.skipped).toEqual([]);
      expect(first.currentVersion).toBe('003');

      const second = runner.runPending();
      expect(second.applied).toEqual([]);
      expect(second.skipped).toEqual(['001', '002', '003']);
      expect(second.currentVersion).toBe('003');

      const status = runner.getStatus();
      expect(status.appliedCount).toBe(3);
      expect(status.pendingCount).toBe(0);
      expect(db.checkForeignKeys()).toEqual([]);
      expect(db.checkIntegrity()).toBe('ok');

      const tables = db
        .queryAll<{ name: string }>(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;",
        )
        .map((r) => r.name);

      expect(tables).toEqual(
        expect.arrayContaining([
          'schema_migrations',
          'seed_metadata',
          'ntb_snapshots',
          'ntb_service_centers',
          'ntb_sc_role_metrics',
          'ntb_officers',
          'ntb_role_summaries',
          'eop_snapshots',
          'eop_branches',
          'eop_branch_balances',
          'eop_branch_portfolio_extras',
          'eop_child_metadata',
          'eop_child_movement_clusters',
          'eop_child_movement_branches',
          'eop_child_wow_branches',
          'eop_child_behind_base_managers',
          'eop_child_behind_base_sc',
          'eop_child_flows_branches',
          'eop_child_flows_branch_customers',
          'eop_child_flows_clients',
        ]),
      );
    } finally {
      db.close();
    }
  });

  it('throws MigrationChecksumMismatchError when an applied migration file is altered', () => {
    const migDir = createTempDir('hmb360-mig-');
    const migFile = join(migDir, '001_sample_table.sql');
    writeFileSync(migFile, 'CREATE TABLE sample_items (id INTEGER PRIMARY KEY);\n', 'utf8');

    const db = new SqliteDatabaseService(':memory:');
    try {
      const runner = new MigrationRunner(db, migDir);
      expect(runner.runPending().applied).toEqual(['001']);

      writeFileSync(
        migFile,
        'CREATE TABLE sample_items (id INTEGER PRIMARY KEY, label TEXT);\n',
        'utf8',
      );
      expect(() => runner.runPending()).toThrow(MigrationChecksumMismatchError);
    } finally {
      db.close();
    }
  });
});

describe('SeedRunner & Mathematical Reconciliation (Integration)', () => {
  it('seeds all NTB, EOP, and EOP Child tables idempotently and reconciles exact totals', () => {
    const db = new SqliteDatabaseService(':memory:');
    try {
      const migrations = new MigrationRunner(db, MIGRATIONS_PATH);
      migrations.runPending();

      const seeder = new SeedRunner(db, MOCK_ASSETS_PATH);

      const first = seeder.seedIfNeeded();
      expect(first.skipped).toBe(false);
      expect(first.rowCounts).toEqual({
        ntbSnapshots: 2,
        ntbServiceCenters: 88,
        ntbScRoleMetrics: 1056,
        ntbOfficers: 16,
        ntbRoleSummaries: 62,
        eopSnapshots: 3,
        eopBranches: 132,
        eopBranchBalances: 1584,
        eopBranchPortfolioExtras: 396,
        eopChildMetadata: 8,
        eopChildMovementClusters: 24,
        eopChildMovementBranches: 72,
        eopChildWowBranches: 72,
        eopChildBehindBaseManagers: 64,
        eopChildBehindBaseSc: 88,
        eopChildFlowsBranches: 276,
        eopChildFlowsBranchCustomers: 1372,
        eopChildFlowsClients: 300,
      });

      // Second call must skip cleanly (idempotent)
      const second = seeder.seedIfNeeded();
      expect(second.skipped).toBe(true);
      expect(second.sourceHash).toBe(first.sourceHash);
      expect(second.rowCounts).toEqual(first.rowCounts);

      // Forced re-seed produces identical counts with zero FK violations
      const forced = seeder.seed({ force: true });
      expect(forced.skipped).toBe(false);
      expect(forced.rowCounts).toEqual(first.rowCounts);
      expect(db.checkForeignKeys()).toEqual([]);

      // 1. NTB Reconciliation on 2026-10-13 against ntb_summary.json (Branch = Total - RO)
      const ntbLatest = db.queryOne<{
        day: number;
        mtd: number;
        ytd: number;
        fday: number;
        fmtd: number;
        fytd: number;
        tmtd: number;
        tytd: number;
        vmtd: number;
        vytd: number;
      }>(`
        SELECT
          SUM(CASE WHEN role_key = 'Total' THEN day  ELSE -day  END) AS day,
          SUM(CASE WHEN role_key = 'Total' THEN mtd  ELSE -mtd  END) AS mtd,
          SUM(CASE WHEN role_key = 'Total' THEN ytd  ELSE -ytd  END) AS ytd,
          SUM(CASE WHEN role_key = 'Total' THEN fday ELSE -fday END) AS fday,
          SUM(CASE WHEN role_key = 'Total' THEN fmtd ELSE -fmtd END) AS fmtd,
          SUM(CASE WHEN role_key = 'Total' THEN fytd ELSE -fytd END) AS fytd,
          SUM(CASE WHEN role_key = 'Total' THEN tmtd ELSE -tmtd END) AS tmtd,
          SUM(CASE WHEN role_key = 'Total' THEN tytd ELSE -tytd END) AS tytd,
          SUM(CASE WHEN role_key = 'Total' THEN vmtd ELSE -vmtd END) AS vmtd,
          SUM(CASE WHEN role_key = 'Total' THEN vytd ELSE -vytd END) AS vytd
        FROM ntb_sc_role_metrics
        WHERE as_of_date = '2026-10-13' AND role_key IN ('Total', 'RO');
      `);

      expect(ntbLatest).toEqual({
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
      });

      // 2. EOP Reconciliation on 2026-09-22 (ALL = RETAIL + SME matches eop_summary.json)
      const byAccount = db.queryAll<{
        account_type: string;
        cur: number;
        target: number;
        odc: number;
        mtd: number;
        ytd: number;
        variance: number;
      }>(`
        SELECT
          b.account_type,
          ROUND(SUM(b.cur), 2) AS cur,
          ROUND(SUM(b.target), 2) AS target,
          ROUND(SUM(b.odc), 2) AS odc,
          ROUND(SUM(b.mtd), 2) AS mtd,
          ROUND(SUM(b.ytd), 2) AS ytd,
          ROUND(SUM(b.variance), 2) AS variance
        FROM eop_branch_balances b
        JOIN eop_branches br ON br.branch_id = b.branch_id
        WHERE b.as_of_date = '2026-09-22'
          AND br.portfolio IN ('RETAIL', 'SME')
        GROUP BY b.account_type;
      `);

      const mapByAcct = new Map(byAccount.map((r) => [r.account_type, r]));
      expect(mapByAcct.get('CA')?.cur).toBeCloseTo(181663.68, 2);
      expect(mapByAcct.get('SA')?.cur).toBeCloseTo(98250.4, 2);
      expect(mapByAcct.get('HCS')?.cur).toBeCloseTo(42180.15, 2);
      expect(mapByAcct.get('TD')?.cur).toBeCloseTo(93225.99, 2);

      const totalEop = byAccount.reduce((acc, r) => acc + r.cur, 0);
      const totalTarget = byAccount.reduce((acc, r) => acc + r.target, 0);
      const totalYtd = byAccount.reduce((acc, r) => acc + r.ytd, 0);
      const casaEop = (mapByAcct.get('CA')?.cur ?? 0) + (mapByAcct.get('SA')?.cur ?? 0);

      expect(totalEop).toBeCloseTo(415320.22, 2);
      expect(totalTarget).toBeCloseTo(458754.75, 2);
      expect(totalYtd).toBeCloseTo(52594.58, 2);
      expect(casaEop).toBeCloseTo(279914.08, 2);

      // 3. Every single EOP balance row across all 3 snapshots obeys all 7 accounting identities
      const identityViolations = db.queryOne<{ cnt: number }>(`
        SELECT COUNT(*) AS cnt
        FROM eop_branch_balances
        WHERE ABS(odc - (cur - lwd)) > 0.02
           OR ABS(mtd - (cur - mstart)) > 0.02
           OR ABS(ytd - (cur - dec25)) > 0.02
           OR ABS(variance - (cur - target)) > 0.02
           OR ABS(mtd_avg - (ftm_oct - ftm_sep)) > 0.02
           OR ABS(ytd_avg - (ytd_oct - sp_dec)) > 0.02
           OR ABS(ytd_aug_avg - (ytd_oct - sp_aug)) > 0.02;
      `);
      expect(identityViolations?.cnt).toBe(0);

      // 4. Both RETAIL and SME have genuinely behind-base branches (ytd < 0)
      const behindCounts = db.queryAll<{ portfolio: string; behind_branches: number }>(`
        SELECT br.portfolio, COUNT(DISTINCT b.branch_id) AS behind_branches
        FROM eop_branch_balances b
        JOIN eop_branches br ON br.branch_id = b.branch_id
        WHERE b.as_of_date = '2026-09-22'
          AND b.account_type = 'CA'
          AND b.ytd < 0
        GROUP BY br.portfolio;
      `);
      const behindMap = new Map(behindCounts.map((r) => [r.portfolio, r.behind_branches]));
      expect(behindMap.get('RETAIL') ?? 0).toBeGreaterThan(0);
      expect(behindMap.get('SME') ?? 0).toBeGreaterThan(0);

      // 5. CA & SA portfolio extras tie 100% to CA & SA branch cur/ytd balances
      const extrasMismatch = db.queryOne<{ cnt: number }>(`
        SELECT COUNT(*) AS cnt
        FROM eop_branch_portfolio_extras ex
        JOIN eop_branch_balances ca
          ON ca.as_of_date = ex.as_of_date AND ca.branch_id = ex.branch_id AND ca.account_type = 'CA'
        JOIN eop_branch_balances sa
          ON sa.as_of_date = ex.as_of_date AND sa.branch_id = ex.branch_id AND sa.account_type = 'SA'
        WHERE ABS((ex.ca_etb + ex.ca_ntb) - ca.cur) > 0.02
           OR ABS((ex.sa_etb + ex.sa_ntb) - sa.cur) > 0.02;
      `);
      expect(extrasMismatch?.cnt).toBe(0);

      // 6. Historical EOP snapshot invariants (dec25/target fixed on Sep 15; Aug 31 cur == Sep 22 mstart)
      const anchorDrift = db.queryOne<{ cnt: number }>(`
        SELECT COUNT(*) AS cnt
        FROM eop_branch_balances b22
        JOIN eop_branch_balances b15
          ON b15.branch_id = b22.branch_id
         AND b15.account_type = b22.account_type
         AND b15.as_of_date = '2026-09-15'
        JOIN eop_branch_balances b31
          ON b31.branch_id = b22.branch_id
         AND b31.account_type = b22.account_type
         AND b31.as_of_date = '2026-08-31'
        WHERE b22.as_of_date = '2026-09-22'
          AND (
            ABS(b15.dec25 - b22.dec25) > 0.01
            OR ABS(b15.target - b22.target) > 0.01
            OR ABS(b31.cur - b22.mstart) > 0.01
          );
      `);
      expect(anchorDrift?.cnt).toBe(0);

      // 7. EOP Child metadata JSON parses cleanly for all 4 report types on latest snapshot
      const childMeta = db.queryAll<{ report_type: string; meta_json: string }>(
        "SELECT report_type, meta_json FROM eop_child_metadata WHERE as_of_date = '2026-09-22';",
      );
      expect(childMeta).toHaveLength(4);
      for (const row of childMeta) {
        expect(() => JSON.parse(row.meta_json)).not.toThrow();
      }
    } finally {
      db.close();
    }
  });

  it('throws SeedSourceNotFoundError when MOCK_ASSETS_DIR does not contain seed fixtures', () => {
    const emptyDir = createTempDir('hmb360-empty-mock-');
    const db = new SqliteDatabaseService(':memory:');
    try {
      new MigrationRunner(db, MIGRATIONS_PATH).runPending();
      const seeder = new SeedRunner(db, emptyDir);
      expect(() => seeder.seedIfNeeded()).toThrow(SeedSourceNotFoundError);
    } finally {
      db.close();
    }
  });
});
