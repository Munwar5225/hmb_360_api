import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { resolve } from 'node:path';
import type { SeedRowCounts, SeedRunSummary } from './database.types';
import { EopChildSeeder } from './seeders/eop-child.seeder';
import { EopSeeder } from './seeders/eop.seeder';
import { NtbSeeder } from './seeders/ntb.seeder';
import { computeSeedSourceHash } from './seeders/seed-math.utils';
import { SqliteDatabaseService } from './sqlite-database.service';

export const MOCK_ASSETS_DIR = Symbol('MOCK_ASSETS_DIR');

const SEED_SCHEMA_VERSION = '2026-12-03-v1';
const SEED_LEDGER_KEY = 'all';

interface SeedMetadataRow {
  readonly seed_key: string;
  readonly source_hash: string;
  readonly row_counts: string;
  readonly seeded_at: string;
}

@Injectable()
export class SeedRunner {
  private readonly logger = new Logger(SeedRunner.name);
  private readonly mockAssetsDir: string;
  private readonly ntbSeeder = new NtbSeeder();
  private readonly eopSeeder = new EopSeeder();
  private readonly eopChildSeeder = new EopChildSeeder();

  constructor(
    private readonly db: SqliteDatabaseService,
    @Optional() @Inject(MOCK_ASSETS_DIR) mockAssetsDir?: string,
  ) {
    this.mockAssetsDir = resolve(mockAssetsDir ?? '../hmb_360/assets/mock');
  }

  seedIfNeeded(): SeedRunSummary {
    return this.seed({ force: false });
  }

  seed(options?: { readonly force?: boolean }): SeedRunSummary {
    const force = options?.force ?? false;
    const startedAt = performance.now();

    const allSourceFiles = Array.from(
      new Set([
        ...NtbSeeder.sourceFiles(this.mockAssetsDir),
        ...EopSeeder.sourceFiles(this.mockAssetsDir),
        ...EopChildSeeder.sourceFiles(this.mockAssetsDir),
      ]),
    );
    const sourceHash = computeSeedSourceHash(SEED_SCHEMA_VERSION, allSourceFiles);

    if (!force) {
      const existing = this.db.queryOne<SeedMetadataRow>(
        'SELECT seed_key, source_hash, row_counts, seeded_at FROM seed_metadata WHERE seed_key = :seed_key;',
        { seed_key: SEED_LEDGER_KEY },
      );

      if (existing && existing.source_hash === sourceHash && this.hasPopulatedSnapshots()) {
        const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
        this.logger.log(
          `Database seed already up to date (hash=${sourceHash.slice(0, 12)}) — skipping`,
        );
        return {
          skipped: true,
          sourceHash,
          durationMs,
          rowCounts: JSON.parse(existing.row_counts) as SeedRowCounts,
        };
      }
    }

    const rowCounts = this.db.withTransaction<SeedRowCounts>(() => {
      this.clearDomainTables();

      const ntbCounts = this.ntbSeeder.seed(this.db, this.mockAssetsDir);
      const eopCounts = this.eopSeeder.seed(this.db, this.mockAssetsDir);
      const childCounts = this.eopChildSeeder.seed(this.db, this.mockAssetsDir);

      const combined: SeedRowCounts = {
        ...ntbCounts,
        ...eopCounts,
        ...childCounts,
      };

      const fkViolations = this.db.checkForeignKeys();
      if (fkViolations.length > 0) {
        throw new Error(
          `Foreign key integrity check failed after seeding (${fkViolations.length} violations).`,
        );
      }

      this.db.run(
        `INSERT INTO seed_metadata (seed_key, source_hash, row_counts, seeded_at)
         VALUES (:seed_key, :source_hash, :row_counts, :seeded_at)
         ON CONFLICT(seed_key) DO UPDATE SET
           source_hash = excluded.source_hash,
           row_counts = excluded.row_counts,
           seeded_at = excluded.seeded_at;`,
        {
          seed_key: SEED_LEDGER_KEY,
          source_hash: sourceHash,
          row_counts: JSON.stringify(combined),
          seeded_at: new Date().toISOString(),
        },
      );

      return combined;
    });

    const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
    this.logger.log(
      `Seeded SQLite database in ${durationMs}ms (NTB SCs=${rowCounts.ntbServiceCenters}, EOP balances=${rowCounts.eopBranchBalances}, Child flows=${rowCounts.eopChildFlowsBranches})`,
    );

    return {
      skipped: false,
      sourceHash,
      durationMs,
      rowCounts,
    };
  }

  private hasPopulatedSnapshots(): boolean {
    const ntb = this.db.queryOne<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM ntb_snapshots WHERE is_latest = 1;',
    );
    const eop = this.db.queryOne<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM eop_snapshots WHERE is_latest = 1;',
    );
    const child = this.db.queryOne<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM eop_child_metadata WHERE is_latest = 1;',
    );
    return (ntb?.cnt ?? 0) > 0 && (eop?.cnt ?? 0) > 0 && (child?.cnt ?? 0) >= 4;
  }

  private clearDomainTables(): void {
    const tablesInDeleteOrder = [
      'eop_child_flows_branch_customers',
      'eop_child_flows_branches',
      'eop_child_flows_clients',
      'eop_child_behind_base_sc',
      'eop_child_behind_base_managers',
      'eop_child_wow_branches',
      'eop_child_movement_branches',
      'eop_child_movement_clusters',
      'eop_child_metadata',
      'eop_branch_portfolio_extras',
      'eop_branch_balances',
      'eop_branches',
      'eop_snapshots',
      'ntb_sc_role_metrics',
      'ntb_service_centers',
      'ntb_officers',
      'ntb_role_summaries',
      'ntb_snapshots',
      'seed_metadata',
    ];

    for (const table of tablesInDeleteOrder) {
      this.db.exec(`DELETE FROM ${table};`);
    }
  }
}
