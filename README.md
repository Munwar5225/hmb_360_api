# HMB 360 Reports API (`hmb_360_api`)

Enterprise **Clean / Hexagonal Architecture (Ports & Adapters)** NestJS + TypeScript + SQLite backend serving the **8 documented HMB 360 reporting endpoints** (2 NTB + 2 EOP Core + 4 EOP Child Reports) alongside isolated dual-client routing in the sibling Flutter app (`../hmb_360`).

- **100% Backend-Calculated (Zero Client Math):** Pure, framework-free Domain Calculation Engines compute every balance rollup, percentage, variance, per-branch average, chart series, accordion, and commitment status.
- **Dual-Server Isolation:** Login, OTP, Profile, and legacy Core endpoints stay untouched on the existing remote backend (`API_URL` via `ApiService.instance`); only NTB & EOP report requests route here (`REPORTS_API_URL` via `ApiService.reports`) carrying the same external Bearer token.
- **Zero Native Build Friction:** Uses Node.js 24's built-in `node:sqlite` (`DatabaseSync`) in WAL mode behind clean Repository Ports — swappable to PostgreSQL, Oracle, or SQL Server without touching Controllers, Use Cases, or Domain Services.

---

## 1. Architecture Overview

### Dual-Server Topology

```mermaid
flowchart LR
    App["HMB 360 Flutter App"]

    subgraph Legacy["Existing Remote Server (Untouched)"]
        OldApi["Auth, OTP, Profile, Core APIs - API_URL"]
    end

    subgraph LocalAPI["hmb_360_api - NestJS Clean Architecture (0.0.0.0:3000)"]
        Edge["Edge & Security - Helmet, CORS, Throttler, x-request-id, Pino"]
        Guard["Pluggable AuthGuard - AcceptAnyTokenStrategy"]
        Pres["Presentation - Controllers, DTO Validation, OpenAPI 3.0"]
        AppLayer["Application - Use Cases & Repository Ports"]
        Domain["Domain - Pure NTB, EOP & Child Calculation Engines"]
        Infra["Infrastructure - SQLite Adapters, Migrations, Seeders"]
        DB[("SQLite WAL DB - data/hmb360.sqlite")]
    end

    App -- "Legacy endpoints via ApiService.instance" --> OldApi
    App -- "NTB & EOP + same Bearer token via ApiService.reports" --> Edge
    Edge --> Guard
    Guard --> Pres
    Pres --> AppLayer
    AppLayer --> Domain
    AppLayer --> Infra
    Infra --> DB
```

### Tech Stack

| Layer / Concern | Technology |
|---|---|
| **Runtime** | Node.js `>=24.0.0` (built-in `node:sqlite`) |
| **Framework** | NestJS 11 + Strict TypeScript (`strict`, `noUncheckedIndexedAccess`) |
| **Database** | SQLite WAL (`data/hmb360.sqlite`) with versioned SQL migrations (`migrations/001..003_*.sql`) |
| **Validation & Config** | `class-validator` + `class-transformer` global `ValidationPipe`, fail-fast Zod `env.schema.ts` |
| **API Docs** | `@nestjs/swagger` OpenAPI 3.0 (`/api/docs` + `/api/docs/openapi.json`) |
| **Security & Edge** | `helmet`, CORS (allowing `Authorization`, `x-csrf-token`, `x-request-id`), `@nestjs/throttler`, body limits |
| **Observability** | `nestjs-pino` structured JSON logs + `x-request-id` correlation ID on every response & error envelope |
| **Testing** | Vitest + Supertest (3-tier pyramid: Domain Unit + `:memory:` SQLite Integration + HTTP E2E) |

---

## 2. Quick Start (Local Setup)

### Prerequisites
- **Node.js `>=24.0.0`** (`node -v`)
- Pre-populated SQLite database at `./data/hmb360.sqlite` (all API data is queried directly from SQLite; no mock responses in the server)

### Install, Seed & Run (Windows PowerShell)

```powershell
cd C:\Users\Loc\StudioProjects\hmb_360_api

# 1. Install dependencies
npm.cmd install

# 2. Create local environment file (if not already present)
Copy-Item .env.example .env -ErrorAction SilentlyContinue

# 3. Create SQLite WAL database, apply migrations 001..003, and seed mock datasets
npm.cmd run db:reset

# 4a. Start in watch mode (development)
npm.cmd run dev

# 4b. Or build compiled JS and run production-style server
npm.cmd run build
npm.cmd run start
```

### Key Local URLs

