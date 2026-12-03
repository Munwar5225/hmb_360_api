import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { APP_ENV_CONFIG } from '../../src/core/config/app-config.service';
import { parseEnv } from '../../src/core/config/env.schema';

const MOCK_DIR = resolve(process.cwd(), '../hmb_360/assets/mock');

const TEST_ENV = parseEnv({
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: '3000',
  API_PREFIX: 'api/v1',
  DB_PATH: ':memory:',
  MOCK_ASSETS_DIR: MOCK_DIR,
  DB_AUTO_BOOTSTRAP: 'true',
  AUTH_MODE: 'accept_any_token',
  LOG_LEVEL: 'silent',
  CORS_ORIGINS: '*',
  THROTTLE_TTL_MS: '60000',
  THROTTLE_LIMIT: '1000',
  BODY_LIMIT: '1mb',
  SWAGGER_ENABLED: 'true',
});

const AUTH_HEADERS = {
  Authorization: 'Bearer external-hmb-login-token-xyz',
  'x-csrf-token': 'flutter-csrf-token-ignored',
};

describe('Phase 4 NTB Bounded Context (E2E)', () => {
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

  describe('Auth & Envelope Guard', () => {
    it('returns 401 UNAUTHORIZED when Authorization header is missing or malformed', async () => {
      const missing = await request(app.getHttpServer())
        .get('/api/v1/ntb_report/summary')
        .expect(401);
      expect(missing.body).toMatchObject({
        status: 401,
        error: 'UNAUTHORIZED',
      });
      expect(typeof missing.body.correlation_id).toBe('string');

      await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set('Authorization', 'Bearer   ')
        .send({ measure: 'OPENED' })
        .expect(401);
    });
  });

  describe('GET /api/v1/ntb_report/summary', () => {
    it('matches assets/mock/ntb_summary.json 1:1 for GE ALL + BOTH', async () => {
      const golden = JSON.parse(readFileSync(resolve(MOCK_DIR, 'ntb_summary.json'), 'utf8'));

      const res = await request(app.getHttpServer())
        .get('/api/v1/ntb_report/summary?rbh_type=ALL&stream=BOTH')
        .set(AUTH_HEADERS)
        .expect(200);

      expect(res.body).toEqual(golden);
    });

    it('omits whole-book role fields when filtered by stream', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/ntb_report/summary?rbh_type=RETAIL&stream=ISLAMIC')
        .set(AUTH_HEADERS)
        .expect(200);

      expect(res.body.as_of_date).toBe('2026-10-13');
      expect(res.body.roles.length).toBe(10);
      for (const role of res.body.roles) {
        expect(role).not.toHaveProperty('head_count');
        expect(role).not.toHaveProperty('zero_balance');
        expect(role).not.toHaveProperty('prod_mtd');
        expect(role).not.toHaveProperty('prod_ytd');
        expect(Object.keys(role.metrics).length).toBe(10);
      }
    });

    it('returns Direct Sales summary with roles: [] and ignores stream', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/ntb_report/summary?rbh_type=DIRECT_SALES&stream=ISLAMIC')
        .set(AUTH_HEADERS)
        .expect(200);

      expect(res.body.roles).toEqual([]);
      expect(res.body.chart.title).toBe('Accounts opened — by RSM');
      expect(res.body.chart.groups.length).toBe(2);
      expect(res.body.metrics.ytd).toBeGreaterThan(0);
    });

    it('supports historical as_of_date and rejects invalid/missing dates', async () => {
      const hist = await request(app.getHttpServer())
        .get('/api/v1/ntb_report/summary?rbh_type=ALL&as_of_date=2026-09-30')
        .set(AUTH_HEADERS)
        .expect(200);
      expect(hist.body.as_of_date).toBe('2026-09-30');

      await request(app.getHttpServer())
        .get('/api/v1/ntb_report/summary?as_of_date=not-a-date')
        .set(AUTH_HEADERS)
        .expect(400);

      await request(app.getHttpServer())
        .get('/api/v1/ntb_report/summary?as_of_date=2020-01-01')
        .set(AUTH_HEADERS)
        .expect(404);
    });
  });

  describe('POST /api/v1/ntb_report/filter', () => {
    it('returns 200 OK with exact numerical & structural parity to assets/mock/ntb_filter.json', async () => {
      const golden = JSON.parse(readFileSync(resolve(MOCK_DIR, 'ntb_filter.json'), 'utf8'));

      const res = await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set(AUTH_HEADERS)
        .send({
          measure: 'OPENED',
          rbh_type: 'RETAIL',
          stream: 'BOTH',
          role_key: 'Branch',
          as_of_date: '2026-10-13',
          rbh_id: 'Syed Shehryar Ali Zaidi',
          area_id: null,
          cluster_id: null,
          branch_id: null,
          rsm_id: null,
          ro_id: null,
        })
        .expect(200);

      // Zero legacy wrappers
      expect(res.body).not.toHaveProperty('main_card');
      expect(res.body.as_of_date).toBe(golden.as_of_date);
      expect(res.body.context).toEqual(golden.context);
      expect(res.body.metrics).toEqual(golden.metrics);
      expect(res.body.filters).toEqual(golden.filters);
      expect(res.body.chart).toEqual(golden.chart);
      expect(res.body.accordions).toEqual(golden.accordions);
      expect(res.body.list).toEqual(golden.list);

      // Lean 10-key roles with exact same count & role metrics as golden
      expect(res.body.roles.length).toBe(golden.roles.length);
      for (let i = 0; i < golden.roles.length; i += 1) {
        const actualRole = res.body.roles[i];
        const expectedRole = golden.roles[i];
        expect(actualRole.role).toBe(expectedRole.role);
        expect(actualRole).not.toHaveProperty('head_count');
        expect(actualRole.metrics).not.toHaveProperty('amtd');
        expect(actualRole.metrics.ytd).toBe(expectedRole.metrics.ytd);
        expect(actualRole.metrics.vytd).toBe(expectedRole.metrics.vytd);
      }
    });

    it('supports full Retail 4-level drill down to Service Center leaf with tip and 14-key metrics', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set(AUTH_HEADERS)
        .send({
          measure: 'OPENED',
          rbh_type: 'RETAIL',
          rbh_id: 'Syed Shehryar Ali Zaidi',
          area_id: 'Soorat Khan',
          cluster_id: 'Zeeshan Ali',
        })
        .expect(200);

      expect(res.body.list.id_key).toBe('branch_id');
      expect(res.body.list.items.length).toBeGreaterThan(0);
      const leaf = res.body.list.items[0];
      expect(leaf.has_children).toBe(false);
      expect(leaf).not.toHaveProperty('is_leaf');
      expect(leaf.tip).toContain('Area: Karachi Area 1');
      expect(leaf.tip).toContain('Area Head: Soorat Khan');
      expect(leaf.tip).toContain('Cluster Manager: Zeeshan Ali');
      expect(leaf.tip).toContain('RBH: Syed Shehryar Ali Zaidi');
      expect(leaf.metrics).toHaveProperty('opened_ach_pct');
      expect(leaf.metrics).toHaveProperty('amtd');
      expect(leaf.metrics).toHaveProperty('aytd');
    });

    it('supports SME 3-level drill (skipping Area Head) and ALL dynamic tail branching', async () => {
      const smeRes = await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set(AUTH_HEADERS)
        .send({
          measure: 'FUNDED',
          rbh_type: 'SME',
          rbh_id: 'Nouman Mughal',
        })
        .expect(200);

      expect(smeRes.body.context.measure).toBe('FUNDED');
      expect(smeRes.body.list.id_key).toBe('cluster_id');
      expect(smeRes.body.list.heading).toBe('ACCOUNTS FUNDED · BRANCH ROLES · BY HUB MANAGER');
      expect(smeRes.body.filters.map((f: { level: string }) => f.level)).toEqual([
        'RBH',
        'HUB_MANAGER',
      ]);

      const allToSme = await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set(AUTH_HEADERS)
        .send({
          measure: 'OPENED',
          rbh_type: 'ALL',
          rbh_id: 'Nouman Mughal',
        })
        .expect(200);

      expect(allToSme.body.list.id_key).toBe('cluster_id');
      expect(allToSme.body.list.heading).toContain('BY HUB MANAGER');
    });

    it('supports Direct Sales RSM -> RO drill with no roles and no tips', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set(AUTH_HEADERS)
        .send({
          measure: 'OPENED',
          rbh_type: 'DIRECT_SALES',
          rsm_id: 'Imran Qadir',
        })
        .expect(200);

      expect(res.body.context.is_direct_sales).toBe(true);
      expect(res.body.roles).toEqual([]);
      expect(res.body.list.id_key).toBe('ro_id');
      expect(res.body.list.items.every((i: { has_children: boolean }) => !i.has_children)).toBe(
        true,
      );
      expect(res.body.list.items.every((i: Record<string, unknown>) => !('tip' in i))).toBe(true);
      expect(res.body.accordions[0].rows[0].subtitle).toContain('South Region');
      expect(res.body.accordions[0].rows[0]).not.toHaveProperty('tip');
    });

    it('switches role_key without changing hierarchy depth', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set(AUTH_HEADERS)
        .send({
          measure: 'OPENED',
          rbh_type: 'RETAIL',
          role_key: 'AH',
          rbh_id: 'Syed Shehryar Ali Zaidi',
        })
        .expect(200);

      expect(res.body.context.role_label).toBe('Area Head');
      expect(res.body.list.id_key).toBe('area_id');
      expect(res.body.list.heading).toBe('ACCOUNTS OPENED · AREA HEAD · BY AREA HEAD');
      expect(res.body.metrics.ytd).toBe(1345);
    });

    it('enforces scoped role isolation across RBH_RETAIL, RBH_SME, AREA_HEAD, CM, HM, and BRANCH', async () => {
      // RBH_RETAIL: starts at Area Head, rejects SME portfolio (403) and another RBH (403)
      const rbhSummary = await request(app.getHttpServer())
        .get('/api/v1/ntb_report/summary')
        .set({ ...AUTH_HEADERS, 'x-dev-role': 'RBH_RETAIL', 'x-dev-person': 'Wasif Tanwir' })
        .expect(200);
      expect(rbhSummary.body.chart.title).toBe('Accounts opened — by Area Head');
      expect(rbhSummary.body.roles[0]).not.toHaveProperty('head_count');

      await request(app.getHttpServer())
        .get('/api/v1/ntb_report/summary?rbh_type=SME')
        .set({ ...AUTH_HEADERS, 'x-dev-role': 'RBH_RETAIL', 'x-dev-person': 'Wasif Tanwir' })
        .expect(403);

      await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set({ ...AUTH_HEADERS, 'x-dev-role': 'RBH_RETAIL', 'x-dev-person': 'Wasif Tanwir' })
        .send({ measure: 'OPENED', rbh_id: 'Syed Shehryar Ali Zaidi' })
        .expect(403);

      // AREA_HEAD: starts at Cluster Manager
      const ahDrill = await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set({ ...AUTH_HEADERS, 'x-dev-role': 'AREA_HEAD', 'x-dev-person': 'Soorat Khan' })
        .send({ measure: 'OPENED' })
        .expect(200);
      expect(ahDrill.body.list.id_key).toBe('cluster_id');
      expect(ahDrill.body.context.unit_count).toBe(6);

      // HUB_MANAGER: SME Service Centers only
      const hmDrill = await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set({ ...AUTH_HEADERS, 'x-dev-role': 'HUB_MANAGER', 'x-dev-person': 'Tariq Mehmood' })
        .send({ measure: 'OPENED' })
        .expect(200);
      expect(hmDrill.body.list.id_key).toBe('branch_id');
      expect(hmDrill.body.list.items.every((i: { has_children: boolean }) => !i.has_children)).toBe(
        true,
      );

      // BRANCH: single own Service Center leaf, forbids other branches
      const branchDrill = await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set({ ...AUTH_HEADERS, 'x-dev-role': 'BRANCH', 'x-dev-person': 'IBB - Quetta' })
        .send({ measure: 'OPENED' })
        .expect(200);
      expect(branchDrill.body.context.unit_count).toBe(1);
      expect(branchDrill.body.list.items[0].name).toBe('IBB - Quetta');
      expect(branchDrill.body.list.items[0].has_children).toBe(false);

      await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set({ ...AUTH_HEADERS, 'x-dev-role': 'BRANCH', 'x-dev-person': 'IBB - Quetta' })
        .send({ measure: 'OPENED', branch_id: 'IBB - Clifton' })
        .expect(403);
    });

    it('returns exact 400, 404, and 422 error envelopes for invalid payloads and broken chains', async () => {
      // 400: missing measure
      const badReq = await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set(AUTH_HEADERS)
        .send({ rbh_type: 'RETAIL' })
        .expect(400);
      expect(badReq.body).toMatchObject({ status: 400, error: 'BAD_REQUEST' });

      // 400: invalid role_key
      await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set(AUTH_HEADERS)
        .send({ measure: 'OPENED', role_key: 'INVALID_ROLE' })
        .expect(400);

      // 404: unknown RBH id
      const notFound = await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set(AUTH_HEADERS)
        .send({ measure: 'OPENED', rbh_type: 'RETAIL', rbh_id: 'Non Existent RBH' })
        .expect(404);
      expect(notFound.body).toMatchObject({ status: 404, error: 'NOT_FOUND' });

      // 422: area_id sent on SME
      const smeArea = await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set(AUTH_HEADERS)
        .send({ measure: 'OPENED', rbh_type: 'SME', area_id: 'Soorat Khan' })
        .expect(422);
      expect(smeArea.body).toMatchObject({ status: 422, error: 'UNPROCESSABLE_ENTITY' });

      // 422: area_id not under rbh_id
      await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set(AUTH_HEADERS)
        .send({
          measure: 'OPENED',
          rbh_type: 'RETAIL',
          rbh_id: 'Syed Shehryar Ali Zaidi',
          area_id: 'Adnan Tariq',
        })
        .expect(422);

      // 422: SME RBH + Retail Area Head on ALL
      await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set(AUTH_HEADERS)
        .send({
          measure: 'OPENED',
          rbh_type: 'ALL',
          rbh_id: 'Nouman Mughal',
          area_id: 'Soorat Khan',
        })
        .expect(422);

      // 422: rsm_id sent on RETAIL
      await request(app.getHttpServer())
        .post('/api/v1/ntb_report/filter')
        .set(AUTH_HEADERS)
        .send({ measure: 'OPENED', rbh_type: 'RETAIL', rsm_id: 'Imran Qadir' })
        .expect(422);
    });
  });
});
