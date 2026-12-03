import { rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadEnv } from '../src/core/config/env.schema';
import { MigrationRunner } from '../src/core/database/migration.runner';
import { SeedRunner } from '../src/core/database/seed.runner';
import { SqliteDatabaseService } from '../src/core/database/sqlite-database.service';

function removeDatabaseFiles(dbPath: string): void {
  if (dbPath === ':memory:') {
    return;
  }
  const absPath = resolve(dbPath);
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    rmSync(`${absPath}${suffix}`, { force: true });
  }
}

function main(): void {
  const args = new Set(process.argv.slice(2));
  const isReset = args.has('--reset');
  const isForce = args.has('--force') || isReset;

  const env = loadEnv();

  if (isReset) {
    removeDatabaseFiles(env.DB_PATH);
    console.log(`[db:reset] Removed existing SQLite files at ${resolve(env.DB_PATH)}`);
  }

  const db = new SqliteDatabaseService(env.DB_PATH);
  const migrations = new MigrationRunner(db, join(process.cwd(), 'migrations'));
  const seeder = new SeedRunner(db, env.MOCK_ASSETS_DIR);

  try {
    db.open();

    const migrationResult = migrations.runPending();
    const seedResult = seeder.seed({ force: isForce });
    const integrity = db.checkIntegrity();
    const fkViolations = db.checkForeignKeys();

    const tag = isReset ? 'db:reset' : 'db:seed';
    console.log(`[${tag}] Database: ${db.filePath}`);
    console.log(
      `[${tag}] Migrations: applied=${migrationResult.applied.length}, skipped=${migrationResult.skipped.length}, current=${migrationResult.currentVersion ?? 'none'}`,
    );
    console.log(
      `[${tag}] Seed: ${seedResult.skipped ? 'skipped (already up to date)' : `seeded in ${seedResult.durationMs}ms`} (hash=${seedResult.sourceHash.slice(0, 12)})`,
    );
    console.log(`[${tag}] Integrity: ${integrity}, FK violations: ${fkViolations.length}`);
    console.table(seedResult.rowCounts);

    if (integrity !== 'ok' || fkViolations.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    db.close();
  }
}

main();