| Service | URL |
|---|---|
| **Base API (8 endpoints)** | `http://localhost:3000/api/v1` |
| **Swagger UI** | `http://localhost:3000/api/docs` |
| **OpenAPI 3.0 JSON** | `http://localhost:3000/api/docs/openapi.json` |
| **Liveness Probe** | `http://localhost:3000/health/live` |
| **Readiness Probe (SQLite `SELECT 1`)** | `http://localhost:3000/health/ready` |

---

## 3. Environment Configuration

### Backend (`hmb_360_api/.env`)

Validated fail-fast at boot via `src/core/config/env.schema.ts`:

| Variable | Default | Allowed / Format | Notes |
|---|---|---|---|
| `NODE_ENV` | `development` | `development` \| `test` \| `production` | Enables strict CSP & production defaults when `production` |
| `HOST` | `0.0.0.0` | IP / hostname | Keep `0.0.0.0` so Emulator (`10.0.2.2`) & LAN devices can reach the server |
| `PORT` | `3000` | `1..65535` | HTTP listen port |
| `API_PREFIX` | `api/v1` | Path segment(s) | Global prefix for all 8 reporting routes (`/health/*` excluded) |
| `DB_PATH` | `./data/hmb360.sqlite` | File path or `:memory:` | SQLite WAL file path |
| `MOCK_ASSETS_DIR` | `../hmb_360/assets/mock` | Directory path | Used only when manually running `npm run db:seed` / `db:reset` |
| `DB_AUTO_BOOTSTRAP` | `false` | `true` \| `false` | When `false`, serves strictly from `DB_PATH` without auto-seeding |
| `AUTH_MODE` | `accept_any_token` | `accept_any_token` \| `jwt` | Local dev accepts any non-empty Bearer token; switch to `jwt` for production |
| `ALLOW_DEV_ROLE_HEADERS` | `true` | `true` \| `false` | Enables `x-dev-role`, `x-dev-person`, `x-dev-segment` role simulation; set `false` in production |
| `LOG_LEVEL` | `info` | `fatal`..`trace` \| `silent` | Pino log verbosity |
| `CORS_ORIGINS` | `*` | `*` or comma-separated origins | Restrict to explicit origins in production |
| `THROTTLE_TTL_MS` | `60000` | Integer `>= 1000` | Rate limiter window in milliseconds |
| `THROTTLE_LIMIT` | `120` | Integer `>= 1` | Max requests per IP per window |
| `BODY_LIMIT` | `1mb` | Express size string | Max JSON / URL-encoded body size (`413` if exceeded) |
| `SWAGGER_ENABLED` | `true` | `true` \| `false` | Mounts `/api/docs` & `/api/docs/openapi.json`; set `false` in production |

### Companion Flutter Dual-Client Config (`hmb_360/.env.*`)

| File | `API_URL` (Legacy Auth/Core) | `REPORTS_API_URL` (EOP & NTB Only) | `USE_MOCK_REPORTS` |
|---|---|---|---|
| `.env.dev` | `http://salesforceapi.uhfdemo.com/api/v1` | `http://10.0.2.2:3000/api/v1` | `false` |
| `.env.demo` | `http://salesforceapi.uhfdemo.com/api/v1` | `http://salesforceapi.uhfdemo.com/api/v1` | `false` |
| `.env.staging` | `http://thesalesforceapi.avengers.pk/api/v1` | `http://thesalesforceapi.avengers.pk/api/v1` | `false` |
| `.env.prod` | `http://thesalesforceapi.avengers.pk/api/v1` | `http://thesalesforceapi.avengers.pk/api/v1` | `false` |

> Changing the base URL inside Flutter's `SelectBaseUrlScreen` updates only `ApiService.instance` (`API_URL`) and never overrides `ApiService.reports` (`REPORTS_API_URL`).

---

## 4. NPM Scripts & Database Operations

| Command | Purpose |
|---|---|
| `npm.cmd run dev` | Run NestJS in watch mode |
| `npm.cmd run build` | Compile TypeScript into `dist/` |
| `npm.cmd run start` | Start compiled server (`node dist/main.js`) |
| `npm.cmd run db:migrate` | Apply pending SQL files in `migrations/` (tracked in `schema_migrations`) |
| `npm.cmd run db:seed` | Run migrations + idempotent seed (skips automatically if seed content hash matches) |
| `npm.cmd run db:reset` | Delete `data/hmb360.sqlite` (`-wal`/`-shm`), re-apply all 3 migrations, and re-seed fresh |
| `npm.cmd run test` | Run Vitest Unit + `:memory:` SQLite Integration suites |
| `npm.cmd run test:watch` | Run Vitest in interactive watch mode |
| `npm.cmd run test:e2e` | Run Supertest HTTP E2E contract suite across all 8 endpoints |
| `npm.cmd run typecheck` | Strict `tsc --noEmit` check |
| `npm.cmd run lint` | ESLint type-checked lint across `src/`, `test/`, and `scripts/` |
| `npm.cmd run format` | Format codebase with Prettier |

