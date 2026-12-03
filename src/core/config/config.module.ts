import { Global, Module } from '@nestjs/common';
import { APP_ENV_CONFIG, AppConfigService } from './app-config.service';
import { loadEnv } from './env.schema';

@Global()
@Module({
  providers: [
    {
      provide: APP_ENV_CONFIG,
      useFactory: () => loadEnv(),
    },
    AppConfigService,
  ],
  exports: [APP_ENV_CONFIG, AppConfigService],
})
export class CoreConfigModule {}
