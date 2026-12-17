import crypto from 'node:crypto';
import { scrubSensitiveString } from './logger.js';

export interface ParsedSentryDsn {
  endpoint: string;
  authHeader: string;
  host: string;
  projectId: string;
}

export interface SentryEventPayload {
  event_id: string;
  timestamp: string;
  platform: 'node';
  level: 'error' | 'warning' | 'info';
  environment: string;
  release: string;
  logger: string;
  exception?: {
    values: Array<{
      type: string;
      value: string;
    }>;
  };
  tags?: Record<string, string>;
  user?: {
    id: string;
  };
  request?: {
    method?: string;
    url?: string;
    data?: unknown;
    cookies?: unknown;
    headers?: unknown;
    query_string?: unknown;
  };
  extra?: Record<string, unknown>;
  breadcrumbs?: unknown;
}

const FORBIDDEN_SENTRY_KEYS = new Set([
  'data',
  'body',
  'cookies',
  'cookie',
  'headers',
  'authorization',
  'set-cookie',
  'query_string',
  'breadcrumbs',
  'replay',
  'email',
  'phone',
  'username',
  'ip_address',
  'ipaddress',
  'password',
  'newpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'clinicalnotes',
  'clinical_notes',
  'diagnosis',
  'allergies',
  'emergencycontact',
  'emergency_contact',
  'medicationname',
  'dosage',
  'fullname',
  'patientname',
]);

export function parseSentryDsn(dsn: string): ParsedSentryDsn | null {
  try {
    const u = new URL(dsn);
    const publicKey = u.username;
    const parts = u.pathname.split('/').filter(Boolean);
    const projectId = parts[parts.length - 1];
    if (!publicKey || !projectId) return null;
    const basePrefix = parts.length > 1 ? `/${parts.slice(0, -1).join('/')}` : '';
    const endpoint = `${u.protocol}//${u.host}${basePrefix}/api/${projectId}/store/`;
    const authHeader = `Sentry sentry_version=7, sentry_client=helicare-node/1.0, sentry_key=${publicKey}`;
    return {
      endpoint,
      authHeader,
      host: u.host,
      projectId,
    };
  } catch {
    return null;
  }
}

export function pseudonymizeUserId(userId: string): string {
  return `usr_${crypto.createHash('sha256').update(userId).digest('hex').slice(0, 16)}`;
}

function scrubAny(val: unknown, seen = new WeakSet<object>(), depth = 0): unknown {
  if (typeof val === 'string') {
    return scrubSensitiveString(val);
  }
  if (val === null || typeof val !== 'object') {
    return val;
  }
  if (seen.has(val)) {
    return '[Circular]';
  }
  if (depth > 8) {
    return '[MaxDepth]';
  }
  seen.add(val);

  if (Array.isArray(val)) {
    return val.map((item) => scrubAny(item, seen, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(val as Record<string, unknown>)) {
    if (FORBIDDEN_SENTRY_KEYS.has(key.toLowerCase())) {
      continue;
    }
    out[key] = scrubAny(entry, seen, depth + 1);
  }
  return out;
}

/**
 * Mandatory Sentry `beforeSend` privacy filter:
 * - Strips request bodies, cookies, headers, query strings, breadcrumbs, replay data
 * - Strips emails, JWT/Bearer tokens, and clinical fields recursively
 * - Keeps only pseudonymous user IDs (SHA-256 prefix)
 */
export function scrubSentryEvent(event: SentryEventPayload): SentryEventPayload {
  const cleaned: SentryEventPayload = {
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: 'node',
    level: event.level,
    environment: event.environment,
    release: event.release,
    logger: event.logger,
  };

  if (event.exception?.values?.length) {
    cleaned.exception = {
      values: event.exception.values.map((v) => ({
        type: scrubSensitiveString(v.type).slice(0, 120),
        value: scrubSensitiveString(v.value).slice(0, 400),
      })),
    };
  }

  if (event.tags) {
    cleaned.tags = scrubAny(event.tags) as Record<string, string>;
  }

  if (event.user?.id) {
    cleaned.user = {
      id: event.user.id.startsWith('usr_') ? event.user.id : pseudonymizeUserId(event.user.id),
    };
  }

  if (event.request) {
    const safePath = event.request.url
      ? scrubSensitiveString(event.request.url.split('?')[0] ?? '')
      : undefined;
    cleaned.request = {
      ...(event.request.method ? { method: event.request.method } : {}),
      ...(safePath ? { url: safePath } : {}),
    };
  }

  if (event.extra) {
    const scrubbedExtra = scrubAny(event.extra) as Record<string, unknown>;
    if (Object.keys(scrubbedExtra).length > 0) {
      cleaned.extra = scrubbedExtra;
    }
  }

  return cleaned;
}

export interface ErrorTracker {
  readonly enabled: boolean;
  readonly dsnHost?: string;
  captureException(
    err: unknown,
    context?: {
      requestId?: string;
      method?: string;
      path?: string;
      statusCode?: number;
      userId?: string;
      userRole?: string;
      extra?: Record<string, unknown>;
    },
  ): Promise<SentryEventPayload | null>;
}

export function createErrorTracker(options: {
  dsn?: string;
  environment: string;
  release: string;
  beforeSend?: (event: SentryEventPayload) => SentryEventPayload | null;
  fetchFn?: typeof fetch;
}): ErrorTracker {
  const parsed = options.dsn ? parseSentryDsn(options.dsn) : null;
  if (!parsed) {
    return {
      enabled: false,
      async captureException() {
        return null;
      },
    };
  }

  const fetchImpl = options.fetchFn ?? fetch;

  return {
    enabled: true,
    dsnHost: parsed.host,
    async captureException(err, context = {}) {
      const errorObj = err instanceof Error ? err : new Error(String(err));
      const rawEvent: SentryEventPayload = {
        event_id: crypto.randomUUID().replace(/-/g, ''),
        timestamp: new Date().toISOString(),
        platform: 'node',
        level: (context.statusCode ?? 500) >= 500 ? 'error' : 'warning',
        environment: options.environment,
        release: options.release,
        logger: 'helicare-backend',
        exception: {
          values: [
            {
              type: errorObj.name || 'Error',
              value: errorObj.message || 'Unhandled server error',
            },
          ],
        },
        tags: {
          ...(context.requestId ? { requestId: context.requestId } : {}),
          ...(context.statusCode ? { statusCode: String(context.statusCode) } : {}),
          ...(context.userRole ? { role: context.userRole } : {}),
        },
        ...(context.userId ? { user: { id: pseudonymizeUserId(context.userId) } } : {}),
        ...(context.path || context.method
          ? {
              request: {
                method: context.method,
                url: context.path,
              },
            }
          : {}),
        ...(context.extra ? { extra: context.extra } : {}),
      };

      let filtered: SentryEventPayload | null = scrubSentryEvent(rawEvent);
      if (options.beforeSend && filtered) {
        filtered = options.beforeSend(filtered);
        if (filtered) {
          filtered = scrubSentryEvent(filtered);
        }
      }
      if (!filtered) return null;

      await fetchImpl(parsed.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Sentry-Auth': parsed.authHeader,
        },
        body: JSON.stringify(filtered),
      }).catch(() => {});

      return filtered;
    },
  };
}
