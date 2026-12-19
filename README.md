# Heli Care — Telehealth & Clinic Operations Platform

**Live Demo:** https://helicare-demo.vercel.app

A full-stack telehealth and outpatient clinic management platform built with three genuinely distinct portals (**Patient**, **Doctor**, and **Admin**), private unrecorded WebRTC video consultations via **LiveKit Cloud**, database-enforced double-booking prevention, immutable versioned prescriptions, TOTP MFA, and DPDP-oriented privacy workflows.

> [!IMPORTANT]
> **Synthetic Showcase Only:** All pre-seeded profiles, schedules, prescriptions, records, and audit entries use synthetic `.example` data. Do **not** enter real patient or clinical information.

---

## Try the Live Demo

Open **https://helicare-demo.vercel.app** and click any button under **Try the demo** for one-click access (no password required in `APP_ENV=demo`), or sign in at `/login` with the seeded synthetic credentials below (shared demo password: **`DemoPass!2026`**):

| Role | Email | Portal Design & Key Capabilities |
| :--- | :--- | :--- |
| **Patient** | `aarav.patel@patient.example` | Clean top-nav portal: overview KPIs, doctor search & IST slot picker, booking/cancel/reschedule (2-hour rule), print-friendly prescriptions, health records, privacy consents & data-rights requests |
| **Doctor** | `dr.ananya@clinic.example` | Pine-rail clinician workbench: schedule & queue, availability/time-off editor, draft → issued → linked correction prescriptions, clinical notes & vitals, LiveKit split-view video calls |
| **Admin** | `ops.admin@clinic.example` | Operations console: zero-filled analytics charts + accessible tables, doctor onboarding invites & verification, appointments monitor, immutable audit logs, data-rights queue, security/MFA controls, **System Health** |

### Testing Live Video Calls (Patient + Doctor Simultaneously)

Normal tabs inside the same browser window share the same `HttpOnly` refresh cookie (`hc_refresh`), so signing in as Doctor in Tab 2 overwrites the Patient session from Tab 1. To test both sides of a **LiveKit** video call at the same time:

- **Recommended (real audio/video, no echo):** Open **Patient** on your laptop and **Doctor** on your phone.
- **Same laptop only:** Open **Patient** in a regular browser window and **Doctor** in an **Incognito / InPrivate** window (or a second browser such as Firefox/Edge). If your OS locks the webcam to one window, toggle camera off on one side or use two devices for two-way camera video.
- **Checklist:** Join inside the appointment window (**10 minutes before** start through end + 30 min grace), accept **video consultation consent** on the Patient side, and start the visit from the Doctor portal to admit the Patient from the waiting room.

---

## Live Demo Notes (`$0` Stack)

The live demo runs on free-tier hosting (`APP_ENV=demo`) with intentional guardrails:
- **Cold starts:** Render Free sleeps after ~15 minutes of inactivity; the first request after idle may take ~30–50 seconds to wake up.
- **Background workers off:** `ENABLE_REMINDER_WORKER=false` disables `pg-boss` polling so Neon PostgreSQL stays within its monthly free compute allowance (reminder sweeps, retention jobs, and nightly demo resets run automatically when enabled on an always-on host).
- **Email & uploads:** `EMAIL_PROVIDER=console` prevents sending real mail to synthetic `.example` addresses, and `MALWARE_SCANNER=blocked` refuses unscanned file uploads fail-closed.

---

## Architecture

```mermaid
flowchart LR
  Browser["Browser (React 19 + TS + Vite)"] -->|Same-origin HTTPS| Vercel["Vercel Hobby\n/api/*, /health, /ready rewrite"]
  Vercel -->|Proxy + HttpOnly cookies| Render["Render Web Service\nExpress + TypeScript + Zod"]
  Render -->|Pooled TLS| Neon["Neon PostgreSQL 17\n(Singapore ap-southeast-1)"]
  Render -.->|Private non-recorded rooms| LiveKit["LiveKit Cloud WebRTC\n(India South / Hyderabad)"]
```

