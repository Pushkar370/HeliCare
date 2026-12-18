import type { RequestHandler } from 'express';
import rateLimit, { ClientRateLimitInfo, Options, Store } from 'express-rate-limit';
import type { Pool } from 'pg';

function buildRateLimitMessage(message: string) {
  return {
    error: {
      code: 'RATE_LIMITED',
      message,
      details: [],
    },
  };
}

/**
 * Shared PostgreSQL-backed rate limit store so limits aggregate across multiple API instances
 * without requiring Redis. Falls back safely only when `RATE_LIMIT_STORE=memory` is chosen locally.
 */
export class PostgresRateLimitStore implements Store {
  public localKeys = false;
  public windowMs = 60_000;
  public readonly prefix: string;
  private readonly pool: Pool;

  constructor(pool: Pool, prefix = 'rl') {
    this.pool = pool;
    this.prefix = prefix;
  }

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  private scopedKey(key: string): string {
    return `${this.prefix}:${key}`;
  }

  async get(key: string): Promise<ClientRateLimitInfo | undefined> {
    const res = await this.pool.query<{ hits: number; reset_at: Date }>(
      `SELECT hits, reset_at FROM rate_limit_buckets
       WHERE key = $1 AND reset_at > now()`,
      [this.scopedKey(key)],
    );
    const row = res.rows[0];
    if (!row) return undefined;
    return {
      totalHits: row.hits,
      resetTime: new Date(row.reset_at),
    };
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const nextReset = new Date(Date.now() + this.windowMs).toISOString();
    const res = await this.pool.query<{ hits: number; reset_at: Date }>(
      `INSERT INTO rate_limit_buckets (key, hits, reset_at)
       VALUES ($1, 1, $2::timestamptz)
       ON CONFLICT (key) DO UPDATE SET
         hits = CASE
           WHEN rate_limit_buckets.reset_at <= now() THEN 1
           ELSE rate_limit_buckets.hits + 1
         END,
         reset_at = CASE
           WHEN rate_limit_buckets.reset_at <= now() THEN EXCLUDED.reset_at
           ELSE rate_limit_buckets.reset_at
         END
       RETURNING hits, reset_at`,
      [this.scopedKey(key), nextReset],
    );
    // Periodically prune expired rate limit buckets (~2% of writes) using idx_rate_limit_buckets_reset_at
    if (Math.random() < 0.02) {
      void this.cleanupExpired().catch(() => {});
    }
    const row = res.rows[0];
    return {
      totalHits: row.hits,
      resetTime: new Date(row.reset_at),
    };
  }

  async cleanupExpired(): Promise<number> {
    const del = await this.pool.query('DELETE FROM rate_limit_buckets WHERE reset_at <= now()');
    return del.rowCount ?? 0;
  }

  async decrement(key: string): Promise<void> {
    await this.pool.query(
      `UPDATE rate_limit_buckets
       SET hits = GREATEST(0, hits - 1)
       WHERE key = $1 AND reset_at > now()`,
      [this.scopedKey(key)],
    );
  }

  async resetKey(key: string): Promise<void> {
    await this.pool.query('DELETE FROM rate_limit_buckets WHERE key = $1', [this.scopedKey(key)]);
  }
}

export interface RateLimitStoreConfig {
  pool?: Pool;
  usePostgres?: boolean;
}

function makeStore(config: RateLimitStoreConfig | undefined, prefix: string): Store | undefined {
  if (config?.usePostgres && config.pool) {
    return new PostgresRateLimitStore(config.pool, prefix);
  }
  return undefined;
}

/**
 * Enforces BOTH a per-IP limit and (when email is in the JSON body) a per-account normalized key limit
 * so brute-force / stuffing attacks fail whether rotating IPs or rotating emails.
 */
export function createLoginRateLimiter(
  windowMs: number,
  max: number,
  storeConfig?: RateLimitStoreConfig,
): RequestHandler {
  const byIp = rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    store: makeStore(storeConfig, 'login-ip'),
    message: buildRateLimitMessage('Too many authentication attempts. Please try again later.'),
  });

  const byAccount = rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    store: makeStore(storeConfig, 'login-acct'),
    keyGenerator: (req) => {
      const rawEmail =
        req.body && typeof req.body === 'object' && typeof (req.body as { email?: unknown }).email === 'string'
          ? (req.body as { email: string }).email.trim().toLowerCase()
          : '';
      const safeIp = req.ip ?? 'unknown';
      return rawEmail ? `acct:${rawEmail}` : `ip:${safeIp}`;
    },
    message: buildRateLimitMessage('Too many authentication attempts. Please try again later.'),
  });

  return (req, res, next) => {
    byIp(req, res, (err) => {
      if (err || res.headersSent) return err ? next(err) : undefined;
      byAccount(req, res, next);
    });
  };
}

export function createDemoLoginRateLimiter(
  windowMs: number,
  max: number,
  storeConfig?: RateLimitStoreConfig,
): RequestHandler {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    store: makeStore(storeConfig, 'demo-login'),
    message: buildRateLimitMessage('Too many demo login switches. Please try again in a few minutes.'),
  });
}

export function createPublicReadRateLimiter(
  windowMs: number,
  max: number,
  storeConfig?: RateLimitStoreConfig,
): RequestHandler {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    store: makeStore(storeConfig, 'public'),
    message: buildRateLimitMessage('Too many requests. Please slow down and try again shortly.'),
  });
}

export function createUserActionRateLimiter(
  windowMs: number,
  max: number,
  scope: string,
  storeConfig?: RateLimitStoreConfig,
): RequestHandler {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    store: makeStore(storeConfig, scope),
    keyGenerator: (req) => {
      if (req.user?.id) {
        return `${scope}:u:${req.user.id}`;
      }
      return `${scope}:ip:${req.ip ?? 'unknown'}`;
    },
    message: buildRateLimitMessage('Action rate limit exceeded. Please wait briefly before retrying.'),
  });
}

/**
 * Global cost-guard rate limiter shared across all users (e.g., video room creation quota protection).
 */
export function createGlobalActionRateLimiter(
  windowMs: number,
  max: number,
  scope: string,
  storeConfig?: RateLimitStoreConfig,
): RequestHandler {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    store: makeStore(storeConfig, `${scope}-global`),
    keyGenerator: () => `global:${scope}`,
    message: buildRateLimitMessage('Service capacity guard reached temporarily. Please try again shortly.'),
  });
}
