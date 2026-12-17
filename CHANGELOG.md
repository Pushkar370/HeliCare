# Changelog

All notable changes to Heli Care are documented in this file.
Versioning follows [Semantic Versioning](https://semver.org/): `vMAJOR.MINOR.PATCH` (`git tag -a v0.9.0 -m "Release v0.9.0"`).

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
   git tag -a v0.9.0 -m "Release v0.9.0"
   git push origin main --tags
   ```
4. Deploy migrations + backend to staging, run `node scripts/smoke-test.mjs --url <stagingUrl> --env staging`, verify the manual staging checklist in `docs/DEPLOYMENT.md`, then promote to production.
