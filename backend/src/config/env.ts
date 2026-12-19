import 'dotenv/config';
import path from 'node:path';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_ENV: z.enum(['local', 'demo', 'staging', 'production']).default('local'),
  PORT: z.coerce.number().int().positive().default(4000),
  APP_BUILD_VERSION: z.string().default('1.0.0'),
  APP_GIT_SHA: z.string().optional(),
  RENDER_GIT_COMMIT: z.string().optional(),
  DEMO_RESET_CRON: z.string().default('30 20 * * *'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DIRECT_DATABASE_URL: z.string().optional(),
  DATABASE_SSL: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173,http://127.0.0.1:5173')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  CSP_CONNECT_EXTRA: z
    .string()
    .optional()
    .transform((v) =>
      v
        ? v
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [],
    ),
  CSP_FRAME_EXTRA: z
    .string()
    .optional()
    .transform((v) =>
      v
        ? v
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [],
    ),
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters long'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  COOKIE_DOMAIN: z.string().optional(),
  DEMO_MODE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  RATE_LIMIT_STORE: z.enum(['memory', 'postgres']).default('memory'),
  LOGIN_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  LOGIN_LOCKOUT_THRESHOLD: z.coerce.number().int().min(3).max(20).default(5),
  LOGIN_LOCKOUT_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  UPLOAD_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  VIDEO_JOIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
  VIDEO_JOIN_GLOBAL_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(200),
  EMAIL_SEND_USER_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  EMAIL_SEND_GLOBAL_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  PUBLIC_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
  PUBLIC_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(60),
  SENTRY_DSN: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  SENTRY_REGION: z.string().default('us'),
  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  UPLOAD_DIR: z.string().default(path.resolve(process.cwd(), '.uploads')),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default('auto'),
  S3_ENDPOINT: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  MALWARE_SCANNER: z.enum(['noop', 'blocked', 'allow_unscanned']).default('noop'),
  FILE_SIGNING_SECRET: z
    .string()
    .min(16)
    .default('dev-file-signing-secret-change-me'),
  MFA_ENCRYPTION_KEY: z
    .string()
    .min(32, 'MFA_ENCRYPTION_KEY must be at least 32 characters long')
    .default('dev-mfa-encryption-key-change-in-production-32b'),
  MFA_ENCRYPTION_KEY_VERSION: z.string().regex(/^[a-zA-Z0-9_-]{1,16}$/).default('v1'),
  MFA_ENCRYPTION_PREVIOUS_KEYS: z.string().optional(),
  MFA_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(5 * 1024 * 1024),
  RETENTION_AUDIT_LOGS_DAYS: z.coerce.number().int().min(30).max(3650).default(2555),
  RETENTION_NOTIFICATIONS_DAYS: z.coerce.number().int().min(7).max(730).default(90),
  RETENTION_EXPIRED_TOKENS_DAYS: z.coerce.number().int().min(1).max(365).default(7),
  RETENTION_VIDEO_ROOMS_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  RETENTION_DATA_EXPORTS_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  RETENTION_CLINICAL_ANONYMIZATION_DAYS: z.coerce.number().int().min(30).max(3650).default(2555),
  CLINIC_NAME: z.string().default('Heli Care Outpatient Clinic (Template Showcase)'),
  CLINIC_ADDRESS: z.string().default('[Placeholder: Registered clinic street address, Bengaluru, KA]'),
  GRIEVANCE_OFFICER_NAME: z.string().default('[Placeholder: Appointed Grievance / DPDP Officer]'),
  GRIEVANCE_OFFICER_EMAIL: z.string().default('privacy-officer@clinic.example'),
  EMAIL_PROVIDER: z.enum(['console', 'file', 'noop', 'resend']).default('console'),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  RESEND_API_URL: z.string().url().default('https://api.resend.com'),
  ENABLE_REMINDER_WORKER: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  ALLOW_DEV_INVITE_TOKEN_RESPONSE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  VIDEO_PROVIDER: z.enum(['fake', 'daily', 'livekit']).default('fake'),
  DAILY_API_KEY: z.string().optional(),
  DAILY_DOMAIN: z.string().optional(),
  LIVEKIT_URL: z.string().optional(),
  LIVEKIT_API_KEY: z.string().optional(),
  LIVEKIT_API_SECRET: z.string().optional(),
  VIDEO_GRACE_MINUTES: z.coerce.number().int().min(5).max(120).default(30),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type AppEnv = Omit<z.infer<typeof envSchema>, 'APP_GIT_SHA'> & { APP_GIT_SHA: string };

const INSECURE_SECRET_MARKERS = ['replace-with', 'change-me', 'change-in-production', 'dev-', 'test-'];

function looksInsecureSecret(value: string): boolean {
  const lower = value.trim().toLowerCase();
  return lower.length < 32 || INSECURE_SECRET_MARKERS.some((marker) => lower.includes(marker));
}

/**
 * Enforces fail-closed startup guards for production (and deployed demo/staging builds):
 * - APP_ENV=production strictly refuses any demo flag, dev invite leak, default secrets, or non-HTTPS CORS.
 * - APP_ENV=demo still enforces strong secrets & HTTPS cookies when NODE_ENV=production, while allowing
 *   sandboxed showcase defaults (fake/console providers).
 */
export function validateProductionEnv(env: AppEnv): void {
  if (env.APP_ENV === 'production' && env.DEMO_MODE) {
    throw new Error('Production startup check failed: DEMO_MODE must be false when APP_ENV=production');
  }
  if (env.APP_ENV === 'production' && env.ALLOW_DEV_INVITE_TOKEN_RESPONSE) {
    throw new Error(
      'Production startup check failed: ALLOW_DEV_INVITE_TOKEN_RESPONSE must be false when APP_ENV=production',
    );
  }

  if (env.NODE_ENV !== 'production' && env.APP_ENV !== 'production') {
    return;
  }

  const failures: string[] = [];

  if (looksInsecureSecret(env.JWT_ACCESS_SECRET)) {
    failures.push('JWT_ACCESS_SECRET must be a unique >= 32 character non-default secret in production');
  }
  if (looksInsecureSecret(env.MFA_ENCRYPTION_KEY)) {
    failures.push('MFA_ENCRYPTION_KEY must be a unique >= 32 character non-default key in production');
  }
  if (looksInsecureSecret(env.FILE_SIGNING_SECRET)) {
    failures.push('FILE_SIGNING_SECRET must be a unique >= 32 character non-default secret in production');
  }
  if (!env.COOKIE_SECURE) {
    failures.push('COOKIE_SECURE must be true in production');
  }

  const invalidCors = env.CORS_ORIGINS.filter(
    (origin) =>
      origin.startsWith('http://') ||
      origin.includes('localhost') ||
      origin.includes('127.0.0.1'),
  );
  if (env.CORS_ORIGINS.length === 0 || invalidCors.length > 0) {
    failures.push('CORS_ORIGINS must specify HTTPS domain(s) without localhost when NODE_ENV=production');
  }

  if (env.APP_ENV === 'demo') {
    if (env.EMAIL_PROVIDER === 'resend') {
      failures.push('EMAIL_PROVIDER cannot be "resend" in APP_ENV=demo (real email sending must remain disabled)');
    }
    if (failures.length > 0) {
      throw new Error(`Demo deployment startup check failed: ${failures.join('; ')}`);
    }
    return;
  }

  if (env.DEMO_MODE) {
    failures.push('DEMO_MODE must be false in production');
  }
  if (env.ALLOW_DEV_INVITE_TOKEN_RESPONSE) {
    failures.push('ALLOW_DEV_INVITE_TOKEN_RESPONSE must be false in production');
  }
  if (env.STORAGE_PROVIDER !== 's3') {
    failures.push('STORAGE_PROVIDER must be "s3" in production (local disk is ephemeral)');
  } else if (!env.S3_BUCKET || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
    failures.push('S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY are required when STORAGE_PROVIDER=s3');
  }
  if (env.EMAIL_PROVIDER !== 'resend') {
    failures.push('EMAIL_PROVIDER must be "resend" in production');
  } else if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    failures.push('RESEND_API_KEY and EMAIL_FROM are required when EMAIL_PROVIDER=resend');
  }
  if (env.VIDEO_PROVIDER === 'daily' && !env.DAILY_API_KEY) {
    failures.push('DAILY_API_KEY is required when VIDEO_PROVIDER=daily');
  }
  if (
    env.VIDEO_PROVIDER === 'livekit' &&
    (!env.LIVEKIT_URL || !env.LIVEKIT_API_KEY || !env.LIVEKIT_API_SECRET)
  ) {
    failures.push('LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET are required when VIDEO_PROVIDER=livekit');
  }
  if (env.APP_ENV === 'production' && env.VIDEO_PROVIDER === 'fake') {
    failures.push('VIDEO_PROVIDER must be "livekit" or "daily" when APP_ENV=production');
  }

  if (failures.length > 0) {
    throw new Error(`Production startup check failed: ${failures.join('; ')}`);
  }
}

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join('.') || 'env'}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const data = parsed.data;
  const resolvedSha =
    data.APP_GIT_SHA && data.APP_GIT_SHA.trim().length > 0
      ? data.APP_GIT_SHA.trim()
      : data.RENDER_GIT_COMMIT && data.RENDER_GIT_COMMIT.trim().length > 0
        ? data.RENDER_GIT_COMMIT.trim().slice(0, 7)
        : 'local';
  return { ...data, APP_GIT_SHA: resolvedSha };
}
