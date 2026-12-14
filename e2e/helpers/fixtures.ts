import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { Page } from '@playwright/test';

const repoRoot = process.cwd();
const backendDir = path.join(repoRoot, 'backend');
const backendReq = createRequire(path.join(backendDir, 'package.json'));
const { Pool } = backendReq('pg') as typeof import('pg');

const distImport = (rel: string) =>
  import(pathToFileURL(path.join(backendDir, 'dist', rel)).href);

let sharedPool: InstanceType<typeof Pool> | null = null;

export function getE2EPool() {
  if (!sharedPool) {
    const dbUrl = process.env.E2E_DATABASE_URL;
    if (!dbUrl) {
      throw new Error('E2E_DATABASE_URL missing; ensure globalSetup ran');
    }
    sharedPool = new Pool({ connectionString: dbUrl });
  }
  return sharedPool;
}

export const SEEDED = {
  adminId: '11111111-1111-4111-8111-111111111101',
  doc1Id: '22222222-2222-4222-8222-222222222201',
  doc2Id: '22222222-2222-4222-8222-222222222202',
  doc3Id: '22222222-2222-4222-8222-222222222203',
  patient1Id: '33333333-3333-4333-8333-333333333301',
  patient2Id: '33333333-3333-4333-8333-333333333302',
  demoPassword: 'DemoPass!2026',
  patient1Email: 'aarav.patel@patient.example',
  patient2Email: 'nisha.verma@patient.example',
  doc1Email: 'dr.ananya@clinic.example',
  adminEmail: 'ops.admin@clinic.example',
};

export async function resetDatabaseToSeed(): Promise<void> {
  const pool = getE2EPool();
  const { seedDatabase } = await distImport('seeds/seed.js');

  await pool.query(`
    TRUNCATE TABLE
      patient_data_requests,
      video_rooms,
      medical_reports,
      reminder_dispatches,
      notifications,
      consents,
      medical_records,
      prescription_items,
      prescriptions,
      appointments,
      doctor_time_off,
      doctor_availability,
      doctor_invites,
      email_verification_tokens,
      password_reset_tokens,
      mfa_recovery_codes,
      doctor_profiles,
      patient_profiles,
      refresh_tokens,
      audit_logs,
      users
    RESTART IDENTITY CASCADE
  `);

  await seedDatabase(pool);
  await pool.query(
    `INSERT INTO doctor_availability (doctor_id, day_of_week, start_time, end_time, slot_duration_min, is_active)
     VALUES ($1, 6, '10:00', '16:00', 30, true),
            ($1, 0, '10:00', '14:00', 30, true)
     ON CONFLICT DO NOTHING`,
    [SEEDED.doc1Id],
  );

  const emailLogPath = process.env.E2E_EMAIL_LOG_PATH;
  if (emailLogPath) {
    fs.writeFileSync(emailLogPath, '', 'utf8');
  }
}

export async function generateTotp(secretBase32: string): Promise<string> {
  const { generateTotpCode } = await distImport('src/lib/totp.js');
  return generateTotpCode(secretBase32);
}

export function readLatestEmail(
  recipientEmail: string,
  subjectFragment?: string,
): { to: string; subject: string; text: string } {
  const emailLogPath = process.env.E2E_EMAIL_LOG_PATH;
  if (!emailLogPath || !fs.existsSync(emailLogPath)) {
    throw new Error('E2E email capture log does not exist');
  }
  const lines = fs
    .readFileSync(emailLogPath, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { to: string; subject: string; text: string });

  const matched = lines.filter(
    (entry) =>
      entry.to.toLowerCase() === recipientEmail.toLowerCase() &&
      (!subjectFragment || entry.subject.toLowerCase().includes(subjectFragment.toLowerCase())),
  );
  const latest = matched[matched.length - 1];
  if (!latest) {
    throw new Error(
      `No captured email found for ${recipientEmail} (subject filter=${subjectFragment ?? 'none'})`,
    );
  }
  return latest;
}

export function extractTokenFromEmailText(text: string): string {
  // Matches either "...: <token>" or "...: <token>. If you did not..."
  const colonIdx = text.lastIndexOf(': ');
  if (colonIdx === -1) {
    throw new Error(`Could not extract token from email text: ${text}`);
  }
  const tail = text.slice(colonIdx + 2).trim();
  return tail.split('.')[0].split(/\s+/)[0].trim();
}

export async function setKnownInviteTokenForDoctor(
  doctorEmail: string,
  rawInviteToken: string,
): Promise<void> {
  const pool = getE2EPool();
  const tokenHash = crypto.createHash('sha256').update(rawInviteToken).digest('hex');
  await pool.query(
    `UPDATE doctor_invites
     SET token_hash = $1, used_at = NULL, expires_at = now() + interval '48 hours'
     WHERE user_id = (SELECT id FROM users WHERE email = $2)`,
    [tokenHash, doctorEmail.toLowerCase()],
  );
}

export async function insertAppointment(opts: {
  patientId?: string;
  doctorId?: string;
  startOffsetMinutes: number;
  durationMinutes?: number;
  status?: 'booked' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled' | 'no_show';
  mode?: 'video' | 'in_clinic';
  reason?: string;
}): Promise<string> {
  const pool = getE2EPool();
  const duration = opts.durationMinutes ?? 30;
  const start = new Date(Date.now() + opts.startOffsetMinutes * 60_000);
  const end = new Date(start.getTime() + duration * 60_000);

  const res = await pool.query<{ id: string }>(
    `INSERT INTO appointments (patient_id, doctor_id, slot_start, slot_end, mode, status, reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [
      opts.patientId ?? SEEDED.patient1Id,
      opts.doctorId ?? SEEDED.doc1Id,
      start.toISOString(),
      end.toISOString(),
      opts.mode ?? 'video',
      opts.status ?? 'confirmed',
      opts.reason ?? 'E2E automated test appointment',
    ],
  );
  return res.rows[0].id;
}

export async function enrollMfaForUser(email: string): Promise<string> {
  const pool = getE2EPool();
  const {
    buildMfaKeyRing,
    encryptMfaSecret,
    generateTotpSecret,
    hashRecoveryCode,
  } = await distImport('src/lib/totp.js');
  const rawSecret = generateTotpSecret();
  const mfaKey = process.env.E2E_MFA_KEY;
  if (!mfaKey) throw new Error('E2E_MFA_KEY missing');
  const ring = buildMfaKeyRing(mfaKey, 'v1');
  const encrypted = encryptMfaSecret(rawSecret, ring);
  const uRes = await pool.query<{ id: string }>(
    `UPDATE users SET mfa_secret_enc = $1, mfa_enabled = true, mfa_last_used_step = NULL WHERE email = $2 RETURNING id`,
    [encrypted, email.toLowerCase()],
  );
  if (uRes.rows[0]) {
    await pool.query(
      `INSERT INTO mfa_recovery_codes (user_id, code_hash) VALUES ($1, $2)`,
      [uRes.rows[0].id, hashRecoveryCode('E2ERECOV1234')],
    );
  }
  return rawSecret;
}

export async function loginViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
