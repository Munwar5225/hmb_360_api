import 'reflect-metadata';
import { resolve } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { APP_ENV_CONFIG } from '../../src/core/config/app-config.service';
import { parseEnv } from '../../src/core/config/env.schema';
import { CORRELATION_ID_HEADER } from '../../src/core/logger/correlation-id.utils';
import { EOP_COLUMN_PLAN } from '../../src/shared/domain/hierarchy-policy';

const MOCK_DIR = resolve(process.cwd(), '../hmb_360/assets/mock');

const BASE_TEST_ENV = {
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: '3000',
  API_PREFIX: 'api/v1',
  DB_PATH: ':memory:',
  MOCK_ASSETS_DIR: MOCK_DIR,
  DB_AUTO_BOOTSTRAP: 'true',
  AUTH_MODE: 'accept_any_token',
  ALLOW_DEV_ROLE_HEADERS: 'true',
  LOG_LEVEL: 'silent',
  CORS_ORIGINS: '*',
  THROTTLE_TTL_MS: '60000',
  THROTTLE_LIMIT: '1000',
  BODY_LIMIT: '1mb',
  SWAGGER_ENABLED: 'true',
};

const FLUTTER_AUTH_HEADERS = {
  Authorization: 'Bearer ext-remote-login-server-opaque-token-2026',
  'x-csrf-token': Buffer.from(
    'ext-remote-login-server-opaque-token-20262026-12-03T10:00:00Z',
  ).toString('base64'),
};

const EXPECTED_API_ROUTES: ReadonlyArray<{ method: 'get' | 'post'; path: string }> = [
  { method: 'get', path: '/api/v1/ntb_report/summary' },
  { method: 'post', path: '/api/v1/ntb_report/filter' },
  { method: 'get', path: '/api/v1/eop_report/summary' },
  { method: 'post', path: '/api/v1/eop_report/filter' },
  { method: 'post', path: '/api/v1/eop_report/child/movement' },
  { method: 'post', path: '/api/v1/eop_report/child/flows' },
  { method: 'post', path: '/api/v1/eop_report/child/week-on-week' },
  { method: 'post', path: '/api/v1/eop_report/child/behind-base' },
];

const NTB_14_METRIC_KEYS = [
  'day',
  'mtd',
  'ytd',
  'fday',
  'fmtd',
  'fytd',
  'tmtd',
  'tytd',
  'vmtd',
  'vytd',
  'amtd',
  'aytd',
  'mtd_ach_pct',
  'opened_ach_pct',
] as const;

const NTB_10_ROLE_METRIC_KEYS = [
  'day',
  'mtd',
  'ytd',
  'fday',
  'fmtd',
  'fytd',
  'tmtd',
  'tytd',
  'vmtd',
  'vytd',
] as const;

const EOP_REQUIRED_MAIN_CARD_KEYS = [
  'cur',
  'target',
  'odc',
  'mtd',
  'ytd',
  'variance',
  'spDec',
  'ftmOct',
  'ytdOct',
  'mtdAvg',
  'ytdAvg',
] as const;

function assertAllNumbersFinite(value: unknown, path = '$'): void {
  if (typeof value === 'number') {
    expect(Number.isFinite(value), `Non-finite number at ${path}: ${String(value)}`).toBe(true);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertAllNumbersFinite(item, `${path}[${idx}]`));
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      assertAllNumbersFinite(v, `${path}.${k}`);
    }
  }
}

async function createE2eApp(
  overrides: Partial<Record<keyof typeof BASE_TEST_ENV, string>> = {},
): Promise<NestExpressApplication> {
  const env = parseEnv({ ...BASE_TEST_ENV, ...overrides });
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(APP_ENV_CONFIG)
    .useValue(env)
    .compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
  });
  configureApp(app);
  await app.init();
  return app;
}

