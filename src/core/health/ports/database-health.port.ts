export const DATABASE_HEALTH_PORT = Symbol('DATABASE_HEALTH_PORT');

export interface DatabaseHealthResult {
  readonly ok: boolean;
  readonly latencyMs: number;
  readonly journalMode?: string;
  readonly migrationsApplied?: number;
  readonly latestNtbDate?: string | null;
  readonly latestEopDate?: string | null;
  readonly error?: string;
}

export interface DatabaseHealthPort {
  ping(): DatabaseHealthResult;
}
