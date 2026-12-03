import { Global, Logger, Module, type OnModuleInit } from '@nestjs/common';
import { join } from 'node:path';
import { AppConfigService } from '../config/app-config.service';
import { MIGRATIONS_DIR, MigrationRunner } from './migration.runner';
import { MOCK_ASSETS_DIR, SeedRunner } from './seed.runner';
import { SQLITE_DB_PATH, SqliteDatabaseService } from './sqlite-database.service';

@Global()
@Module({
  providers: [
    {
      provide: SQLITE_DB_PATH,
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => config.dbPath,
    },
    {
      provide: MIGRATIONS_DIR,
      useFactory: () => join(process.cwd(), 'migrations'),
    },
    {
      provide: MOCK_ASSETS_DIR,
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => config.mockAssetsDir,
    },
    SqliteDatabaseService,
    MigrationRunner,
    SeedRunner,
  ],
  exports: [SqliteDatabaseService, MigrationRunner, SeedRunner],
})
export class DatabaseModule implements OnModuleInit {
  private readonly logger = new Logger(DatabaseModule.name);

  constructor(
    private readonly config: AppConfigService,
    private readonly db: SqliteDatabaseService,
    private readonly migrationRunner: MigrationRunner,
    private readonly seedRunner: SeedRunner,
  ) {}

  onModuleInit(): void {
    this.db.open();

    if (!this.config.dbAutoBootstrap) {
      this.logger.log('DB_AUTO_BOOTSTRAP=false — skipping startup migration and seed');
      return;
    }

    const migrationResult = this.migrationRunner.runPending();
    if (migrationResult.applied.length > 0) {
      this.logger.log(
        `Applied ${migrationResult.applied.length} pending migration(s): ${migrationResult.applied.join(', ')}`,
      );
    }

    this.seedRunner.seedIfNeeded();
  }
}
