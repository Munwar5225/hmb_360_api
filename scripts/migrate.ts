import { join } from 'node:path';
import { loadEnv } from '../src/core/config/env.schema';
import { MigrationRunner } from '../src/core/database/migration.runner';
import { SqliteDatabaseService } from '../src/core/database/sqlite-database.service';

function main(): void {
  const args = new Set(process.argv.slice(2));
  const statusOnly = args.has('--status');

  const env = loadEnv();
  const db = new SqliteDatabaseService(env.DB_PATH);
  const runner = new MigrationRunner(db, join(process.cwd(), 'migrations'));

  try {
    db.open();

    if (statusOnly) {
      const status = runner.getStatus();
      console.log(
        JSON.stringify(
          {
            dbPath: db.filePath,
            appliedCount: status.appliedCount,
            pendingCount: status.pendingCount,
            currentVersion: status.currentVersion,
            applied: status.applied.map((m) => `${m.version}_${m.name}`),
          },
          null,
          2,
        ),
      );
      return;
    }

    const summary = runner.runPending();
    const integrity = db.checkIntegrity();

    console.log(`[db:migrate] Database: ${db.filePath}`);
    console.log(
      `[db:migrate] Applied: ${summary.applied.length > 0 ? summary.applied.join(', ') : 'none'}`,
    );
    console.log(
      `[db:migrate] Skipped: ${summary.skipped.length > 0 ? summary.skipped.join(', ') : 'none'}`,
    );
    console.log(`[db:migrate] Current version: ${summary.currentVersion ?? 'none'}`);
    console.log(`[db:migrate] Integrity check: ${integrity}`);

    if (integrity !== 'ok') {
      process.exitCode = 1;
    }
  } finally {
    db.close();
  }
}

main();
