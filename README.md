# Heli Care — Telehealth & Clinic Management Platform

> **Synthetic Showcase Only:** All pre-seeded profiles, schedules, prescriptions, and clinical records use synthetic `.example` data. Do not enter real patient data.

---

## Local Development (Windows PowerShell)

1. **Copy backend environment config** (if not already present):
   ```powershell
   Copy-Item backend\.env.example backend\.env
   ```

2. **Start local Postgres (embedded Postgres 17 or Docker)** in Terminal 1:
   ```powershell
   npm run dev:db
   ```
   *(Or use Docker: `docker compose -f backend/docker-compose.yml up -d`)*

3. **Run database migrations and synthetic seed** (first-time setup):
   ```powershell
   npm run migrate:up
   npm run seed
   ```

4. **Start both Backend API (`:4000`) and Frontend (`:5173`) with one command**:
   ```powershell
   npm run dev
   ```
   Open **http://localhost:5173**. Vite proxies `/api/*` and `/health` to `http://localhost:4000` (`frontend/vite.config.ts`) so `HttpOnly` refresh cookies remain strictly same-origin.

---

## Workspace Commands

- `npm run dev` — Starts Express API and Vite React dev server together (`scripts/dev.mjs`)
- `npm run dev:db` — Starts local embedded PostgreSQL 17 on port `5432`
- `npm run migrate:up` / `npm run migrate:down` — Runs `node-pg-migrate` migrations
- `npm run seed` — Runs idempotent synthetic data seed
- `npm run typecheck` — Typechecks both `backend` and `frontend`
- `npm run build` — Compiles both `backend` and `frontend`
- `npm run test:backend` — Runs full backend Vitest + Supertest integration suite

---

## Production Proxy & Cookie Strategy (`Vercel` + `Render`)

- **Development:** `frontend/vite.config.ts` proxies `/api` to `http://localhost:4000`, keeping `hc_refresh` cookies first-party (`SameSite=Lax`, `Path=/api/auth`).
- **Production:** `frontend/vercel.json` defines the `/api/:path*` rewrite alongside the SPA fallback `/(.*) -> /index.html`. Replace `https://REPLACE_WITH_API_ORIGIN` with the live Express API origin (or configure custom subdomains such as `app.<domain>` + `api.<domain>` with `COOKIE_DOMAIN`).
