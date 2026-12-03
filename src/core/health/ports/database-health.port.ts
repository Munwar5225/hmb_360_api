export const DATABASE_HEALTH_PORT = Symbol('DATABASE_HEALTH_PORT');

export interface DatabaseHealthResult {
  readonly ok: boolean;
  readonly latencyMs: number;
  readonly error?: string;
}

export interface DatabaseHealthPort {
  ping(): DatabaseHealthResult;
}
