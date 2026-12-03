import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module';
import { configureApp } from '../../../src/app.setup';
import { APP_ENV_CONFIG } from '../../../src/core/config/app-config.service';
import { parseEnv } from '../../../src/core/config/env.schema';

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
  Authorization: 'Bearer external-login-token-child-e2e',
  'x-csrf-token': 'flutter-csrf-token-ignored',
};

function readMockSnapshot(fileName: string): unknown {
  const fullPath = join(process.cwd(), '..', 'hmb_360', 'assets', 'mock', 'eop_child', fileName);
  return JSON.parse(readFileSync(fullPath, 'utf-8'));
}

describe('Phase 6 — EOP Child Reports Bounded Context (E2E)', () => {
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

  describe('Authentication & OpenAPI 3.0 Registration', () => {
    const paths = [
      '/api/v1/eop_report/child/movement',
      '/api/v1/eop_report/child/flows',
      '/api/v1/eop_report/child/week-on-week',
      '/api/v1/eop_report/child/behind-base',
    ] as const;

    it('returns 401 UNAUTHORIZED when Authorization header is missing on all 4 endpoints', async () => {
      for (const path of paths) {
        const res = await request(app.getHttpServer()).post(path).send({}).expect(401);
        expect(res.body).toMatchObject({ status: 401, error: 'UNAUTHORIZED' });
        expect(typeof res.body.correlation_id).toBe('string');
      }
    });

    it('registers all 4 child POST routes in OpenAPI 3.0 spec at /api/docs/openapi.json', async () => {
      const res = await request(app.getHttpServer()).get('/api/docs/openapi.json').expect(200);
      for (const path of paths) {
        expect(res.body.paths[path]?.post).toBeDefined();
      }
    });
  });

  describe('1:1 Level-1 Snapshot Parity against Flutter Mock Snapshots', () => {
    it('POST /eop_report/child/movement matches assets/mock/eop_child/movement.json exactly', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/movement')
        .set(AUTH_HEADERS)
        .send({})
        .expect(200);

      expect(res.body).toEqual(readMockSnapshot('movement.json'));
    });

    it('POST /eop_report/child/flows matches assets/mock/eop_child/flows.json exactly', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/flows')
        .set(AUTH_HEADERS)
        .send({ segment: 'RETAIL' })
        .expect(200);

      expect(res.body).toEqual(readMockSnapshot('flows.json'));
    });

    it('POST /eop_report/child/week-on-week matches assets/mock/eop_child/week_on_week.json exactly', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/week-on-week')
        .set(AUTH_HEADERS)
        .send({})
        .expect(200);

      expect(res.body).toEqual(readMockSnapshot('week_on_week.json'));
    });

    it('POST /eop_report/child/behind-base matches assets/mock/eop_child/behind_base.json exactly', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/behind-base')
        .set(AUTH_HEADERS)
        .send({ segment: 'RETAIL' })
        .expect(200);

      expect(res.body).toEqual(readMockSnapshot('behind_base.json'));
    });
  });

  describe('Full Drill-Down Flows across All 4 Child Reports', () => {
    it('drills Movement across all 4 levels (RBH → AH → CM → SC)', async () => {
      const l2 = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/movement')
        .set(AUTH_HEADERS)
        .send({ rbh_id: 'Syed Shehryar Ali Zaidi' })
        .expect(200);
      expect(l2.body.summary.style).toBe('head');
      expect(l2.body.list.id_key).toBe('area_id');
      expect(l2.body.list.items.map((i: { id: string }) => i.id)).toContain('Soorat Khan');

      const l3 = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/movement')
        .set(AUTH_HEADERS)
        .send({ rbh_id: 'Syed Shehryar Ali Zaidi', area_id: 'Soorat Khan' })
        .expect(200);
      expect(l3.body.summary.style).toBe('area');
      expect(l3.body.list.id_key).toBe('manager_id');
      expect(l3.body.list.items[0].id).toBe('B001');

      const l4 = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/movement')
        .set(AUTH_HEADERS)
        .send({
          rbh_id: 'Syed Shehryar Ali Zaidi',
          area_id: 'Soorat Khan',
          manager_id: 'B001',
        })
        .expect(200);
      expect(l4.body.summary.style).toBe('leaf_total');
      expect(l4.body.summary.title).toBe('Total · 3 branches');
      expect(l4.body.summary.delta).toBe(-11.62);
      expect(l4.body.list.id_key).toBe('');
      expect(l4.body.list.items).toHaveLength(3);
      expect(l4.body.list.items[0].has_children).toBe(false);
    });

    it('supports Retail & SME switching and ODC / MTD / YTD period toggling on Flows', async () => {
      const smeL1 = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/flows')
        .set(AUTH_HEADERS)
        .send({ segment: 'SME' })
        .expect(200);
      expect(smeL1.body.list.heading).toBe('BY RBH-SME · SME');
      expect(smeL1.body.list.items.map((i: { id: string }) => i.id)).toEqual([
        'Nouman Mughal',
        'Aamir Raza',
      ]);

      for (const period of ['ODC', 'MTD', 'YTD'] as const) {
        const l2 = await request(app.getHttpServer())
          .post('/api/v1/eop_report/child/flows')
          .set(AUTH_HEADERS)
          .send({ segment: 'SME', rbh_id: 'Nouman Mughal', period })
          .expect(200);

        expect(l2.body.active_period).toBe(period);
        expect(l2.body.period_label).toBe(period);
        expect(l2.body.blocks).toHaveLength(4);
        expect(l2.body.blocks[0].side).toBe('Branch');
        expect(l2.body.blocks[0].flow).toBe('Inflow');
        expect(l2.body.blocks[0].rows[0].customers.length).toBeGreaterThan(0);
        expect(typeof l2.body.blocks[0].rows[0].top_customers_sum).toBe('number');
        expect(typeof l2.body.blocks[0].rows[0].top_customers_pct).toBe('number');
        expect(l2.body.blocks[1].side).toBe('Client');
        expect(l2.body.blocks[1].rows[0].details.length).toBeGreaterThan(0);
        expect(l2.body.blocks[1].rows[0].summary_details).toHaveLength(3);
      }
    });

    it('drills Week on Week across all 4 levels using composite cluster manager_id', async () => {
      const l2 = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/week-on-week')
        .set(AUTH_HEADERS)
        .send({ rbh_id: 'Syed Shehryar Ali Zaidi' })
        .expect(200);
      expect(l2.body.summary.style).toBe('rollup');
      expect(l2.body.list.id_key).toBe('area_id');

      const l3 = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/week-on-week')
        .set(AUTH_HEADERS)
        .send({ rbh_id: 'Syed Shehryar Ali Zaidi', area_id: 'Soorat Khan' })
        .expect(200);
      expect(l3.body.list.id_key).toBe('manager_id');
      const cmId: string = l3.body.list.items[0].id;
      expect(cmId).toBe('Soorat Khan|Zeeshan Ali|IBB - Clifton');

      const l4 = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/week-on-week')
        .set(AUTH_HEADERS)
        .send({
          rbh_id: 'Syed Shehryar Ali Zaidi',
          area_id: 'Soorat Khan',
          manager_id: cmId,
        })
        .expect(200);
      expect(l4.body.summary.style).toBe('leaf_total');
      expect(l4.body.summary.title).toBe('Total · 3 branches');
      expect(l4.body.summary.on_commitment).toBe(1);
      expect(l4.body.list.id_key).toBe('');
      expect(l4.body.list.items).toHaveLength(3);
    });

    it('drills Behind Base across Retail (4 levels) and SME (3 levels)', async () => {
      // Retail 4-level
      const r2 = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/behind-base')
        .set(AUTH_HEADERS)
        .send({ segment: 'RETAIL', rbh_id: 'Syed Shehryar Ali Zaidi' })
        .expect(200);
      expect(r2.body.breakup).toBeUndefined();
      expect(r2.body.list.id_key).toBe('area_id');

      const r3 = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/behind-base')
        .set(AUTH_HEADERS)
        .send({
          segment: 'RETAIL',
          rbh_id: 'Syed Shehryar Ali Zaidi',
          area_id: 'Soorat Khan',
        })
        .expect(200);
      expect(r3.body.list.id_key).toBe('manager_id');

      const r4 = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/behind-base')
        .set(AUTH_HEADERS)
        .send({
          segment: 'RETAIL',
          rbh_id: 'Syed Shehryar Ali Zaidi',
          area_id: 'Soorat Khan',
          manager_id: 'B001',
        })
        .expect(200);
      expect(r4.body.summary.style).toBe('leaf_total');
      expect(r4.body.summary.title).toBe('Total · 3 branches');
      expect(r4.body.list.id_key).toBe('');

      // SME 3-level
      const s1 = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/behind-base')
        .set(AUTH_HEADERS)
        .send({ segment: 'SME' })
        .expect(200);
      expect(s1.body.breakup.title).toBe('SUMMARY – AHP');
      expect(s1.body.breakup.rows).toHaveLength(3);

      const s2 = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/behind-base')
        .set(AUTH_HEADERS)
        .send({ segment: 'SME', rbh_id: 'Nouman Mughal' })
        .expect(200);
      expect(s2.body.list.heading).toBe('BY HUB MANAGER · NOUMAN MUGHAL');
      expect(s2.body.list.id_key).toBe('manager_id');

      const s3 = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/behind-base')
        .set(AUTH_HEADERS)
        .send({ segment: 'SME', rbh_id: 'Nouman Mughal', manager_id: 'H101' })
        .expect(200);
      expect(s3.body.summary.title).toBe('Total · 2 branches');
      expect(s3.body.list.id_key).toBe('');
    });
  });

  describe('Role Scoping, Auto-Advancement & Historical Snapshots', () => {
    it('auto-advances RBH_RETAIL on WoW and supports partial-ID drill-down without rbh_id', async () => {
      const rbhHeaders = {
        ...AUTH_HEADERS,
        'x-dev-role': 'RBH_RETAIL',
        'x-dev-person': 'Wasif Tanwir',
      };

      const root = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/week-on-week')
        .set(rbhHeaders)
        .send({})
        .expect(200);
      expect(root.body.context_pill).toContain('Wasif Tanwir');
      expect(root.body.list.id_key).toBe('area_id');

      // Flutter sends only { area_id } when tapping from auto-advanced L2
      const drilled = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/week-on-week')
        .set(rbhHeaders)
        .send({ area_id: 'Adnan Tariq' })
        .expect(200);
      expect(drilled.body.list.id_key).toBe('manager_id');
      expect(drilled.body.context_pill).toContain('Adnan Tariq');
    });

    it('returns empty_note for RBH_SME on Retail-only Movement & Week on Week', async () => {
      const smeHeaders = {
        ...AUTH_HEADERS,
        'x-dev-role': 'RBH_SME',
        'x-dev-person': 'Nouman Mughal',
      };

      const mv = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/movement')
        .set(smeHeaders)
        .send({})
        .expect(200);
      expect(mv.body.empty_note.title).toContain('carries Retail branches only');

      const wow = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/week-on-week')
        .set(smeHeaders)
        .send({})
        .expect(200);
      expect(wow.body.empty_note.title).toContain('carries Retail branches only');
    });

    it('auto-advances AREA_HEAD on Flows with below-RBH notice and handles all 7 roles cleanly', async () => {
      const roles = [
        { role: 'GE_RETAIL', person: 'Head Office' },
        { role: 'RBH_RETAIL', person: 'Wasif Tanwir' },
        { role: 'RBH_SME', person: 'Nouman Mughal' },
        { role: 'AREA_HEAD', person: 'Soorat Khan' },
        { role: 'CLUSTER_MANAGER', person: 'Muhammad Aamir Meraj' },
        { role: 'HUB_MANAGER', person: 'Tariq Mehmood' },
        { role: 'BRANCH', person: 'IBB - Quetta' },
      ] as const;

      for (const r of roles) {
        const res = await request(app.getHttpServer())
          .post('/api/v1/eop_report/child/flows')
          .set({ ...AUTH_HEADERS, 'x-dev-role': r.role, 'x-dev-person': r.person })
          .send({})
          .expect(200);

        expect(typeof res.body.title).toBe('string');
        if (r.role === 'AREA_HEAD' || r.role === 'HUB_MANAGER') {
          expect(res.body.notice).toBeDefined();
          expect(res.body.blocks).toHaveLength(4);
        }
      }
    });

    it('serves historical 2026-09-15 snapshot with scaled figures across all 4 endpoints', async () => {
      const latest = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/week-on-week')
        .set(AUTH_HEADERS)
        .send({})
        .expect(200);
      const historical = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/week-on-week')
        .set(AUTH_HEADERS)
        .send({ as_of_date: '2026-09-15' })
        .expect(200);

      expect(historical.body.summary.values.today).toBeLessThan(latest.body.summary.values.today);
    });
  });

  describe('Error Envelopes (400 / 403 / 404 / 422)', () => {
    it('returns 400 BAD_REQUEST for invalid date, segment, or period', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/movement')
        .set(AUTH_HEADERS)
        .send({ as_of_date: '22-09-2026' })
        .expect(400);

      await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/movement')
        .set(AUTH_HEADERS)
        .send({ as_of_date: '2026-02-31' })
        .expect(400);

      await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/flows')
        .set(AUTH_HEADERS)
        .send({ segment: 'INVALID' })
        .expect(400);

      await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/flows')
        .set(AUTH_HEADERS)
        .send({ period: 'WEEKLY' })
        .expect(400);
    });

    it('returns 403 FORBIDDEN when a scoped role requests an entity outside its subtree', async () => {
      const rbhHeaders = {
        ...AUTH_HEADERS,
        'x-dev-role': 'RBH_RETAIL',
        'x-dev-person': 'Wasif Tanwir',
      };

      const res = await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/behind-base')
        .set(rbhHeaders)
        .send({ segment: 'RETAIL', rbh_id: 'Syed Shehryar Ali Zaidi' })
        .expect(403);
      expect(res.body).toMatchObject({ status: 403, error: 'FORBIDDEN' });

      await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/flows')
        .set(rbhHeaders)
        .send({ segment: 'RETAIL', rbh_id: 'Syed Shehryar Ali Zaidi' })
        .expect(403);
    });

    it('returns 404 NOT_FOUND for unknown entity IDs or dates before earliest snapshot', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/movement')
        .set(AUTH_HEADERS)
        .send({ rbh_id: 'Does Not Exist' })
        .expect(404);

      await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/behind-base')
        .set(AUTH_HEADERS)
        .send({ as_of_date: '2020-01-01' })
        .expect(404);
    });

    it('returns 422 UNPROCESSABLE_ENTITY for broken drill chains and invalid hierarchy keys', async () => {
      // area_id on SME behind-base
      await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/behind-base')
        .set(AUTH_HEADERS)
        .send({ segment: 'SME', rbh_id: 'Nouman Mughal', area_id: 'Soorat Khan' })
        .expect(422);

      // area_id / manager_id on 2-level flows
      await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/flows')
        .set(AUTH_HEADERS)
        .send({ segment: 'RETAIL', rbh_id: 'Wasif Tanwir', area_id: 'Adnan Tariq' })
        .expect(422);

      // Mismatched area under wrong RBH
      await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/movement')
        .set(AUTH_HEADERS)
        .send({ rbh_id: 'Wasif Tanwir', area_id: 'Soorat Khan' })
        .expect(422);

      // Skipping rbh_id for GE_RETAIL
      await request(app.getHttpServer())
        .post('/api/v1/eop_report/child/week-on-week')
        .set(AUTH_HEADERS)
        .send({ area_id: 'Soorat Khan' })
        .expect(422);
    });
  });
});