- **Same-site refresh cookies:** Both local development (`frontend/vite.config.ts`) and production (`frontend/vercel.json`) proxy `/api/:path*`, `/health`, and `/ready` through the frontend origin so rotating `HttpOnly`, `Secure`, `SameSite=Lax` refresh cookies work reliably in Safari alongside `X-CSRF-Check` and Origin validation.
- **Visual design:** Light-first warm Swiss Clinical Editorial system (`#FAF8F4` limestone canvas, `#FFFFFF` cards with `#E2DDD3` hairline borders, `#0F5C4D` clinical pine, `#A64428` terracotta accent, self-hosted `Instrument Serif`, `Plus Jakarta Sans`, and `JetBrains Mono`) — intentionally free of generic dark-mode SaaS or blue gradient defaults.
- **Restrained motion:** GSAP + ScrollTrigger + Lenis run strictly on the public landing page (route-split lazy chunk); portals use CSS-only transitions; full `prefers-reduced-motion` support throughout.

### Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 6, Tailwind CSS 3, TanStack Query, React Hook Form, Zod, GSAP + ScrollTrigger, Lenis, Lucide React |
| **Backend** | Node.js, Express 4, TypeScript, Zod, Argon2id, JWT, Pino, Helmet, Multer, `@aws-sdk/client-s3` |
| **Database & Jobs** | PostgreSQL 17 (`btree_gist`, `pg_trgm`), `node-pg-migrate`, `pg-boss` v12 |
| **Video** | LiveKit Cloud (`livekit-client` WebRTC; swappable `VideoProvider` interface with LiveKit, Daily.co, and local Fake adapters) |
| **Testing & Quality** | Vitest, Supertest, Testing Library, Playwright, `axe-core`, `autocannon`, GitHub Actions, CodeQL, Dependabot |
| **Demo Hosting** | Vercel Hobby (frontend + rewrite proxy), Render Free (API, Singapore), Neon Free (PostgreSQL 17, Singapore), LiveKit Cloud Build Free |

---

## Security, Privacy & Reliability Engineering

- **Zero double-booking at the database level:** PostgreSQL `btree_gist` exclusion constraints over active `tstzrange` intervals for both doctors and patients (`409 Conflict` with refreshed open slots).
- **Append-only audit trail:** `BEFORE UPDATE OR DELETE` trigger on `audit_logs` raising SQLSTATE `42501`; zero clinical text, passwords, or tokens written to logs or Sentry (`beforeSend` scrubbing + pseudonymous SHA-256 user IDs).
- **Immutable versioned prescriptions:** Draft → issued prescriptions lock via database triggers; amendments chain forward through `supersedes_id`.
- **Auth & MFA hardening:** Short-lived in-memory access tokens; rotating `HttpOnly` refresh families with reuse detection; Argon2id hashing; progressive login lockout; mandatory TOTP MFA with replay protection and versioned encryption (`MFA_ENCRYPTION_KEY_VERSION`) for doctors and admins; least-privilege `helicare_app` PostgreSQL role for production.
- **Privacy & telehealth controls:** Versioned DPDP and video-consultation consents (blocking calls when withdrawn), machine-readable JSON data exports (re-auth required), correction and erasure workflows, configurable retention policies, and private LiveKit rooms with recording and transcription explicitly disabled.
- **Shared rate limiting without Redis:** `PostgresRateLimitStore` with periodic expired-row pruning, separating strict password auth (`5/15m` in demo) from demo role switching (`30/15m`), uploads, and global video-join cost guards.
- **Production adapters ready:** `S3`/`R2` storage adapter, `Resend` email adapter (strictly zero-PHI messages), fail-closed malware-scanner gate (`MALWARE_SCANNER=blocked` when unconfigured), and startup checks refusing default secrets or demo flags when `APP_ENV=production`.

