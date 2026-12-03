import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../auth/decorators/public.decorator';
import { DATABASE_HEALTH_PORT, type DatabaseHealthPort } from './ports/database-health.port';

export interface LiveHealthResponse {
  readonly status: 'ok';
  readonly service: string;
  readonly uptime_seconds: number;
  readonly timestamp: string;
}

export interface ReadyHealthResponse {
  readonly status: 'ready';
  readonly checks: {
    readonly sqlite: {
      readonly status: 'up';
      readonly latency_ms: number;
      readonly journal_mode?: string;
      readonly migrations_applied?: number;
      readonly latest_ntb_date?: string | null;
      readonly latest_eop_date?: string | null;
    };
  };
  readonly timestamp: string;
}

@ApiTags('Health')
@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    @Inject(DATABASE_HEALTH_PORT)
    private readonly dbHealth: DatabaseHealthPort,
  ) {}

  @Get('live')
  @ApiOperation({ summary: 'Liveness probe' })
  @ApiOkResponse({ description: 'Process is alive and accepting HTTP traffic.' })
  live(): LiveHealthResponse {
    return {
      status: 'ok',
      service: 'hmb_360_api',
      uptime_seconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  @ApiOperation({ summary: 'Readiness probe (verifies SQLite SELECT 1 & migrations)' })
  @ApiOkResponse({ description: 'Database connectivity and schema readiness verified.' })
  @ApiServiceUnavailableResponse({ description: 'SQLite readiness probe failed.' })
  ready(): ReadyHealthResponse {
    const result = this.dbHealth.ping();
    if (!result.ok) {
      throw new ServiceUnavailableException('Database readiness check failed.');
    }

    return {
      status: 'ready',
      checks: {
        sqlite: {
          status: 'up',
          latency_ms: result.latencyMs,
          ...(result.journalMode !== undefined ? { journal_mode: result.journalMode } : {}),
          ...(result.migrationsApplied !== undefined
            ? { migrations_applied: result.migrationsApplied }
            : {}),
          ...(result.latestNtbDate !== undefined
            ? { latest_ntb_date: result.latestNtbDate }
            : {}),
          ...(result.latestEopDate !== undefined
            ? { latest_eop_date: result.latestEopDate }
            : {}),
        },
      },
      timestamp: new Date().toISOString(),
    };
  }
}
