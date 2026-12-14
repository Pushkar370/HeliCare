import type { RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';

/**
 * NOTE ON DEPLOYMENT TOPOLOGY:
 * Express-rate-limit stores counters in process memory. In a multi-instance production cluster,
 * swap `store` to a shared Redis store (`rate-limit-redis`) or enforce rate limits at the edge WAF
 * so limits aggregate across replicas.
 */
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
 * Enforces BOTH a per-IP limit and (when email is in the JSON body) a per-account normalized key limit
 * so brute-force / stuffing attacks fail whether rotating IPs or rotating emails.
 */
export function createLoginRateLimiter(windowMs: number, max: number): RequestHandler {
  const byIp = rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: buildRateLimitMessage('Too many authentication attempts. Please try again later.'),
  });

  const byAccount = rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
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

export function createPublicReadRateLimiter(windowMs: number, max: number): RequestHandler {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: buildRateLimitMessage('Too many requests. Please slow down and try again shortly.'),
  });
}

export function createUserActionRateLimiter(
  windowMs: number,
  max: number,
  scope: string,
): RequestHandler {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => {
      if (req.user?.id) {
        return `${scope}:u:${req.user.id}`;
      }
      return `${scope}:ip:${req.ip ?? 'unknown'}`;
    },
    message: buildRateLimitMessage('Action rate limit exceeded. Please wait briefly before retrying.'),
  });
}