### Seeded Database Summary (`data/hmb360.sqlite`)
- **Migrations:** `001_create_ntb_tables.sql`, `002_create_eop_tables.sql`, `003_create_eop_child_tables.sql`
- **NTB:** 2 snapshots (latest `2026-10-13`), 88 Service Center rows, 1,056 role-metric rows, 16 Direct Sales officers, 62 role summaries
- **EOP Core:** 3 historical snapshots (`2026-09-22`, `2026-09-15`, `2026-08-31`), 132 branches (`RETAIL`, `SME`, `DIPLOMATIC`, `DIRECT_SALES`), 1,584 balance rows (`CA`, `SA`, `HCS`, `TD`; `CASA` & `TOTAL` rolled up dynamically via SQL), 396 portfolio extra rows
- **EOP Child Reports:** Movement clusters/branches, Week-on-Week branches, Behind Base managers/SCs, and Flows branches/clients/branch-customers across `RETAIL` & `SME` × `ODC`/`MTD`/`YTD`

---

## 5. Endpoints & Local Role Simulation

All 8 reporting endpoints require `Authorization: Bearer <any-non-empty-token>` (Flutter's `x-csrf-token` header is accepted transparently). Every `POST` endpoint returns **HTTP `200 OK`** (matching Flutter's strict `ApiService` response check).

| # | Method & Path | Purpose |
|---|---|---|
| 1 | `GET /api/v1/ntb_report/summary` | NTB Home (14-key `metrics`, top-8 `chart`, `roles[]`) |
| 2 | `POST /api/v1/ntb_report/filter` | NTB Drill-Down (Retail 4-level, SME 3-level, All, Direct Sales) |
| 3 | `GET /api/v1/eop_report/summary` | EOP Home (`total_deposit`, `child_reports[]`, 3-basis `graph`, 5 `accounts[]`) |
| 4 | `POST /api/v1/eop_report/filter` | EOP Drill-Down (`TOTAL`/`CA`/`SA`/`HCS`/`TD`/`CASA`, 20 columns, 5 accordions) |
| 5 | `POST /api/v1/eop_report/child/movement` | Child 1: Retail CA Campaign Tracker (`RBH → AH → CM → SC`) |
| 6 | `POST /api/v1/eop_report/child/flows` | Child 2: Retail & SME Top-5 Inflow / Outflow (`ODC` / `MTD` / `YTD`) |
| 7 | `POST /api/v1/eop_report/child/week-on-week` | Child 3: Retail Weekly SC Performance & Commitments (`RBH → AH → CM → SC`) |
| 8 | `POST /api/v1/eop_report/child/behind-base` | Child 4: Retail (4-level) & SME (3-level) Behind Base Analysis |

### Quick Smoke Requests (PowerShell)

```powershell
$headers = @{
  Authorization  = 'Bearer any-remote-login-token'
  'x-csrf-token' = 'ignored-by-local-api'
  'Content-Type' = 'application/json'
}

# Health readiness check (no auth required)
Invoke-RestMethod http://localhost:3000/health/ready

# EOP Summary (whole-book GE_RETAIL default)
Invoke-RestMethod 'http://localhost:3000/api/v1/eop_report/summary?as_of_date=2026-09-22&rbh_type=ALL&stream=BOTH' -Headers $headers

# NTB Filter (Retail RBH drill)
Invoke-RestMethod http://localhost:3000/api/v1/ntb_report/filter -Method Post -Headers $headers -Body '{"measure":"OPENED","rbh_type":"RETAIL","stream":"BOTH","role_key":"Branch"}'
```

### Simulating Scoped Banking Roles Locally

When `AUTH_MODE=accept_any_token` and `ALLOW_DEV_ROLE_HEADERS=true`, pass optional headers to test scoped logins without modifying tokens:

| Header | Supported Values |
|---|---|
| `x-dev-role` | `GE_RETAIL` *(default)*, `RBH_RETAIL`, `RBH_SME`, `AREA_HEAD`, `CLUSTER_MANAGER`, `HUB_MANAGER`, `BRANCH` |
| `x-dev-person` | Person / branch name or ID (e.g., `Wasif Tanwir`, `Nouman Mughal`, `Soorat Khan`, `Tariq Mehmood`, `B001`) |
| `x-dev-segment` | Optional segment hint (`RETAIL` \| `SME`) for `BRANCH` scope testing |