---

## Verification & Benchmarks

Verified across GitHub Actions CI (PostgreSQL 17 + CodeQL) and local suites:

| Suite / Check | Result |
| :--- | :--- |
| **Backend integration & security** (`vitest` + `supertest`) | **11/11 files, 72/72 tests passed** — route-by-role-by-ownership matrix, GiST exclusion constraints, immutable audit/Rx triggers, TOTP replay & key rotation, consent gating, log/Sentry canary scrubbing, demo isolation |
| **Frontend unit & component** (`vitest` + Testing Library) | **4/4 files, 16/16 tests passed** — single-flight refresh, slot picker, IST formatting, form validation, empty/error states |
| **E2E & Accessibility** (`Playwright` + `axe-core`) | End-to-end specs for all 3 roles, racing slot booking, cancel/reschedule 2-hour rule, MFA login, fake-device video calls, consent/export flows, keyboard navigation, and zero serious/critical WCAG 2.1 AA violations on live landing (`1440px` & `375px`) |
| **Concurrency load test** (`autocannon`) | 50 simultaneous booking requests on 1 slot → **1 created**, **49 × `409 Conflict`**, **0 errors** |
| **Backup & restore drill** (PostgreSQL 17) | 22 tables backed up (`242 ms`), restored into scratch DB (`1,227 ms`), rollback rehearsed; triggers and GiST constraints verified intact |
| **50k-row query indexes** | Admin appointments monitor **`9.77 ms → 0.25 ms`**, notifications **`10.33 ms → 0.12 ms`**, 30-day analytics **`29.95 ms → 13.55 ms`** |
| **Landing mobile Web Vitals** (`scripts/perf-audit.mjs`, 1.6 Mbps / 4× CPU) | `FCP`/`LCP` **`2,180 ms`**, `CLS` **`0.0005`**, `index` **`102.85 kB` gzip**, `TBT` **`357 ms`** *(simulated 4× CPU throttle; `lighthouserc.json` budget config included)* |

---

## Repository Structure

```text
.
├── .github/workflows/       # ci.yml (Postgres 17, E2E, a11y, audit), codeql.yml, on-demand.yml
├── backend/
│   ├── migrations/          # 9 forward/down node-pg-migrate SQL migrations (btree_gist, triggers, indexes)
│   ├── scripts/             # bootstrap-admin, setup-pgboss, least-privilege role SQL, restore-drill, benchmark
│   ├── seeds/               # Idempotent synthetic seed (refuses APP_ENV=production)
│   ├── src/                 # config, controllers, db, jobs, lib, middleware, routes, services
│   ├── tests/               # 11 Vitest + Supertest integration & security suites
│   └── docker-compose.yml   # Optional local PostgreSQL 17 container
├── frontend/
│   ├── public/              # favicon.svg, robots.txt
│   ├── src/                 # app, components, features (patient/doctor/admin/video/auth/legal), lib, pages, styles
│   ├── index.html           # Self-hosted font app shell, theme-color, Open Graph & Twitter tags
│   └── vercel.json          # /api, /health, /ready same-origin rewrite + CSP & Permissions-Policy
├── e2e/                     # Playwright E2E, video, MFA, motion & axe-core accessibility specs
├── scripts/                 # dev.mjs, load-test, perf-audit, smoke-test, secret-scan, backup/restore (ps1/sh)
├── CHANGELOG.md             # Release history (v0.4.0 – v1.0.0)
├── lighthouserc.json        # On-demand Lighthouse CI budget configuration
├── playwright.config.ts     # Playwright test runner config (auto-starts embedded Postgres 17)
└── render.yaml              # Render Blueprint for an always-on paid clinic deployment
```

---

## Local Development

### Windows PowerShell

1. **Copy backend environment config:**
   ```powershell
   Copy-Item backend\.env.example backend\.env
   ```
