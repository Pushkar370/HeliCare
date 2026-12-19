# Changelog

All notable changes to Heli Care are documented in this file.
Versioning follows [Semantic Versioning](https://semver.org/): `vMAJOR.MINOR.PATCH` (`git tag -a v1.0.0 -m "Release v1.0.0"`).

## [1.0.1] - 2026-12-19 (LiveKit Cloud WebRTC & Video Hardening)
### Added
- **LiveKit Cloud** (`LiveKitVideoProvider` + `livekit-client`) as the no-card free-tier WebRTC provider (`wss://*.livekit.cloud`), auto-selected in `APP_ENV=demo` when `LIVEKIT_*` environment variables are configured.
- Parallel timeout-guarded (10s) mic and camera initialization, 2-second LiveKit peer/track state reconciliation, `track.attach()`/`detach()` full-resolution rendering, `Reconnect` + `Retry devices` controls, DB-vs-LiveKit presence mismatch warnings, and a non-PHI stage diagnostics strip (`__APP_COMMIT__`).
- Explicit `Cache-Control: no-cache, no-store, must-revalidate` on `/index.html` in `frontend/vercel.json` and zero-subprocess `.git/HEAD` build commit resolution in `frontend/vite.config.ts`.

## [1.0.0] - 2026-12-18 (Phase 10: Launch Readiness, Live Demo Deployment & Portfolio Polish)
### Added
- Live `$0` demo stack deployed on **Vercel** (`https://helicare-demo.vercel.app`), **Render Free** (Singapore), **Neon PostgreSQL 17** (Singapore), and **Daily.co** (real private unrecorded video rooms).
- SVG brand favicon (`frontend/public/favicon.svg`), `frontend/public/robots.txt`, Open Graph / Twitter metadata, and `theme-color` in `frontend/index.html`.
- Dedicated `createDemoLoginRateLimiter` (`30` per 15 min) separating one-click demo role switching from strict password auth limits (`5/15m` in demo), plus regression test coverage in `backend/tests/phase9b.test.ts`.
- Complete portfolio `README.md` with live demo link, synthetic credentials, Mermaid architecture diagram, benchmark summary, and full command reference.

### Fixed
- `render.yaml`: changed `buildCommand` to `npm ci --include=dev && npm run build` so `@types/*` packages install when `NODE_ENV=production` is set during Render builds.
- `backend/tsconfig.json`: excluded the three dev-only `embedded-postgres` scripts (`benchmark-queries.ts`, `dev-db.ts`, `restore-drill.ts`) from production compilation.
- `backend/src/config/env.ts`: bumped default `APP_BUILD_VERSION` to `1.0.0` and automatically fall back `APP_GIT_SHA` to `RENDER_GIT_COMMIT` (7-char SHA) on Render.
- `LandingPage.tsx`: fixed prescription revision column name (`parent_prescription_id` → `supersedes_id`), routed the hero CTA to `#try-demo` in demo mode, and added mount-time `#hash` scrolling for `/#try-demo`.
- `RegisterPage.tsx` & `LoginPage.tsx`: added a clear demo-mode notice on `/register` and guarded `DemoPass!2026` autofill hints behind `isDemoMode || DEV`.
- `AdminSystemHealthPage.tsx`: removed duplicate `[idle] Idle` badge text and reflected `workerEnabled=false` honestly across retention, token cleanup, and nightly demo reset rows.
- Demo banners updated across `LandingPage`, `PatientShell`, `DoctorShell`, and `AdminShell` to accurately read `Demo — synthetic data only · do not enter real patient info`.

## [0.9.0] - 2026-12-18 (Phase 9A & 9B: Production Readiness, Demo, Observability & Benchmarks)
### Added
- Dedicated `APP_ENV=demo` environment: demo-only `POST /api/demo/login` and `GET /api/demo/status` (unregistered in `local`/`staging`/`production`), nightly synthetic data reset job (`DEMO_RESET_CRON`), disabled public registration, blocked unscanned uploads, and simulated call labeling.
- Strict zero-PHI Sentry error reporter (`backend/src/lib/sentry.ts`) with recursive canary/PII scrubbing, pseudonymous SHA-256 user IDs, no request bodies/cookies/headers/session replay, disabled unless `SENTRY_DSN` is set.
- Cost-guard rate limiters: global video-join limiter (`VIDEO_JOIN_GLOBAL_RATE_LIMIT_MAX`) and `GuardedEmailProvider` per-user + global hourly caps.
- Admin **System Health** page (`/admin/system` and `GET /api/admin/system-health`) displaying DB pool metrics, `pg-boss` queue depths, scheduled job timestamps, and build/version telemetry.
- Cross-platform backup/restore scripts (`scripts/backup-db.{ps1,sh}`, `scripts/restore-db.{ps1,sh}`) and automated local restore drill (`backend/scripts/restore-drill.ts`).
- Database performance migration (`1734320000000_phase9b-performance-indexes.cjs`) and 50k-row `EXPLAIN ANALYZE` benchmark script (`backend/scripts/benchmark-queries.ts`).
- Route-level splitting for video, analytics, design system, and legal views; `lighthouserc.json`, on-demand CI Lighthouse job, and local Web Vitals audit (`scripts/perf-audit.mjs`).
- Operational documentation: `/docs/HOSTING.md`, `/docs/DEPLOYMENT.md`, `/docs/RUNBOOK.md`, `/docs/PRODUCTION_READINESS.md`, and `.github/CODEOWNERS`.

### Fixed
- Eliminated N+1 queries in `prescriptions.service.ts` (`fetchStructuredByIds` batching).
- Added probabilistic expired-row cleanup to `PostgresRateLimitStore`.
- Updated `render.yaml` health check path to `/health` (liveness) instead of `/ready`.

## [0.7.0] - Phase 7 (Testing, Accessibility & Load Suite)
- Added Playwright E2E, axe-core WCAG 2.1 AA accessibility, and autocannon concurrency test suites (`npm run test:all`).

## [0.6.0] - Phase 6A & 6B (Security Hardening, TOTP MFA & DPDP Privacy Controls)
- Added least-privilege PostgreSQL role, CSP/HSTS/permissions headers, encrypted TOTP MFA with replay protection and key versioning, versioned consents, and DPDP data export/erasure workflows.

## [0.5.0] - Phase 5 (Telehealth Video via Daily)
- Integrated `VideoProvider` interface with Daily.co and Fake preview provider, device check, waiting room, presence heartbeat, and split clinical view.

## [0.4.0] - Phase 1–4B (Design System, Core Backend & Role Portals)
- Built Swiss Clinical Editorial UI, Postgres GiST double-booking prevention, immutable audit logs, versioned prescriptions, and Patient/Doctor/Admin portals.

---

## Release Checklist
1. Ensure working tree is clean (`git status`), `npm run security:secrets` passes, and `CHANGELOG.md` is updated.
2. Run `npm run test:all`, `npm run db:restore-drill`, `npm run test:perf`, and confirm CI checks pass on `main`.
3. Tag the release cleanly:
   ```powershell
   git tag -a v1.0.1 -m "Release v1.0.1"
   git push origin main --tags
   ```
4. Deploy migrations + backend to staging, run `node scripts/smoke-test.mjs --url <stagingUrl> --env staging`, verify the manual staging checklist in `docs/DEPLOYMENT.md`, then promote to production.