```powershell
# Example: test RBH_RETAIL scope (Wasif Tanwir)
$scoped = $headers + @{ 'x-dev-role' = 'RBH_RETAIL'; 'x-dev-person' = 'Wasif Tanwir' }
Invoke-RestMethod 'http://localhost:3000/api/v1/eop_report/summary' -Headers $scoped
```

---

## 6. Device Connectivity Matrix (Flutter ↔ Local API)

> `hmb_360/android/app/src/main/AndroidManifest.xml` already enables `android:usesCleartextTraffic="true"`, so local HTTP works without manifest changes.

| Target Environment | `REPORTS_API_URL` in `hmb_360/.env.dev` | Setup Steps |
|---|---|---|
| **Android Emulator** *(default)* | `http://10.0.2.2:3000/api/v1` | Ready out of the box (`10.0.2.2` routes to PC `localhost`). |
| **Physical Android (USB)** | `http://localhost:3000/api/v1` | Run `adb reverse tcp:3000 tcp:3000` after connecting USB. Verify with `adb reverse --list`. Re-run if USB disconnects. |
| **Physical Device (Wi-Fi LAN)** | `http://<PC-LAN-IP>:3000/api/v1` | 1. Keep `HOST=0.0.0.0` in `hmb_360_api/.env`.<br>2. Find PC IPv4 via `ipconfig` (same Wi-Fi network as phone).<br>3. Allow TCP `3000` in Windows Defender Firewall (Admin PowerShell):<br>`New-NetFirewallRule -DisplayName "HMB 360 Local API (3000)" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private` |
| **iOS Simulator** | `http://127.0.0.1:3000/api/v1` | Ready out of the box (shares host loopback). |
| **Offline / Bundled Mock Mode** | *(any)* + `USE_MOCK_REPORTS=true` | Routes EOP & NTB back to bundled JSON mocks while keeping remote Auth untouched. |

---

## 7. Testing Pyramid & Verification Suite

Run the complete automated verification suite before merging or starting QA sessions:

```powershell
cd C:\Users\Loc\StudioProjects\hmb_360_api

npm.cmd run typecheck   # Strict TypeScript check (0 errors)
npm.cmd run lint        # ESLint type-checked rules (0 errors/warnings)
npm.cmd run test        # Tier 1 Domain/Architecture Unit + Tier 2 :memory: SQLite Integration
npm.cmd run test:e2e    # Tier 3 Supertest HTTP E2E across all 8 endpoints + parity/security edge checks
```

### Coverage Overview
- **Tier 1 (Unit):** Config schema, Auth guard & strategy, Shared domain policies/numeric utils/tip builder, NTB calculator, EOP calculator & hierarchy resolver, all 4 EOP Child calculators, and Hexagonal Architecture boundary enforcement (`test/unit/architecture/hexagonal-boundaries.spec.ts`).
- **Tier 2 (Integration):** Migration idempotency & checksums, seed idempotency & mathematical reconciliation, and SQLite repository queries for NTB, EOP (`CASA`/`TOTAL` SQL rollups & historical snapshots), and EOP Child tables.
- **Tier 3 (E2E):** Health probes (`200` / `503`), OpenAPI exact 8-endpoint surface, arbitrary external Bearer token + `x-csrf-token`, `401`/`400`/`403`/`404`/`413`/`422`/`429` uniform error envelopes, strict HTTP `200` on all 6 `POST` routes, full Retail/SME/All/Diplomatic/Direct Sales drill chains, historical dates, `ALLOW_DEV_ROLE_HEADERS=false`, and Flutter mapper JSON parity.

---

## 8. Troubleshooting Playbook

| Symptom | Cause | Fix |
|---|---|---|
| `EADDRINUSE: address already in use 0.0.0.0:3000` | Another process is bound to port `3000` | Inspect with `Get-NetTCPConnection -LocalPort 3000` and stop the conflicting PID, or change `PORT` in `.env` and `REPORTS_API_URL` in Flutter `.env.dev`. |
| Flutter receives `401 UNAUTHORIZED` on EOP/NTB | Missing or empty Bearer token in `SecureStorageService` | Sign in through the remote login screen first so `ApiService.reports` attaches `Authorization: Bearer <token>`. |
| Physical Android device times out reaching PC | Windows Firewall blocking TCP `3000`, wrong Wi-Fi subnet, or dropped `adb reverse` | For USB: re-run `adb reverse tcp:3000 tcp:3000`. For Wi-Fi: ensure `HOST=0.0.0.0`, confirm both devices share the same Private Wi-Fi, and add the Firewall rule in Section 6. |
| `429 TOO_MANY_REQUESTS` during rapid QA clicking | Hit default `THROTTLE_LIMIT=120` requests/min | Increase `THROTTLE_LIMIT` (e.g., `600`) in local `.env` and restart. |
| Stale mock data or corrupted SQLite file | Mock JSON in `../hmb_360/assets/mock/` changed or abrupt process kill | Stop the server and run `npm.cmd run db:reset`. |

