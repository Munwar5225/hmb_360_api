import { Injectable } from '@nestjs/common';
import { MigrationRunner } from '../../database/migration.runner';
import { SqliteDatabaseService } from '../../database/sqlite-database.service';
import type { DatabaseHealthPort, DatabaseHealthResult } from '../ports/database-health.port';

@Injectable()
export class SqliteHealthProbeAdapter implements DatabaseHealthPort {
  constructor(
    private readonly db: SqliteDatabaseService,
    private readonly migrationRunner: MigrationRunner,
  ) {}

  ping(): DatabaseHealthResult {
    const ping = this.db.ping();
    if (!ping.ok) {
      return {
        ok: false,
        latencyMs: ping.latencyMs,
        error: ping.error ?? 'SQLite ping failed',
      };
    }

    try {
      const status = this.migrationRunner.getStatus();
      if (status.pendingCount > 0) {
        return {
          ok: false,
          latencyMs: ping.latencyMs,
          journalMode: ping.journalMode,
          migrationsApplied: status.appliedCount,
          error: `${status.pendingCount} pending database migration(s)`,
        };
      }

      const ntbRow = this.db.queryOne<{ as_of_date?: string }>(
        'SELECT as_of_date FROM ntb_snapshots WHERE is_latest = 1 LIMIT 1;',
      );
      const eopRow = this.db.queryOne<{ as_of_date?: string }>(
        'SELECT as_of_date FROM eop_snapshots WHERE is_latest = 1 LIMIT 1;',
      );

      return {
        ok: true,
        latencyMs: ping.latencyMs,
        journalMode: ping.journalMode,
        migrationsApplied: status.appliedCount,
        latestNtbDate: ntbRow?.as_of_date ?? null,
        latestEopDate: eopRow?.as_of_date ?? null,
      };
    } catch (error: unknown) {
      return {
        ok: false,
        latencyMs: ping.latencyMs,
        error: error instanceof Error ? error.message : 'Database schema readiness check failed',
      };
    }
  }
}
