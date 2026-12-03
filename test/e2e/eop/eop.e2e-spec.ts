import 'reflect-metadata';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module';
import { configureApp } from '../../../src/app.setup';
import { APP_ENV_CONFIG } from '../../../src/core/config/app-config.service';
import { parseEnv } from '../../../src/core/config/env.schema';
import { EOP_COLUMN_PLAN } from '../../../src/shared/domain/hierarchy-policy';

const TEST_ENV = parseEnv({
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: '3000',
  API_PREFIX: 'api/v1',
  DB_PATH: ':memory:',
  DB_AUTO_BOOTSTRAP: 'true',
  MOCK_ASSETS_DIR: '../hmb_360/assets/mock',
  AUTH_MODE: 'accept_any_token',
  ALLOW_DEV_ROLE_HEADERS: 'true',
  LOG_LEVEL: 'silent',
  CORS_ORIGINS: '*',
  THROTTLE_TTL_MS: '60000',
  THROTTLE_LIMIT: '1000',
  BODY_LIMIT: '1mb',
  SWAGGER_ENABLED: 'true',
});

const AUTH_HEADERS = {
  Authorization: 'Bearer external-remote-login-token-xyz',
  'x-csrf-token': 'flutter-csrf-token-ignored',
};

describe('Phase 5 — EOP Core Bounded Context (E2E)', () => {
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

  describe('Authentication & Swagger Registration', () => {
    it('returns 401 UNAUTHORIZED when Authorization header is missing on both EOP endpoints', async () => {
      const s = await request(app.getHttpServer()).get('/api/v1/eop_report/summary').expect(401);
      expect(s.body).toMatchObject({ status: 401, error: 'UNAUTHORIZED' });
      expect(typeof s.body.correlation_id).toBe('string');

      const f = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .send({ accounts_type: 'CA' })
        .expect(401);
      expect(f.body).toMatchObject({ status: 401, error: 'UNAUTHORIZED' });
    });

    it('exposes both EOP endpoints in OpenAPI 3.0 spec at /api/docs/openapi.json', async () => {
      const res = await request(app.getHttpServer()).get('/api/docs/openapi.json').expect(200);
      expect(res.body.paths['/api/v1/eop_report/summary']?.get).toBeDefined();
      expect(res.body.paths['/api/v1/eop_report/filter']?.post).toBeDefined();
    });
  });

  describe('GET /api/v1/eop_report/summary', () => {
    it('returns full server-calculated summary matching Flutter EopSummaryMapper contract', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/eop_report/summary')
        .set(AUTH_HEADERS)
        .expect(200);

      const body = res.body;
      expect(body.as_of_date).toBe('2026-09-22');
      expect(body.total_deposit.eop).toBeCloseTo(415320.22, 1);
      expect(body.total_deposit.target).toBeCloseTo(458754.75, 1);
      expect(body.total_deposit.achievement_pct).toBeCloseTo(90.53, 1);
      expect(body.total_deposit.per_branch.branch_count).toBeGreaterThan(108);
      expect(body.total_deposit.breakdown.map((b: { id: string }) => b.id)).toEqual([
        'ca',
        'sa',
        'hcs',
        'td',
      ]);
      const shareSum = body.total_deposit.breakdown.reduce(
        (acc: number, b: { share_pct: number }) => acc + b.share_pct,
        0,
      );
      expect(shareSum).toBeCloseTo(100, 0);

      // Zero legacy fields
      expect(body.dated_columns).toBeUndefined();
      expect(body.column_labels).toBeUndefined();
      expect(body.total_deposit.values).toBeUndefined();
      expect(body.total_deposit.stats).toBeUndefined();

      // 5 deposit books in design order
      expect(body.accounts.map((a: { id: string }) => a.id)).toEqual([
        'ca',
        'sa',
        'hcs',
        'td',
        'casa',
      ]);
      for (const acct of body.accounts) {
        expect(acct.values).toBeUndefined();
        expect(typeof acct.achievement_pct).toBe('number');
      }

      // 3-basis graph with Total Deposits first & exact colors
      expect(body.graph.tabs).toEqual([
        'Total CA',
        'Total SA',
        'Total HCS',
        'Total TD',
        'Total CASA',
      ]);
      expect(body.graph.charts.map((c: { id: string }) => c.id)).toEqual([
        'eop',
        'mtd_avg',
        'ytd_avg',
      ]);
      expect(body.graph.charts[0].data[0].name).toBe('Total Deposits');
      expect(body.graph.charts[0].data.map((s: { color: string }) => s.color)).toEqual([
        '#047857',
        '#059669',
        '#3867D6',
        '#C98A04',
        '#7C4DDB',
        '#0D9488',
      ]);
      expect(body.graph.charts[1].data[0].target).toBeUndefined();
      expect(body.graph.charts[2].data[0].target).toBeUndefined();

      // Child reports for ALL
      expect(body.child_reports.map((r: { id: string }) => r.id)).toEqual([
        'movement',
        'flows',
        'week_on_week',
        'behind_base',
      ]);
      expect(body.child_reports[3].description).toBe(
        'Behind Base Analysis · CM / HM & Service Center',
      );
    });

    it('supports all 5 portfolios, stream filtering, Direct Sales stream ignore, and historical as_of_date snapping', async () => {
      const sme = await request(app.getHttpServer())
        .get('/api/v1/eop_report/summary?rbh_type=SME&stream=BOTH')
        .set(AUTH_HEADERS)
        .expect(200);
      expect(sme.body.child_reports.map((r: { id: string }) => r.id)).toEqual([
        'flows',
        'behind_base',
      ]);
      expect(sme.body.child_reports[1].description).toBe(
        'Behind Base Analysis · HM & Service Center',
      );

      const diplo = await request(app.getHttpServer())
        .get('/api/v1/eop_report/summary?rbh_type=DIPLOMATIC')
        .set(AUTH_HEADERS)
        .expect(200);
      expect(diplo.body.child_reports).toEqual([]);
      expect(diplo.body.total_deposit.per_branch.branch_count).toBe(4);

      const dsBoth = await request(app.getHttpServer())
        .get('/api/v1/eop_report/summary?rbh_type=DIRECT_SALES')
        .set(AUTH_HEADERS)
        .expect(200);
      const dsIslamicIgnored = await request(app.getHttpServer())
        .get('/api/v1/eop_report/summary?rbh_type=DIRECT_SALES&stream=ISLAMIC')
        .set(AUTH_HEADERS)
        .expect(200);
      expect(dsBoth.body.child_reports).toEqual([]);
      expect(dsIslamicIgnored.body.total_deposit.eop).toBe(dsBoth.body.total_deposit.eop);

      const histSnap = await request(app.getHttpServer())
        .get('/api/v1/eop_report/summary?as_of_date=2026-09-19&rbh_type=RETAIL')
        .set(AUTH_HEADERS)
        .expect(200);
      expect(histSnap.body.as_of_date).toBe('2026-09-15');
      expect(histSnap.body.graph.charts[0].labels[5]).toBe('15-Sep-26');
    });

    it('rejects invalid query params with 400 and pre-history dates with 404', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/eop_report/summary?as_of_date=2026-02-30')
        .set(AUTH_HEADERS)
        .expect(400);

      await request(app.getHttpServer())
        .get('/api/v1/eop_report/summary?rbh_type=INVALID')
        .set(AUTH_HEADERS)
        .expect(400);

      await request(app.getHttpServer())
        .get('/api/v1/eop_report/summary?as_of_date=2020-01-01')
        .set(AUTH_HEADERS)
        .expect(404);
    });
  });

  describe('POST /api/v1/eop_report/filter', () => {
    it('drills all 5 Retail levels (Book -> RBH -> Area Head -> Cluster -> Branch) with exact Flutter contract', async () => {
      // Level 1: Book
      const l1 = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set(AUTH_HEADERS)
        .send({ accounts_type: 'CA', rbh_type: 'RETAIL', stream: 'BOTH' })
        .expect(200);

      expect(Object.keys(l1.body.column_labels)).toHaveLength(EOP_COLUMN_PLAN.sheetKeys.length);
      expect(Object.keys(l1.body.main_card.values)).toHaveLength(EOP_COLUMN_PLAN.sheetKeys.length);
      expect(l1.body.main_card.branch_count).toBe(108);
      expect(l1.body.list.id_key).toBe('rbh_id');
      expect(l1.body.list.items).toHaveLength(3);
      expect(l1.body.list.items[0].per_branch).toBeDefined();
      expect(l1.body.accordions).toHaveLength(5);
      expect(l1.body.columns).toBeUndefined();
      expect(l1.body.branch_lists).toBeUndefined();
      expect(l1.body.list.items[0].stats).toBeUndefined();
      expect(l1.body.list.items[0].details).toBeUndefined();

      // Level 2: RBH 343 -> lists Area Heads (no per_branch on items)
      const l2 = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set(AUTH_HEADERS)
        .send({ accounts_type: 'CA', rbh_type: 'RETAIL', rbh_id: '343' })
        .expect(200);
      expect(l2.body.list.id_key).toBe('area_id');
      expect(l2.body.list.items[0].per_branch).toBeUndefined();
      expect(l2.body.filters[0].selected_id).toBe('343');
      expect(l2.body.filters[1].options.length).toBeGreaterThan(0);

      // Level 3: Area Head 543225 -> lists Cluster Managers
      const l3 = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set(AUTH_HEADERS)
        .send({ accounts_type: 'CA', rbh_type: 'RETAIL', rbh_id: '343', area_id: '543225' })
        .expect(200);
      expect(l3.body.list.id_key).toBe('cluster_id');

      // Level 4: Cluster Manager 5432251 -> lists Service Centers (leaf, has_children=false, tip present)
      const l4 = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set(AUTH_HEADERS)
        .send({
          accounts_type: 'CA',
          rbh_type: 'RETAIL',
          rbh_id: '343',
          area_id: '543225',
          cluster_id: '5432251',
        })
        .expect(200);
      expect(l4.body.list.id_key).toBe('branch_id');
      expect(l4.body.list.items[0].has_children).toBe(false);
      expect(l4.body.list.items[0].tip).toContain('Area Head: Soorat Khan');

      // Level 5: Leaf Branch B001 -> empty list, all 5 accordions preserved, "The one branch"
      const l5 = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set(AUTH_HEADERS)
        .send({
          accounts_type: 'CA',
          rbh_type: 'RETAIL',
          rbh_id: '343',
          area_id: '543225',
          cluster_id: '5432251',
          branch_id: 'B001',
        })
        .expect(200);
      expect(l5.body.list.id_key).toBe('');
      expect(l5.body.list.items).toEqual([]);
      expect(l5.body.accordions).toHaveLength(5);
      expect(l5.body.accordions[0].title).toBe('The one branch');
    });

    it('supports all 6 accounts_type values, SME chain without AREA_HEAD, ALL branching, and Direct Sales without tips', async () => {
      for (const acct of ['TOTAL', 'CA', 'SA', 'HCS', 'TD', 'CASA']) {
        const res = await request(app.getHttpServer())
          .post('/api/v1/eop_report/filter')
          .set(AUTH_HEADERS)
          .send({ accounts_type: acct, rbh_type: 'ALL' })
          .expect(200);
        expect(res.body.main_card.values.cur).toBeGreaterThan(0);
      }

      // SME chain: RBH-SME -> Hub Manager -> Service Center (never AREA_HEAD)
      const smeRoot = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set(AUTH_HEADERS)
        .send({ accounts_type: 'CASA', rbh_type: 'SME' })
        .expect(200);
      expect(smeRoot.body.filters.map((f: { level: string }) => f.level)).toEqual([
        'RBH',
        'HUB_MANAGER',
        'SERVICE_CENTER',
      ]);

      const smeRbh = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set(AUTH_HEADERS)
        .send({ accounts_type: 'CASA', rbh_type: 'SME', rbh_id: 'SME_RBH_1' })
        .expect(200);
      expect(smeRbh.body.list.id_key).toBe('cluster_id');

      const smeHub = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set(AUTH_HEADERS)
        .send({ accounts_type: 'CASA', rbh_type: 'SME', rbh_id: 'SME_RBH_1', cluster_id: 'H101' })
        .expect(200);
      expect(smeHub.body.list.id_key).toBe('branch_id');
      expect(smeHub.body.list.items[0].tip).toContain('Hub Manager: Tariq Mehmood');
      expect(smeHub.body.list.items[0].tip).not.toContain('Area Head:');

      // ALL picking SME RBH switches to SME chain
      const allToSme = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set(AUTH_HEADERS)
        .send({ accounts_type: 'TOTAL', rbh_type: 'ALL', rbh_id: 'SME_RBH_1' })
        .expect(200);
      expect(allToSme.body.list.id_key).toBe('cluster_id');

      // Direct Sales: branch_id leaf list, no tips
      const ds = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set(AUTH_HEADERS)
        .send({ accounts_type: 'TOTAL', rbh_type: 'DIRECT_SALES' })
        .expect(200);
      expect(ds.body.list.id_key).toBe('branch_id');
      expect(ds.body.list.items).toHaveLength(4);
      expect(ds.body.list.items[0].tip).toBeUndefined();
      expect(ds.body.filters[0]).toMatchObject({ level: 'SERVICE_CENTER', label: 'RSM' });
    });

    it('enforces locked-role scopes via x-dev-role and returns 403 / 404 / 422 error envelopes', async () => {
      // RBH_RETAIL (Wasif Tanwir -> 344) starts at Area Heads and can drill with rbh_id=null
      const rbhHome = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set({ ...AUTH_HEADERS, 'x-dev-role': 'RBH_RETAIL', 'x-dev-person': 'Wasif Tanwir' })
        .send({ accounts_type: 'CA' })
        .expect(200);
      expect(rbhHome.body.list.id_key).toBe('area_id');
      expect(rbhHome.body.filters.map((f: { level: string }) => f.level)).toEqual([
        'AREA_HEAD',
        'CLUSTER_MANAGER',
        'SERVICE_CENTER',
      ]);

      const rbhAreaDrill = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set({ ...AUTH_HEADERS, 'x-dev-role': 'RBH_RETAIL', 'x-dev-person': 'Wasif Tanwir' })
        .send({ accounts_type: 'CA', rbh_id: null, area_id: '543228' })
        .expect(200);
      expect(rbhAreaDrill.body.list.id_key).toBe('cluster_id');

      // Cross-scope RBH request -> 403 FORBIDDEN
      const forbidden = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set({ ...AUTH_HEADERS, 'x-dev-role': 'RBH_RETAIL', 'x-dev-person': 'Wasif Tanwir' })
        .send({ accounts_type: 'CA', area_id: '543225' })
        .expect(403);
      expect(forbidden.body).toMatchObject({ status: 403, error: 'FORBIDDEN' });

      // HUB_MANAGER (Tariq Mehmood -> H101) sees own SME Service Centers only
      const hm = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set({ ...AUTH_HEADERS, 'x-dev-role': 'HUB_MANAGER', 'x-dev-person': 'Tariq Mehmood' })
        .send({ accounts_type: 'CA' })
        .expect(200);
      expect(hm.body.list.id_key).toBe('branch_id');
      expect(hm.body.filters.map((f: { level: string }) => f.level)).toEqual(['SERVICE_CENTER']);

      // BRANCH (B001) starts at own leaf branch
      const branch = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set({ ...AUTH_HEADERS, 'x-dev-role': 'BRANCH', 'x-dev-person': 'B001' })
        .send({ accounts_type: 'TOTAL' })
        .expect(200);
      expect(branch.body.filters).toEqual([]);
      expect(branch.body.list.items).toEqual([]);
      expect(branch.body.main_card.branch_count).toBe(1);

      // Unknown ID -> 404 NOT_FOUND
      const notFound = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set(AUTH_HEADERS)
        .send({ accounts_type: 'CA', rbh_type: 'RETAIL', rbh_id: 'NO_SUCH_RBH' })
        .expect(404);
      expect(notFound.body).toMatchObject({ status: 404, error: 'NOT_FOUND' });

      // Invalid hierarchy chain -> 422 UNPROCESSABLE_ENTITY
      const mismatch = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set(AUTH_HEADERS)
        .send({ accounts_type: 'CA', rbh_type: 'RETAIL', rbh_id: '343', area_id: '543228' })
        .expect(422);
      expect(mismatch.body).toMatchObject({ status: 422, error: 'UNPROCESSABLE_ENTITY' });

      const smeArea = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set(AUTH_HEADERS)
        .send({ accounts_type: 'CA', rbh_type: 'SME', area_id: '543225' })
        .expect(422);
      expect(smeArea.body).toMatchObject({ status: 422, error: 'UNPROCESSABLE_ENTITY' });

      // Invalid accounts_type -> 400 BAD_REQUEST
      const badReq = await request(app.getHttpServer())
        .post('/api/v1/eop_report/filter')
        .set(AUTH_HEADERS)
        .send({ accounts_type: 'INVALID_BOOK' })
        .expect(400);
      expect(badReq.body).toMatchObject({ status: 400, error: 'BAD_REQUEST' });
    });
  });
});
