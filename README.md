# Heli Care — Telehealth & Clinic Operations Platform

**Live Demo:** https://helicare-demo.vercel.app

A full-stack telehealth and outpatient clinic management platform with three genuinely distinct portals (**Patient**, **Doctor**, and **Admin**), private unrecorded video consultations via **Daily.co**, database-enforced double-booking prevention, immutable versioned prescriptions, TOTP MFA, and DPDP-oriented privacy controls.

> **Synthetic Showcase Only:** All pre-seeded accounts, doctors, prescriptions, records, and audit entries use synthetic `.example` data. Do **not** enter real patient data.  
> *Note on free hosting:* The live demo API runs on Render Free and sleeps after ~15 minutes idle, so the very first request after a pause may take ~30–50 seconds to wake up. Background reminder/reset workers are disabled (`ENABLE_REMINDER_WORKER=false`) on the `$0` demo stack so Neon PostgreSQL stays within its monthly free compute allowance.

---

## Try the Live Demo

Open https://helicare-demo.vercel.app and use the **Try the demo** buttons for one-click access (no password required in `APP_ENV=demo`), or sign in at `/login` with the synthetic credentials below (shared demo password: **`DemoPass!2026`**):

| Role | Email | Portal Highlights |
| :--- | :--- | :--- |
| **Patient** | `aarav.patel@patient.example` | Overview, doctor discovery & IST slot picker, booking/cancel/reschedule (2-hour rule), print-friendly prescriptions, health records, privacy consents & data rights |
| **Doctor** | `dr.ananya@clinic.example` | Pine-rail clinician workbench, schedule & queue, availability/time-off editor, draft → issued → linked revision prescriptions, Daily.co split-view video calls |
| **Admin** | `ops.admin@clinic.example` | Operations analytics (zero-filled charts + accessible tables), doctor onboarding/invites & verification, appointments monitor, immutable audit logs, data-rights queue, security/MFA controls, **System Health** |

---

## Architecture & Hosting

```mermaid
flowchart LR
  Browser["Browser (React 19 + TS + Vite)"] -->|Same-origin HTTPS| Vercel["Vercel Hobby\n/api/*, /health, /ready rewrite"]
  Vercel -->|Proxy + HttpOnly cookies| Render["Render Free Web Service\nExpress + TypeScript + Zod"]
  Render -->|Pooled TLS| Neon["Neon PostgreSQL 17\n(Singapore ap-southeast-1)"]
  Render -->|Private non-recorded rooms| Daily["Daily.co WebRTC"]
```

- **Same-site refresh cookies:** Both local dev (`frontend/vite.config.ts`) and production (`frontend/vercel.json`) proxy `/api/:path*`, `/health`, and `/ready` through the frontend origin so rotating `HttpOnly`, `Secure`, `SameSite=Lax` refresh cookies work seamlessly in Safari alongside `X-CSRF-Check` and Origin validation.
- **Role-separated visual design:** Warm light-first Swiss Clinical Editorial system (`#FAF8F4` limestone canvas, `#0F5C4D` clinical pine, `#A64428` terracotta accent, self-hosted `Instrument Serif`, `Plus Jakarta Sans`, and `JetBrains Mono`) — zero dark SaaS templates, zero generic blue gradients.
- **Restrained motion:** GSAP + ScrollTrigger + Lenis strictly on the public landing page (route-split chunk); CSS-only transitions inside all portals; full `prefers-reduced-motion` support.

### Key Engineering Safeguards
- **Zero double-booking at the database level:** PostgreSQL `btree_gist` exclusion constraints over active `tstzrange` intervals for both doctors and patients (`409 Conflict` with refreshed open slots).
- **Append-only audit trail:** `BEFORE UPDATE OR DELETE` trigger on `audit_logs` raising SQLSTATE `42501`; zero clinical text, passwords, or tokens written to logs or Sentry (`beforeSend` scrubbing + pseudonymous IDs).
- **Immutable versioned prescriptions:** Draft → issued prescriptions lock at the database level via triggers; corrections chain forward via `supersedes_id`.
- **Auth & MFA hardening:** Access tokens held in memory only; rotating refresh families with reuse detection; Argon2id hashing; login lockout; mandatory TOTP MFA with replay protection and versioned key encryption (`MFA_ENCRYPTION_KEY_VERSION`) for doctors and admins; least-privilege `helicare_app` DB role for production.
- **Privacy & telehealth:** Versioned DPDP & video-consultation consents (blocking calls when withdrawn), data export (with re-authentication), correction/erasure workflows, configurable retention policies, and Daily.co rooms with recording & transcription explicitly disabled.
- **Shared rate limiting without Redis:** `PostgresRateLimitStore` with periodic expired-row pruning, plus separate dedicated limits for password auth (`5/15m` in demo), demo role switching (`30/15m`), uploads, and global video-join cost guards.
- **Production adapters ready:** `S3`/`R2` storage adapter, `Resend` email adapter (no clinical content in emails), fail-closed malware-scanner gate (`MALWARE_SCANNER=blocked` when unconfigured), and startup environment guards refusing weak secrets or demo flags in `APP_ENV=production`.

