import { Inject, Injectable } from '@nestjs/common';
import { type EnvConfig, parseCorsOrigins } from './env.schema';

export const APP_ENV_CONFIG = Symbol('APP_ENV_CONFIG');

@Injectable()
export class AppConfigService {
  constructor(@Inject(APP_ENV_CONFIG) private readonly env: EnvConfig) {}

  get nodeEnv(): EnvConfig['NODE_ENV'] {
    return this.env.NODE_ENV;
  }

  get isDevelopment(): boolean {
    return this.env.NODE_ENV === 'development';
  }

  get isTest(): boolean {
    return this.env.NODE_ENV === 'test';
  }

  get isProduction(): boolean {
    return this.env.NODE_ENV === 'production';
  }

  get host(): string {
    return this.env.HOST;
  }

  get port(): number {
    return this.env.PORT;
  }

  get apiPrefix(): string {
    return this.env.API_PREFIX;
  }

  get dbPath(): string {
    return this.env.DB_PATH;
  }

  get mockAssetsDir(): string {
    return this.env.MOCK_ASSETS_DIR;
  }

  get dbAutoBootstrap(): boolean {
    return this.env.DB_AUTO_BOOTSTRAP;
  }

  get authMode(): EnvConfig['AUTH_MODE'] {
    return this.env.AUTH_MODE;
  }

  get allowDevRoleHeaders(): boolean {
    return this.env.ALLOW_DEV_ROLE_HEADERS;
  }

  get logLevel(): EnvConfig['LOG_LEVEL'] {
    return this.env.LOG_LEVEL;
  }

  get corsOrigins(): true | string[] {
    return parseCorsOrigins(this.env.CORS_ORIGINS);
  }

  get throttleTtlMs(): number {
    return this.env.THROTTLE_TTL_MS;
  }

  get throttleLimit(): number {
    return this.env.THROTTLE_LIMIT;
  }

  get bodyLimit(): string {
    return this.env.BODY_LIMIT;
  }

  get swaggerEnabled(): boolean {
    return this.env.SWAGGER_ENABLED;
  }
}
