import type { SQLInputValue } from 'node:sqlite';

export type SqlParams = Record<string, SQLInputValue>;

export interface RunResult {
  readonly changes: number;
  readonly lastInsertRowid: number;
}

export interface DbPingDetails {
  readonly ok: boolean;
  readonly latencyMs: number;
  readonly journalMode?: string;
  readonly tableCount?: number;
  readonly error?: string;
}

export interface MigrationRecord {
  readonly version: string;
  readonly name: string;
  readonly checksum: string;
  readonly applied_at: string;
  readonly execution_ms: number;
}

export interface MigrationRunSummary {
  readonly applied: readonly string[];
  readonly skipped: readonly string[];
  readonly currentVersion: string | null;
}

export interface MigrationStatus {
  readonly appliedCount: number;
  readonly pendingCount: number;
  readonly currentVersion: string | null;
  readonly applied: readonly MigrationRecord[];
}

export interface SeedRowCounts {
  readonly ntbSnapshots: number;
  readonly ntbServiceCenters: number;
  readonly ntbScRoleMetrics: number;
  readonly ntbOfficers: number;
  readonly ntbRoleSummaries: number;
  readonly eopSnapshots: number;
  readonly eopBranches: number;
  readonly eopBranchBalances: number;
  readonly eopBranchPortfolioExtras: number;
  readonly eopChildMetadata: number;
  readonly eopChildMovementClusters: number;
  readonly eopChildMovementBranches: number;
  readonly eopChildWowBranches: number;
  readonly eopChildBehindBaseManagers: number;
  readonly eopChildBehindBaseSc: number;
  readonly eopChildFlowsBranches: number;
  readonly eopChildFlowsBranchCustomers: number;
  readonly eopChildFlowsClients: number;
}

export interface SeedRunSummary {
  readonly skipped: boolean;
  readonly sourceHash: string;
  readonly durationMs: number;
  readonly rowCounts: SeedRowCounts;
}
