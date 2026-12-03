import 'reflect-metadata';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { APP_ENV_CONFIG } from '../../src/core/config/app-config.service';
import { parseEnv } from '../../src/core/config/env.schema';
import {
  DATABASE_HEALTH_PORT,
  type DatabaseHealthPort,
} from '../../src/core/health/ports/database-health.port';
import { CORRELATION_ID_HEADER } from '../../src/core/logger/correlation-id.utils';

const TEST_ENV = parseEnv({
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: '3000',
  API_PREFIX: 'api/v1',
  DB_PATH: ':memory:',
  AUTH_MODE: 'accept_any_token',
  LOG_LEVEL: 'silent',
  CORS_ORIGINS: '*',
  THROTTLE_TTL_MS: '60000',
  THROTTLE_LIMIT: '120',
  BODY_LIMIT: '1mb',
  SWAGGER_ENABLED: 'true',
});

describe('Phase 1 Foundation (E2E)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(APP_ENV_CONFIG)
      .useValue(TEST_ENV)
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health/live returns 200 OK with security headers and x-request-id', async () => {
    const res = await request(app.getHttpServer()).get('/health/live').expect(200);

    expect(res.headers[CORRELATION_ID_HEADER]).toMatch(/^req-[0-9a-f-]{36}$/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.body).toMatchObject({
      status: 'ok',
      service: 'hmb_360_api',
    });
    expect(typeof res.body.uptime_seconds).toBe('number');
    expect(typeof res.body.timestamp).toBe('string');
  });

  it('GET /health/ready executes SQLite SELECT 1 and returns 200 OK', async () => {
    const res = await request(app.getHttpServer()).get('/health/ready').expect(200);

    expect(res.body).toMatchObject({
      status: 'ready',
      checks: {
        sqlite: {
          status: 'up',
        },
      },
    });
    expect(typeof res.body.checks.sqlite.latency_ms).toBe('number');
  });

  it('echoes valid inbound x-request-id in response headers and error envelopes', async () => {
    const traceId = 'flutter-trace-2026';

    const okRes = await request(app.getHttpServer())
      .get('/health/live')
      .set(CORRELATION_ID_HEADER, traceId)
      .expect(200);
    expect(okRes.headers[CORRELATION_ID_HEADER]).toBe(traceId);

    const errRes = await request(app.getHttpServer())
      .get('/api/v1/does-not-exist')
      .set(CORRELATION_ID_HEADER, traceId)
      .expect(404);

    expect(errRes.headers[CORRELATION_ID_HEADER]).toBe(traceId);
    expect(errRes.body).toMatchObject({
      status: 404,
      error: 'NOT_FOUND',
      correlation_id: traceId,
    });
    expect(typeof errRes.body.message).toBe('string');
    expect(typeof errRes.body.timestamp).toBe('string');
  });

  it('allows Flutter Authorization and x-csrf-token headers in CORS preflight', async () => {
    const res = await request(app.getHttpServer())
      .options('/health/live')
      .set('Origin', 'http://localhost:4200')
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'authorization,x-csrf-token')
      .expect(204);

    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:4200');
    expect(String(res.headers['access-control-allow-headers']).toLowerCase()).toContain(
      'x-csrf-token',
    );
    expect(String(res.headers['access-control-expose-headers']).toLowerCase()).toContain(
      CORRELATION_ID_HEADER,
    );
  });

  it('serves Swagger UI at /api/docs and OpenAPI 3.0 spec at /api/docs/openapi.json', async () => {
    const uiRes = await request(app.getHttpServer()).get('/api/docs/').expect(200);
    expect(uiRes.text).toContain('HMB 360 Reports API Docs');

    const jsonRes = await request(app.getHttpServer()).get('/api/docs/openapi.json').expect(200);
    expect(jsonRes.body.openapi).toMatch(/^3\./);
    expect(jsonRes.body.info.title).toBe('HMB 360 Reports API');
    expect(jsonRes.body.paths['/health/live']).toBeDefined();
    expect(jsonRes.body.paths['/health/ready']).toBeDefined();
  });

  it('GET /health/ready returns 503 SERVICE_UNAVAILABLE envelope when SQLite probe fails', async () => {
    const failingProbe: DatabaseHealthPort = {
      ping: () => ({ ok: false, latencyMs: 1, error: 'Disk I/O error' }),
    };

    const failingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(APP_ENV_CONFIG)
      .useValue(TEST_ENV)
      .overrideProvider(DATABASE_HEALTH_PORT)
      .useValue(failingProbe)
      .compile();

    const failingApp = failingModule.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(failingApp);
    await failingApp.init();

    try {
      const res = await request(failingApp.getHttpServer()).get('/health/ready').expect(503);

      expect(res.body).toMatchObject({
        status: 503,
        error: 'SERVICE_UNAVAILABLE',
        message: 'Database readiness check failed.',
      });
      expect(res.body.correlation_id).toMatch(/^req-/);
    } finally {
      await failingApp.close();
    }
  });
});