---

## 9. Production Cutover Guide (Hexagonal Adapter Swap)

Because `hmb_360_api` enforces strict Ports & Adapters boundaries (verified by automated boundary tests), migrating from local SQLite + open dev tokens to enterprise production infrastructure requires changes **only inside `src/core/` and `src/modules/*/infrastructure/`** — **zero changes** to Controllers, Use Cases, Presenters, or Domain Calculators.

### 9.1 Swap Auth: `AcceptAnyTokenStrategy` → `JwtVerifyStrategy`

1. Implement `JwtVerifyStrategy implements TokenVerifierPort` in `src/core/auth/strategies/jwt-verify.strategy.ts`:
   - Verify token signature (`RS256` via JWKS endpoint or `HS256` via vaulted secret) plus `exp`, `iss`, and `aud`.
   - Map verified JWT claims (e.g., `role`, `person_name` / `emp_id`, `segment`) directly into `UserRoleScope`.
   - Ignore `devRoleHeader`, `devPersonHeader`, and `devSegmentHeader` unconditionally.
2. Add JWT env keys (`JWT_JWKS_URI`, `JWT_ISSUER`, `JWT_AUDIENCE`, etc.) to `src/core/config/env.schema.ts` and `AppConfigService`.
3. Wire `JwtVerifyStrategy` inside `src/core/auth/auth.module.ts` at the existing `TOKEN_VERIFIER_PORT` factory swap point when `config.authMode === 'jwt'`.
4. Set `AUTH_MODE=jwt` and `ALLOW_DEV_ROLE_HEADERS=false` in production.

### 9.2 Swap Database: `Sqlite*Repository` → PostgreSQL / Oracle / SQL Server

1. Create a pooled database client module (e.g., `pg.Pool`, `oracledb`, or `mssql`) replacing `SqliteDatabaseService`, and provide a matching `DATABASE_HEALTH_PORT` adapter in `src/core/health/health.module.ts` executing a lightweight pool ping (`SELECT 1` or `SELECT 1 FROM DUAL`).
2. Implement the 3 existing Repository Ports in each module's `infrastructure/persistence/` folder using parameterized queries for the target SQL dialect:
   - `NTB_REPOSITORY_PORT` (`src/modules/ntb/application/ports/ntb.repository.port.ts`) → rebind in `NtbModule`
   - `EOP_REPOSITORY_PORT` (`src/modules/eop/application/ports/eop.repository.port.ts`) → rebind in `EopModule`
   - `EOP_CHILD_REPOSITORY_PORT` (`src/modules/eop-child/application/ports/eop-child.repository.port.ts`) → rebind in `EopChildModule`
3. Manage production schemas and ETL/warehouse views through your enterprise migration pipeline (Flyway, Liquibase, or Knex) and set `DB_AUTO_BOOTSTRAP=false`.

### 9.3 Production Deployment & Hardening Checklist

- [ ] `NODE_ENV=production`
- [ ] `AUTH_MODE=jwt` and `ALLOW_DEV_ROLE_HEADERS=false`
- [ ] `DB_AUTO_BOOTSTRAP=false`
- [ ] `SWAGGER_ENABLED=false` (disable public `/api/docs` in production)
- [ ] Explicit `CORS_ORIGINS` allowlist (never `*`)
- [ ] TLS (HTTPS) terminated at API Gateway / reverse proxy (`trust proxy` is already enabled in `src/app.setup.ts`)
- [ ] Update Flutter `.env.staging` & `.env.prod` `REPORTS_API_URL` to the production HTTPS base URL with `USE_MOCK_REPORTS=false`
- [ ] Configure Kubernetes / container probes: `livenessProbe` → `GET /health/live`, `readinessProbe` → `GET /health/ready`, and graceful `SIGTERM` drain (`app.enableShutdownHooks()` is already enabled)
- [ ] Forward structured Pino JSON logs (keyed by `correlation_id`) to centralized SIEM / log aggregation (ELK, Splunk, Datadog)
