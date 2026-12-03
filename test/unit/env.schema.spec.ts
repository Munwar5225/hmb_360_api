import { describe, expect, it } from 'vitest';
import { parseCorsOrigins, parseEnv } from '../../src/core/config/env.schema';

describe('env.schema', () => {
  it('applies documented defaults when environment is empty', () => {
    const config = parseEnv({});

    expect(config).toEqual({
      NODE_ENV: 'development',
      HOST: '0.0.0.0',
      PORT: 3000,
      API_PREFIX: 'api/v1',
      DB_PATH: './data/hmb360.sqlite',
      MOCK_ASSETS_DIR: '../hmb_360/assets/mock',
      DB_AUTO_BOOTSTRAP: false,
      AUTH_MODE: 'accept_any_token',
      ALLOW_DEV_ROLE_HEADERS: true,
      LOG_LEVEL: 'info',
      CORS_ORIGINS: '*',
      THROTTLE_TTL_MS: 60_000,
      THROTTLE_LIMIT: 120,
      BODY_LIMIT: '1mb',
      SWAGGER_ENABLED: true,
    });
  });

  it('normalizes leading and trailing slashes in API_PREFIX', () => {
    const config = parseEnv({ API_PREFIX: '/api/v1/' });
    expect(config.API_PREFIX).toBe('api/v1');
  });

  it('parses SWAGGER_ENABLED and DB_AUTO_BOOTSTRAP boolean strings accurately', () => {
    expect(parseEnv({ SWAGGER_ENABLED: 'false' }).SWAGGER_ENABLED).toBe(false);
    expect(parseEnv({ SWAGGER_ENABLED: '0' }).SWAGGER_ENABLED).toBe(false);
    expect(parseEnv({ SWAGGER_ENABLED: 'true' }).SWAGGER_ENABLED).toBe(true);
    expect(parseEnv({ SWAGGER_ENABLED: '1' }).SWAGGER_ENABLED).toBe(true);
    expect(parseEnv({ DB_AUTO_BOOTSTRAP: 'false' }).DB_AUTO_BOOTSTRAP).toBe(false);
    expect(parseEnv({ DB_AUTO_BOOTSTRAP: '1' }).DB_AUTO_BOOTSTRAP).toBe(true);
    expect(parseEnv({ ALLOW_DEV_ROLE_HEADERS: 'false' }).ALLOW_DEV_ROLE_HEADERS).toBe(false);
    expect(parseEnv({ ALLOW_DEV_ROLE_HEADERS: '1' }).ALLOW_DEV_ROLE_HEADERS).toBe(true);
  });

  it('parses wildcard and comma-separated CORS_ORIGINS', () => {
    expect(parseCorsOrigins('*')).toBe(true);
    expect(parseCorsOrigins('http://localhost:3000, https://hmb360.local ')).toEqual([
      'http://localhost:3000',
      'https://hmb360.local',
    ]);
  });

  it('fails fast with clear diagnostics on invalid values', () => {
    expect(() => parseEnv({ PORT: '70000' })).toThrow(/PORT/);
    expect(() => parseEnv({ AUTH_MODE: 'invalid_mode' })).toThrow(/AUTH_MODE/);
    expect(() => parseEnv({ API_PREFIX: '///' })).toThrow(/API_PREFIX/);
    expect(() => parseEnv({ SWAGGER_ENABLED: 'maybe' })).toThrow(/SWAGGER_ENABLED/);
  });
});
