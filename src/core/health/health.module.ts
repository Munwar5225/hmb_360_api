import { Module } from '@nestjs/common';
import { SqliteHealthProbeAdapter } from './adapters/sqlite-health-probe.adapter';
import { HealthController } from './health.controller';
import { DATABASE_HEALTH_PORT } from './ports/database-health.port';

@Module({
  controllers: [HealthController],
  providers: [
    SqliteHealthProbeAdapter,
    {
      provide: DATABASE_HEALTH_PORT,
      useExisting: SqliteHealthProbeAdapter,
    },
  ],
  exports: [DATABASE_HEALTH_PORT],
})
export class HealthModule {}
