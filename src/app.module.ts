import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './core/auth/auth.module';
import { AppConfigService } from './core/config/app-config.service';
import { CoreConfigModule } from './core/config/config.module';
import { DatabaseModule } from './core/database/database.module';
import { GlobalExceptionFilter } from './core/filters/global-exception.filter';
import { HealthModule } from './core/health/health.module';
import { CorrelationIdInterceptor } from './core/interceptors/correlation-id.interceptor';
import { CoreLoggerModule } from './core/logger/logger.module';
import { EopModule } from './modules/eop/eop.module';
import { EopChildModule } from './modules/eop-child/eop-child.module';
import { NtbModule } from './modules/ntb/ntb.module';

@Module({
  imports: [
    CoreConfigModule,
    CoreLoggerModule,
    DatabaseModule,
    ThrottlerModule.forRootAsync({
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        throttlers: [
          {
            ttl: config.throttleTtlMs,
            limit: config.throttleLimit,
          },
        ],
      }),
    }),
    HealthModule,
    AuthModule,
    NtbModule,
    EopModule,
    EopChildModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: CorrelationIdInterceptor,
    },
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
  ],
})
export class AppModule {}