---

## Verification & Benchmarks

Verified across CI (GitHub Actions on PostgreSQL 17 + CodeQL) and local suites:
- **Backend integration & security (`vitest` + `supertest`):** 11 test files, **72+ passing tests** covering route-by-role-by-ownership authorization matrix, DB exclusion constraints, immutable audit/Rx triggers, TOTP replay & key rotation, consent gating, Sentry/log canary scrubbing, and demo isolation.
- **Frontend unit & component (`vitest` + Testing Library):** 4 test files, **16 passing tests** (single-flight refresh, slot picker, IST formatting, form validation, empty/error states).
- **Playwright E2E & WCAG 2.1 AA (`axe-core`):** End-to-end journeys for all 3 roles, racing slot booking, cancel/reschedule 2-hour rule, MFA login, fake-device video calls, consent/export flows, keyboard navigation, and reduced-motion bundle checks.
- **Concurrency load test (`autocannon`):** 50 simultaneous booking requests for a single slot → **1 succeeded**, **49 returned `409 Conflict`**, **0 errors**.
- **Backup & restore drill:** Full `pg_dump` / restore / rollback rehearsal across 22 tables on PostgreSQL 17 (`242 ms` backup, `1,227 ms` restore, triggers and GiST constraints intact).
- **50k-row query indexes (`1734320000000_phase9b-performance-indexes.cjs`):** Admin appointments monitor `9.77 ms → 0.25 ms`, notifications `10.33 ms → 0.12 ms`, 30-day analytics `29.95 ms → 13.55 ms`.

---

## Local Development (Windows PowerShell)

1. **Copy backend environment config:**
   ```powershell
   Copy-Item backend\.env.example backend\.env
   ```
2. **Start local PostgreSQL 17 (embedded Postgres — no Docker required):**
   ```powershell
   npm run dev:db
   ```
   *(Or use Docker: `docker compose -f backend/docker-compose.yml up -d`)*
3. **Run migrations, initialize `pg-boss` queues, and seed synthetic data:**
   ```powershell
   npm run migrate:up
   npm --prefix backend run pgboss:init
   npm run seed
   ```
4. **Start Backend API (`:4000`) and Frontend (`:5173`) together:**
   ```powershell
   npm run dev
   ```
   Open **http://localhost:5173**. To enable the one-click **Try the demo** buttons locally, set `APP_ENV=demo` in `backend/.env` and `VITE_APP_ENV=demo` in `frontend/.env.local`.

---

## Command Reference

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts Express API (`:4000`) and Vite dev server (`:5173`) together |
| `npm run dev:db` | Starts embedded PostgreSQL 17 locally on port `5432` |
| `npm run migrate:up` / `migrate:down` | Runs `node-pg-migrate` migrations |
| `npm run seed` | Runs idempotent synthetic demo seed (blocked in `APP_ENV=production`) |
| `npm run bootstrap:admin` | Creates initial production admin from env vars (forces password change + MFA) |
| `npm run typecheck` | Typechecks both `backend` and `frontend` workspaces |
| `npm run build` | Builds `backend` (`dist/`) and `frontend` (`dist/`) |
| `npm run test:unit` | Runs backend + frontend Vitest suites with coverage |
| `npm run test:e2e` | Runs Playwright E2E suite against embedded Postgres 17 |
| `npm run test:a11y` | Runs Playwright + axe-core WCAG 2.1 AA checks (desktop & 375px) |
| `npm run test:load` | Runs `autocannon` concurrent booking + read load tests |
| `npm run test:perf` | Runs mobile-throttled Web Vitals & bundle-size audit |
| `npm run test:all` | Runs typecheck, build, unit, load, E2E, and accessibility suites |
| `npm run db:restore-drill` | Rehearses backup, restore into scratch DB, and trigger/constraint checks |
| `npm run db:benchmark` | Runs `EXPLAIN ANALYZE` benchmarks on a 50k-row synthetic dataset |
| `npm run security:secrets` | Scans the repository for leaked secrets and validates `.env` hygiene |
| `npm run smoke:test -- --url <baseUrl> --env staging` | Post-deploy check for `/health`, `/ready`, security headers, and `/api/doctors` |

---

## Deployment Notes (`Vercel` + `Render` + `Neon`)

- **`frontend/vercel.json`:** Proxies `/api/:path*`, `/health`, and `/ready` to `https://helicare-api-demo.onrender.com`, serves immutable caching on `/assets/*`, and sets strict CSP + `Permissions-Policy` allowing `https://*.daily.co` camera/mic frames.
- **`render.yaml`:** Blueprint for a **paid always-on clinic deployment** (`starter` web service, `basic-256mb` Postgres 17, `preDeployCommand` running migrations + `pg-boss` init, `healthCheckPath: /health`, `npm ci --include=dev && npm run build`). For a `$0` portfolio demo, configure Render Free + Neon Free manually with `APP_ENV=demo`, `ENABLE_REMINDER_WORKER=false`, and `backend/scripts/setup-least-privilege-role.sql` reserved for production.
