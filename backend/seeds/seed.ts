import 'dotenv/config';
import { Pool } from 'pg';
import { loadEnv } from '../src/config/env.js';
import { createDbPool, withTransaction } from '../src/db/pool.js';
import { hashPassword } from '../src/lib/password.js';

const IDS = {
  admin: '11111111-1111-4111-8111-111111111101',
  doc1: '22222222-2222-4222-8222-222222222201',
  doc2: '22222222-2222-4222-8222-222222222202',
  doc3: '22222222-2222-4222-8222-222222222203',
  patient1: '33333333-3333-4333-8333-333333333301',
  patient2: '33333333-3333-4333-8333-333333333302',
  apt1: '44444444-4444-4444-8444-444444444401',
  rx1: '55555555-5555-4555-8555-555555555501',
  rec1: '66666666-6666-4666-8666-666666666601',
  notif1: '77777777-7777-4777-8777-777777777701',
};

export async function seedDatabase(pool: Pool): Promise<void> {
  const appEnv = process.env.APP_ENV;
  if (appEnv === 'production' || (process.env.NODE_ENV === 'production' && appEnv !== 'demo')) {
    throw new Error('Refusing to run synthetic demo seed in production');
  }
  const demoPasswordHash = await hashPassword('DemoPass!2026');

  await withTransaction(pool, async (client) => {
    // 1. Users (synthetic .example emails only)
    await client.query(
      `INSERT INTO users (id, email, password_hash, role, full_name, email_verified_at)
       VALUES
         ($1, 'ops.admin@clinic.example', $7, 'admin', 'Clinic Operations Admin', now()),
         ($2, 'dr.ananya@clinic.example', $7, 'doctor', 'Dr. Ananya Rao', now()),
         ($3, 'dr.rohan@clinic.example', $7, 'doctor', 'Dr. Rohan Kulkarni', now()),
         ($4, 'dr.kabir@clinic.example', $7, 'doctor', 'Dr. Kabir Sen', now()),
         ($5, 'aarav.patel@patient.example', $7, 'patient', 'Aarav Patel', now()),
         ($6, 'nisha.verma@patient.example', $7, 'patient', 'Nisha Verma', now())
       ON CONFLICT (email) DO NOTHING`,
      [IDS.admin, IDS.doc1, IDS.doc2, IDS.doc3, IDS.patient1, IDS.patient2, demoPasswordHash],
    );

    // 2. Patient profiles
    await client.query(
      `INSERT INTO patient_profiles (user_id, date_of_birth, gender, phone, blood_group)
       VALUES
         ($1, '1994-05-14', 'Male', '9000000001', 'O+'),
         ($2, '1991-11-02', 'Female', '9000000002', 'A+')
       ON CONFLICT (user_id) DO NOTHING`,
      [IDS.patient1, IDS.patient2],
    );

    // 3. Doctor profiles
    await client.query(
      `INSERT INTO doctor_profiles
         (user_id, specialty, qualifications, license_number, experience_years, consultation_fee_inr, languages, bio, is_verified)
       VALUES
         ($1, 'General Medicine', 'MBBS, MD (Internal Medicine)', 'SYN-MED-4082', 11, 700, ARRAY['English', 'Hindi', 'Kannada'], 'Synthetic primary care profile.', true),
         ($2, 'Cardiology', 'MD, DM (Cardiology)', 'SYN-CRD-2190', 14, 1200, ARRAY['English', 'Marathi'], 'Synthetic preventive cardiology profile.', true),
         ($3, 'Pediatrics', 'MBBS, DCH', 'SYN-PED-9045', 6, 650, ARRAY['English', 'Bengali', 'Hindi'], 'Synthetic pediatrics profile pending verification.', false)
       ON CONFLICT (user_id) DO NOTHING`,
      [IDS.doc1, IDS.doc2, IDS.doc3],
    );

    // 4. Recurring availability Mon-Sat (idempotent check)
    const availCount = await client.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM doctor_availability WHERE doctor_id = $1',
      [IDS.doc1],
    );
    if (availCount.rows[0]?.count === '0') {
      for (const day of [1, 2, 3, 4, 5, 6]) {
        await client.query(
          `INSERT INTO doctor_availability (doctor_id, day_of_week, start_time, end_time, slot_duration_min)
           VALUES ($1, $2, '09:30', '17:30', 30), ($3, $2, '10:00', '16:00', 30)`,
          [IDS.doc1, day, IDS.doc2],
        );
      }
    }

    // 5. Patient consents
    const consentCount = await client.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM consents WHERE user_id = $1',
      [IDS.patient1],
    );
    if (consentCount.rows[0]?.count === '0') {
      await client.query(
        `INSERT INTO consents (user_id, consent_type, policy_version, granted)
         VALUES
           ($1, 'data_processing', 'v1.0', true),
           ($1, 'telehealth_terms', 'v1.0', true),
           ($2, 'data_processing', 'v1.0', true),
           ($2, 'telehealth_terms', 'v1.0', true)`,
        [IDS.patient1, IDS.patient2],
      );
    }

    // 6. Sample completed appointment, prescription, medical record & notification
    await client.query(
      `INSERT INTO appointments
         (id, patient_id, doctor_id, slot_start, slot_end, mode, status, reason, idempotency_key)
       VALUES
         ($1, $2, $3, '2026-12-02T05:30:00Z', '2026-12-02T06:00:00Z', 'video', 'completed', 'Preventive lipid profile check', 'seed-apt-1')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.apt1, IDS.patient1, IDS.doc2],
    );

    await client.query(
      `INSERT INTO prescriptions (id, appointment_id, patient_id, doctor_id, status, version, diagnosis, general_instructions)
       VALUES ($1, $2, $3, $4, 'draft', 1, 'Borderline dyslipidemia', 'Dietary and lifestyle guidance provided.')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.rx1, IDS.apt1, IDS.patient1, IDS.doc2],
    );

    const rxItemsCount = await client.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM prescription_items WHERE prescription_id = $1',
      [IDS.rx1],
    );
    if (rxItemsCount.rows[0]?.count === '0') {
      await client.query(
        `INSERT INTO prescription_items (prescription_id, medication_name, dosage, frequency, duration)
         VALUES ($1, 'Omega-3 Fatty Acid Capsule', '1000 mg', 'Once daily after dinner', '30 days')`,
        [IDS.rx1],
      );
    }

    await client.query(
      `UPDATE prescriptions
       SET status = 'issued',
           issued_at = COALESCE(issued_at, now())
       WHERE id = $1 AND status = 'draft'`,
      [IDS.rx1],
    );

    await client.query(
      `INSERT INTO medical_records (id, patient_id, doctor_id, appointment_id, record_type, title, diagnosis, clinical_notes, vitals)
       VALUES ($1, $2, $3, $4, 'consultation_note', 'Preventive Cardiology Follow-Up', 'Borderline dyslipidemia', 'Baseline cardiology consultation note.', '{"bp":"118/76","hr":68,"temp_c":36.7}'::jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.rec1, IDS.patient1, IDS.doc2, IDS.apt1],
    );

    await client.query(
      `INSERT INTO notifications (id, user_id, type, title, body)
       VALUES ($1, $2, 'prescription_issued', 'Prescription available', 'Issued by Dr. Rohan Kulkarni.')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.notif1, IDS.patient1],
    );

    const seedAuditCount = await client.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM audit_logs WHERE action = 'SYNTHETIC_SEED_APPLIED'",
    );
    if (seedAuditCount.rows[0]?.count === '0') {
      await client.query(
        `INSERT INTO audit_logs (actor_id, actor_role, action, resource_type, metadata)
         VALUES ($1, 'admin', 'SYNTHETIC_SEED_APPLIED', 'system', '{"synthetic":true}'::jsonb)`,
        [IDS.admin],
      );
    }
  });
}

// Run when executed directly via CLI
const isDirectRun = process.argv[1]?.replace(/\\/g, '/').endsWith('/seeds/seed.ts');
if (isDirectRun) {
  const appEnv = process.env.APP_ENV;
  if (appEnv === 'production' || (process.env.NODE_ENV === 'production' && appEnv !== 'demo')) {
    console.error('Refusing to run synthetic demo seed in production.');
    process.exit(1);
  }
  const env = loadEnv();
  const pool = createDbPool(env.DATABASE_URL);
  seedDatabase(pool)
    .then(async () => {
      console.log('Synthetic seed completed cleanly.');
      await pool.end();
    })
    .catch(async (err) => {
      console.error('Seed failed:', err);
      await pool.end();
      process.exit(1);
    });
}
