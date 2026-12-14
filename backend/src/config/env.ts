import 'dotenv/config';
import path from 'node:path';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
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
  LOGIN_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  LOGIN_LOCKOUT_THRESHOLD: z.coerce.number().int().min(3).max(20).default(5),
  LOGIN_LOCKOUT_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  UPLOAD_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  VIDEO_JOIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
  PUBLIC_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
  PUBLIC_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(60),
  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  UPLOAD_DIR: z.string().default(path.resolve(process.cwd(), '.uploads')),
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
  EMAIL_PROVIDER: z.enum(['console', 'file', 'resend']).default('console'),
  ENABLE_REMINDER_WORKER: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  ALLOW_DEV_INVITE_TOKEN_RESPONSE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  VIDEO_PROVIDER: z.enum(['fake', 'daily']).default('fake'),
  DAILY_API_KEY: z.string().optional(),
  DAILY_DOMAIN: z.string().optional(),
  VIDEO_GRACE_MINUTES: z.coerce.number().int().min(5).max(120).default(30),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join('.') || 'env'}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return parsed.data;
}
