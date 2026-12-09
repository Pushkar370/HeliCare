# Heli Care Backend (Phase 2)

Node.js + Express + TypeScript + PostgreSQL API core with `node-pg-migrate`, Argon2id password hashing, rotating `HttpOnly` refresh cookies with reuse detection, CSRF header + Origin/Referer protection, RBAC, and append-only `audit_logs`.

## PostgreSQL Setup on Windows (PowerShell)

Neither Docker nor system PostgreSQL is pre-installed on this machine, so three clean paths are supported:

### Option A (Zero-Install Local Postgres via `embedded-postgres` — Chosen for local dev & automated tests)
1. Copy the environment file:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Start the local PostgreSQL 16/19 binary in one PowerShell terminal:
   ```powershell
   npm run db:local
   ```
3. In a second PowerShell terminal, run migrations, seed synthetic data, and start the API:
   ```powershell
   npm run migrate:up
   npm run seed
   npm run dev
   ```

### Option B (Standard Windows Local PostgreSQL 16+)
1. Install PostgreSQL for Windows from https://www.postgresql.org/download/windows/ and create database `helicare`.
2. Set `DATABASE_URL` in `.env`, then run `npm run migrate:up`, `npm run seed`, and `npm run dev`.

### Option C (Free Cloud Dev DB — Neon, or Docker if installed)
- **Neon:** Paste your Neon `DATABASE_URL` into `.env` (`?sslmode=require`) and run `npm run migrate:up` and `npm run seed`.
- **Docker (if installed later):** `docker compose up -d`

## Automated Tests

```powershell
npm test
```

Vitest boots an isolated temporary `embedded-postgres` instance automatically (no external DB needed) and tests migrations up/down, `btree_gist` appointment overlap constraints, append-only `audit_logs`, auth + refresh reuse detection, CSRF header checks, RBAC, and patient ownership enforcement.
