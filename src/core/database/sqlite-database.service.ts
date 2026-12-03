import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { DatabaseClosedError } from './database.errors';
import type { DbPingDetails, RunResult, SqlParams } from './database.types';

export const SQLITE_DB_PATH = Symbol('SQLITE_DB_PATH');

@Injectable()
export class SqliteDatabaseService
  implements OnModuleInit, OnModuleDestroy, OnApplicationShutdown
{
  private readonly logger = new Logger(SqliteDatabaseService.name);
  private readonly isMemory: boolean;
  private readonly resolvedPath: string;
  private db: DatabaseSync | null = null;
  private closed = false;
  private txDepth = 0;

  constructor(@Inject(SQLITE_DB_PATH) dbPath: string) {
    this.isMemory = dbPath === ':memory:';
    this.resolvedPath = this.isMemory ? ':memory:' : resolve(dbPath);
  }

  get filePath(): string {
    return this.resolvedPath;
  }

  get isInMemory(): boolean {
    return this.isMemory;
  }

  get isOpen(): boolean {
    return this.db !== null && !this.closed;
  }

  onModuleInit(): void {
    this.open();
  }

  onModuleDestroy(): void {
    this.close();
  }

  onApplicationShutdown(signal?: string): void {
    if (this.isOpen) {
      this.logger.log(
        `Closing SQLite connection cleanly on shutdown${signal ? ` (${signal})` : ''}`,
      );
    }
    this.close();
  }

  open(): void {
    if (this.closed) {
      throw new DatabaseClosedError();
    }
    if (this.db !== null) {
      return;
    }

    if (!this.isMemory) {
      mkdirSync(dirname(this.resolvedPath), { recursive: true });
    }

    const connection = new DatabaseSync(this.resolvedPath, {
      enableForeignKeyConstraints: true,
      timeout: 5000,
      readBigInts: false,
      allowBareNamedParameters: true,
      defensive: true,
    });

    connection.exec('PRAGMA foreign_keys = ON;');
    connection.exec('PRAGMA busy_timeout = 5000;');
    connection.exec('PRAGMA temp_store = MEMORY;');

    if (!this.isMemory) {
      connection.exec('PRAGMA journal_mode = WAL;');
      connection.exec('PRAGMA synchronous = NORMAL;');
    }

    this.db = connection;
  }

  exec(sql: string): void {
    this.ensureOpen().exec(sql);
  }

  prepare(sql: string): StatementSync {
    return this.ensureOpen().prepare(sql);
  }

  run(sql: string, params?: SqlParams): RunResult {
    const stmt = this.ensureOpen().prepare(sql);
    const result = params ? stmt.run(params) : stmt.run();
    return {
      changes: Number(result.changes),
      lastInsertRowid: Number(result.lastInsertRowid),
    };
  }

  queryOne<T extends object>(sql: string, params?: SqlParams): T | undefined {
    const stmt = this.ensureOpen().prepare(sql);
    const row = params ? stmt.get(params) : stmt.get();
    if (row === undefined) {
      return undefined;
    }
    return Object.assign({}, row) as T;
  }

  queryAll<T extends object>(sql: string, params?: SqlParams): T[] {
    const stmt = this.ensureOpen().prepare(sql);
    const rows = params ? stmt.all(params) : stmt.all();
    return rows.map((row) => Object.assign({}, row) as T);
  }

  withTransaction<T>(fn: () => T): T {
    const conn = this.ensureOpen();
    const isOuter = this.txDepth === 0;
    const savepointName = `sp_${this.txDepth}`;

    if (isOuter) {
      conn.exec('BEGIN IMMEDIATE;');
    } else {
      conn.exec(`SAVEPOINT ${savepointName};`);
    }

    this.txDepth += 1;
    try {
      const outcome = fn();
      if (isOuter) {
        conn.exec('COMMIT;');
      } else {
        conn.exec(`RELEASE SAVEPOINT ${savepointName};`);
      }
      return outcome;
    } catch (error: unknown) {
      try {
        if (isOuter) {
          conn.exec('ROLLBACK;');
        } else {
          conn.exec(`ROLLBACK TO SAVEPOINT ${savepointName};`);
          conn.exec(`RELEASE SAVEPOINT ${savepointName};`);
        }
      } catch (rollbackError: unknown) {
        this.logger.error(
          `SQLite rollback failed: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`,
        );
      }
      throw error;
    } finally {
      this.txDepth -= 1;
    }
  }

  checkForeignKeys(): Array<Record<string, unknown>> {
    return this.queryAll<Record<string, unknown>>('PRAGMA foreign_key_check;');
  }

  checkIntegrity(): string {
    const row = this.queryOne<{ integrity_check?: string }>('PRAGMA integrity_check;');
    return row?.integrity_check ?? 'unknown';
  }

  ping(): DbPingDetails {
    const startedAt = performance.now();
    try {
      const okRow = this.queryOne<{ ok?: number }>('SELECT 1 AS ok;');
      const modeRow = this.queryOne<{ journal_mode?: string }>('PRAGMA journal_mode;');
      const countRow = this.queryOne<{ cnt?: number }>(
        "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%';",
      );
      const latencyMs = Math.max(0, Math.round((performance.now() - startedAt) * 100) / 100);

      if (okRow?.ok !== 1) {
        return {
          ok: false,
          latencyMs,
          error: 'Unexpected SQLite probe result',
        };
      }

      return {
        ok: true,
        latencyMs,
        journalMode: modeRow?.journal_mode ?? 'unknown',
        tableCount: countRow?.cnt ?? 0,
      };
    } catch (error: unknown) {
      const latencyMs = Math.max(0, Math.round((performance.now() - startedAt) * 100) / 100);
      return {
        ok: false,
        latencyMs,
        error: error instanceof Error ? error.message : 'Unknown SQLite readiness error',
      };
    }
  }

  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    const conn = this.db;
    this.db = null;

    if (conn === null) {
      return;
    }

    try {
      if (!this.isMemory) {
        conn.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      }
    } catch (error: unknown) {
      this.logger.warn(
        `WAL checkpoint skipped during shutdown: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      conn.close();
    }
  }

  private ensureOpen(): DatabaseSync {
    if (this.closed) {
      throw new DatabaseClosedError();
    }
    if (this.db === null) {
      this.open();
    }
    if (this.db === null) {
      throw new DatabaseClosedError('Unable to open SQLite database connection.');
    }
    return this.db;
  }
}