2. **Start local PostgreSQL 17** (embedded Postgres — no Docker needed):
   ```powershell
   npm run dev:db
   ```
   *(Or with Docker: `docker compose -f backend/docker-compose.yml up -d`)*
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

### macOS / Linux

Replace step 1 with `cp backend/.env.example backend/.env`; all `npm run ...` commands are identical.

---

## Command Reference

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts Express API (`:4000`) and Vite dev server (`:5173`) together |
| `npm run dev:db` | Starts embedded PostgreSQL 17 locally on port `5432` |
| `npm run migrate:up` / `migrate:down` | Runs `node-pg-migrate` migrations up or down |
| `npm run seed` | Runs idempotent synthetic demo seed (blocked in `APP_ENV=production`) |
| `npm run bootstrap:admin` | Creates initial production admin from env vars (forces password change + MFA) |
| `npm run typecheck` | Typechecks both `backend` and `frontend` workspaces |
| `npm run build` | Builds `backend` (`dist/`) and `frontend` (`dist/`) |
| `npm run test:backend` | Runs backend Vitest + Supertest suite |
| `npm run test:unit` | Runs backend + frontend Vitest suites with coverage |
| `npm run test:e2e` | Runs Playwright E2E suite against embedded PostgreSQL 17 |
| `npm run test:a11y` | Runs Playwright + `axe-core` WCAG 2.1 AA checks (desktop & 375px) |
| `npm run test:load` | Runs `autocannon` concurrent booking + read load tests |
| `npm run test:perf` | Runs mobile-throttled Web Vitals & bundle-size audit |
| `npm run test:all` | Runs typecheck, build, unit, load, E2E, and accessibility suites |
| `npm run db:restore-drill` | Rehearses backup, restore into scratch DB, and trigger/constraint checks |
| `npm run db:benchmark` | Runs `EXPLAIN ANALYZE` benchmarks on a 50k-row synthetic dataset |
| `npm run security:secrets` | Scans the repository for leaked secrets and validates `.env` hygiene |
| `npm run smoke:test -- --url <baseUrl> --env staging` | Post-deploy check for `/health`, `/ready`, security headers, and `/api/doctors` |

---

## Environments & Deployment

Heli Care supports four explicit environments via `APP_ENV`: `local`, `demo`, `staging`, and `production`.

- **`frontend/vercel.json`:** Proxies `/api/:path*`, `/health`, and `/ready` to `https://helicare-api-demo.onrender.com`, serves immutable caching on `/assets/*`, enforces `no-cache, no-store, must-revalidate` on `/index.html`, and applies strict CSP + `Permissions-Policy` allowing LiveKit Cloud (`*.livekit.cloud` / `*.turn.livekit.cloud`) and Daily media origins.
- **`render.yaml`:** Blueprint for an **always-on clinic deployment** (`starter` web service, `basic-256mb` PostgreSQL 17, `preDeployCommand` running migrations + `pg-boss` init, `healthCheckPath: /health`, `npm ci --include=dev && npm run build`).
- **Production checklist:** Provision a dedicated domain with verified DNS (`SPF`/`DKIM`/`DMARC`) for Resend, S3/R2 private bucket + malware scanner (`MALWARE_SCANNER=blocked` until configured), run `backend/scripts/setup-least-privilege-role.sql` for `helicare_app`, run `npm run bootstrap:admin`, enable `ENABLE_REMINDER_WORKER=true`, and use independent scheduled backups (`scripts/backup-db.{ps1,sh}`).

---

## Disclaimer

> [!NOTE]
> This repository is an engineering showcase and template architecture using synthetic `.example` data. Legal pages contain placeholder clinic and grievance-officer text subject to counsel review. Security, audit, consent, and retention features are engineering safeguards only — they do **not** constitute legal advice or regulatory compliance certification (e.g., India's DPDP Act or Telemedicine Practice Guidelines).