describe('Phase 8 — Cross-Cutting Contract Parity, Security & Edge Gates (E2E)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createE2eApp();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('OpenAPI 3.0 Exact 8-Endpoint Surface', () => {
    it('documents exactly the 8 reporting endpoints under /api/v1 plus /health/live and /health/ready', async () => {
      const res = await request(app.getHttpServer()).get('/api/docs/openapi.json').expect(200);
      const paths = res.body.paths as Record<string, Record<string, unknown>>;

      const apiV1Paths = Object.keys(paths)
        .filter((p) => p.startsWith('/api/v1/'))
        .sort();
      expect(apiV1Paths).toEqual(EXPECTED_API_ROUTES.map((r) => r.path).sort());

      for (const route of EXPECTED_API_ROUTES) {
        expect(paths[route.path]?.[route.method]).toBeDefined();
      }
      expect(paths['/health/live']?.get).toBeDefined();
      expect(paths['/health/ready']?.get).toBeDefined();
    });
  });

  describe('Strict HTTP 200 OK & Flutter Mapper JSON Parity Across All 8 Endpoints', () => {
    it('returns exact HTTP 200 (never 201) on all 6 POST endpoints with arbitrary external Bearer token + x-csrf-token', async () => {
      const postCalls: ReadonlyArray<{ path: string; body: Record<string, unknown> }> = [
        {
          path: '/api/v1/ntb_report/filter',
          body: { measure: 'OPENED', rbh_type: 'RETAIL', stream: 'BOTH', role_key: 'Branch' },
        },
        {
          path: '/api/v1/eop_report/filter',
          body: { accounts_type: 'CA', rbh_type: 'RETAIL', stream: 'BOTH' },
        },
        { path: '/api/v1/eop_report/child/movement', body: {} },
        { path: '/api/v1/eop_report/child/flows', body: { segment: 'RETAIL' } },
        { path: '/api/v1/eop_report/child/week-on-week', body: {} },
        { path: '/api/v1/eop_report/child/behind-base', body: { segment: 'RETAIL' } },
      ];

      for (const call of postCalls) {
        const res = await request(app.getHttpServer())
          .post(call.path)
          .set(FLUTTER_AUTH_HEADERS)
          .send(call.body);

        expect(res.status, `${call.path} must return 200 OK for Flutter ApiService`).toBe(200);
        expect(res.headers[CORRELATION_ID_HEADER]).toMatch(/^req-/);
        assertAllNumbersFinite(res.body, call.path);
      }
    });

    it('enforces optimized Flutter NtbSummaryMapper & NtbFilterMapper contracts (zero legacy keys, zero null metrics)', async () => {
      const summary = await request(app.getHttpServer())
        .get('/api/v1/ntb_report/summary?rbh_type=ALL&stream=BOTH')
        .set(FLUTTER_AUTH_HEADERS)
        .expect(200);

      expect(Object.keys(summary.body).sort()).toEqual(['as_of_date', 'chart', 'metrics', 'roles']);
      expect(summary.body).not.toHaveProperty('context');
      expect(summary.body).not.toHaveProperty('hero');
      expect(summary.body).not.toHaveProperty('cards');

      expect(Object.keys(summary.body.metrics).sort()).toEqual([...NTB_14_METRIC_KEYS].sort());
      expect(summary.body.chart.groups.length).toBeLessThanOrEqual(8);
      for (const g of summary.body.chart.groups) {
        expect(g.values).toHaveLength(3);
        expect(g).not.toHaveProperty('id');
      }
      for (const role of summary.body.roles) {
        expect(Object.keys(role.metrics).sort()).toEqual([...NTB_10_ROLE_METRIC_KEYS].sort());
        expect(role).not.toHaveProperty('is_total');
      }
      assertAllNumbersFinite(summary.body, 'ntb_summary');

      const filter = await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set(FLUTTER_AUTH_HEADERS)
        .send({ measure: 'FUNDED', rbh_type: 'RETAIL', stream: 'BOTH', role_key: 'Branch' })
        .expect(200);

      expect(filter.body).not.toHaveProperty('main_card');
      expect(Object.keys(filter.body.metrics).sort()).toEqual([...NTB_14_METRIC_KEYS].sort());
      for (const item of filter.body.list.items) {
        expect(item).not.toHaveProperty('is_leaf');
        expect(typeof item.has_children).toBe('boolean');
        expect(Object.keys(item.metrics).sort()).toEqual([...NTB_14_METRIC_KEYS].sort());
      }
      assertAllNumbersFinite(filter.body, 'ntb_filter');
    });

    it('enforces optimized Flutter EopSummaryMapper & EopFilterMapper contracts (20 canonical columns, 5 accordions, per_branch rules)', async () => {
      const summary = await request(app.getHttpServer())
        .get('/api/v1/eop_report/summary?rbh_type=ALL&stream=BOTH')
        .set(FLUTTER_AUTH_HEADERS)
        .expect(200);

      expect(summary.body.graph.charts.map((c: { id: string }) => c.id)).toEqual([
        'eop',
        'mtd_avg',
        'ytd_avg',
      ]);
      for (const chart of summary.body.graph.charts) {
        const totalSeries = chart.data.find((d: { name: string }) => d.name === 'Total Deposits');
        expect(totalSeries).toBeDefined();
        expect(totalSeries.values).toHaveLength(chart.labels.length);
        if (chart.id === 'eop') {
          expect(typeof totalSeries.target).toBe('number');
        } else {
          expect(totalSeries.target).toBeUndefined();
        }
      }
      assertAllNumbersFinite(summary.body, 'eop_summary');

      // Root RBH list: items must have per_branch and all 20 values keys
      const rootFilter = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set(FLUTTER_AUTH_HEADERS)
        .send({ accounts_type: 'CA', rbh_type: 'RETAIL', stream: 'BOTH' })
        .expect(200);

      expect(Object.keys(rootFilter.body.column_labels)).toEqual([...EOP_COLUMN_PLAN.sheetKeys]);
      for (const key of EOP_REQUIRED_MAIN_CARD_KEYS) {
        expect(typeof rootFilter.body.main_card.values[key]).toBe('number');
      }
      expect(rootFilter.body.accordions.map((a: { id: string }) => a.id)).toEqual([
        'top_branches',
        'behind_base',
        'ntb',
        'ca_portfolio',
        'sa_portfolio',
      ]);
      expect(rootFilter.body.list.id_key).toBe('rbh_id');
      for (const item of rootFilter.body.list.items) {
        expect(Object.keys(item.values)).toEqual([...EOP_COLUMN_PLAN.sheetKeys]);
        expect(item.per_branch).toBeDefined();
      }
      assertAllNumbersFinite(rootFilter.body, 'eop_filter_root');

      // Drilled Area Head list: items omit per_branch
      const firstRbhId = rootFilter.body.list.items[0].id as string;
      const areaFilter = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set(FLUTTER_AUTH_HEADERS)
        .send({ accounts_type: 'CA', rbh_type: 'RETAIL', stream: 'BOTH', rbh_id: firstRbhId })
        .expect(200);

      expect(areaFilter.body.list.id_key).toBe('area_id');
      for (const item of areaFilter.body.list.items) {
        expect(item.per_branch).toBeUndefined();
      }
      assertAllNumbersFinite(areaFilter.body, 'eop_filter_area');
    });
  });

  describe('Edge Security, Payload Limits, Rate Limiting & Production Guardrails', () => {
    it('rejects malformed JSON bodies with 400 BAD_REQUEST uniform error envelope', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set({ ...FLUTTER_AUTH_HEADERS, 'Content-Type': 'application/json' })
        .send('{ invalid json')
        .expect(400);

      expect(res.body).toMatchObject({
        status: 400,
        error: 'BAD_REQUEST',
      });
      expect(typeof res.body.correlation_id).toBe('string');
      expect(typeof res.body.timestamp).toBe('string');
    });

    it('rejects oversized JSON payloads (> BODY_LIMIT) with 413 PAYLOAD_TOO_LARGE envelope', async () => {
      const smallBodyApp = await createE2eApp({ BODY_LIMIT: '1kb' });
      try {
        const oversized = { accounts_type: 'CA', padding: 'x'.repeat(2048) };
        const res = await request(smallBodyApp.getHttpServer())
          .post('/api/v1/eop_report/filter')
          .set(FLUTTER_AUTH_HEADERS)
          .send(oversized)
          .expect(413);

        expect(res.body).toMatchObject({
          status: 413,
          error: 'PAYLOAD_TOO_LARGE',
        });
        expect(typeof res.body.correlation_id).toBe('string');
      } finally {
        await smallBodyApp.close();
      }
    });

    it('enforces @nestjs/throttler rate limit with 429 TOO_MANY_REQUESTS envelope', async () => {
      const throttledApp = await createE2eApp({ THROTTLE_TTL_MS: '60000', THROTTLE_LIMIT: '2' });
      try {
        await request(throttledApp.getHttpServer())
          .get('/api/v1/ntb_report/summary')
          .set(FLUTTER_AUTH_HEADERS)
          .expect(200);
        await request(throttledApp.getHttpServer())
          .get('/api/v1/ntb_report/summary')
          .set(FLUTTER_AUTH_HEADERS)
          .expect(200);

        const limited = await request(throttledApp.getHttpServer())
          .get('/api/v1/ntb_report/summary')
          .set(FLUTTER_AUTH_HEADERS)
          .expect(429);

        expect(limited.body).toMatchObject({
          status: 429,
          error: 'TOO_MANY_REQUESTS',
        });
        expect(typeof limited.body.correlation_id).toBe('string');
      } finally {
        await throttledApp.close();
      }
    });

    it('ignores x-dev-role override headers when ALLOW_DEV_ROLE_HEADERS=false', async () => {
      const lockedHeaderApp = await createE2eApp({ ALLOW_DEV_ROLE_HEADERS: 'false' });
      try {
        // Attempting to spoof BRANCH or RBH_SME must be ignored; caller stays default GE_RETAIL
        const res = await request(lockedHeaderApp.getHttpServer())
          .get('/api/v1/eop_report/summary?rbh_type=ALL')
          .set({
            ...FLUTTER_AUTH_HEADERS,
            'x-dev-role': 'RBH_SME',
            'x-dev-person': 'Nouman Mughal',
          })
          .expect(200);

        // Whole-book ALL returns all 4 child reports (RBH_SME would have returned 403 on rbh_type=ALL)
        expect(res.body.child_reports).toHaveLength(4);
      } finally {
        await lockedHeaderApp.close();
      }
    });
  });
});
