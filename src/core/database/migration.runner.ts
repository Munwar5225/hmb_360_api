import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MigrationChecksumMismatchError, MigrationExecutionError } from './database.errors';
import type { MigrationRecord, MigrationRunSummary, MigrationStatus } from './database.types';
import { SqliteDatabaseService } from './sqlite-database.service';

export const MIGRATIONS_DIR = Symbol('MIGRATIONS_DIR');

const MIGRATION_FILE_PATTERN = /^(\d{3})_([a-z0-9_]+)\.sql$/;

interface DiscoveredMigration {
  readonly version: string;
  readonly name: string;
  readonly filePath: string;
  readonly sql: string;
  readonly checksum: string;
}

@Injectable()
export class MigrationRunner {
  private readonly logger = new Logger(MigrationRunner.name);
  private readonly migrationsDir: string;

  constructor(
    private readonly db: SqliteDatabaseService,
    @Optional() @Inject(MIGRATIONS_DIR) migrationsDir?: string,
  ) {
    this.migrationsDir = resolve(migrationsDir ?? join(process.cwd(), 'migrations'));
  }

  ensureLedgerTable(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version      TEXT PRIMARY KEY,
        name         TEXT NOT NULL,
        checksum     TEXT NOT NULL,
        applied_at   TEXT NOT NULL,
        execution_ms INTEGER NOT NULL
      );
    `);
  }

  runPending(): MigrationRunSummary {
    this.ensureLedgerTable();

    const discovered = this.discoverMigrations();
    const appliedMap = this.loadAppliedMap();

    const applied: string[] = [];
    const skipped: string[] = [];

    for (const migration of discovered) {
      const existing = appliedMap.get(migration.version);
      if (existing) {
        if (existing.checksum !== migration.checksum) {
          throw new MigrationChecksumMismatchError(
            migration.version,
            existing.checksum,
            migration.checksum,
          );
        }
        skipped.push(migration.version);
        continue;
      }

      const startedAt = performance.now();
      try {
        this.db.withTransaction(() => {
          this.db.exec(migration.sql);
          const executionMs = Math.max(0, Math.round(performance.now() - startedAt));
          this.db.run(
            `INSERT INTO schema_migrations (version, name, checksum, applied_at, execution_ms)
             VALUES (:version, :name, :checksum, :applied_at, :execution_ms);`,
            {
              version: migration.version,
              name: migration.name,
              checksum: migration.checksum,
              applied_at: new Date().toISOString(),
              execution_ms: executionMs,
            },
          );
        });
      } catch (error: unknown) {
        throw new MigrationExecutionError(
          migration.version,
          error instanceof Error ? error.message : String(error),
          error,
        );
      }

      applied.push(migration.version);
      this.logger.log(`Applied migration ${migration.version}_${migration.name}`);
    }

    const fkViolations = this.db.checkForeignKeys();
    if (fkViolations.length > 0) {
      throw new MigrationExecutionError(
        applied[applied.length - 1] ?? 'unknown',
        `Foreign key check failed with ${fkViolations.length} violation(s).`,
      );
    }

    const currentVersion =
      discovered.length > 0 ? (discovered[discovered.length - 1]?.version ?? null) : null;

    return {
      applied,
      skipped,
      currentVersion,
    };
  }

  getStatus(): MigrationStatus {
    this.ensureLedgerTable();
    const discovered = this.discoverMigrations();
    const appliedRows = this.db.queryAll<MigrationRecord>(
      'SELECT version, name, checksum, applied_at, execution_ms FROM schema_migrations ORDER BY version ASC;',
    );
    const appliedVersions = new Set(appliedRows.map((row) => row.version));
    const pendingCount = discovered.filter((m) => !appliedVersions.has(m.version)).length;
    const currentVersion =
      appliedRows.length > 0 ? (appliedRows[appliedRows.length - 1]?.version ?? null) : null;

    return {
      appliedCount: appliedRows.length,
      pendingCount,
      currentVersion,
      applied: appliedRows,
    };
  }

  private loadAppliedMap(): Map<string, MigrationRecord> {
    const rows = this.db.queryAll<MigrationRecord>(
      'SELECT version, name, checksum, applied_at, execution_ms FROM schema_migrations ORDER BY version ASC;',
    );
    return new Map(rows.map((row) => [row.version, row]));
  }

  private discoverMigrations(): DiscoveredMigration[] {
    if (!existsSync(this.migrationsDir)) {
      return [];
    }

    const entries = readdirSync(this.migrationsDir).sort((a, b) => a.localeCompare(b));
    const migrations: DiscoveredMigration[] = [];

    for (const filename of entries) {
      const match = MIGRATION_FILE_PATTERN.exec(filename);
      if (!match) {
        continue;
      }
      const version = match[1];
      const name = match[2];
      if (!version || !name) {
        continue;
      }

      const filePath = join(this.migrationsDir, filename);
      const rawSql = readFileSync(filePath, 'utf8');
      const normalizedSql = rawSql.replace(/\r\n/g, '\n');
      const checksum = createHash('sha256').update(normalizedSql, 'utf8').digest('hex');

      migrations.push({
        version,
        name,
        filePath,
        sql: normalizedSql,
        checksum,
      });
    }

    return migrations;
  }
}
