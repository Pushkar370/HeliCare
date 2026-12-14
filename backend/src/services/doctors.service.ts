import { Pool } from 'pg';
import { withTransaction } from '../db/pool.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../lib/errors.js';
import {
  addDaysToIstDate,
  istDateTimeToUtc,
  istDateToUtcBounds,
  timeStrToMinutes,
} from '../lib/istTime.js';
import { buildPaginationMeta, normalizePagination } from '../lib/pagination.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { generateRefreshToken, hashRefreshToken } from '../lib/tokens.js';
import { recordAuditLog } from './audit.service.js';
import { createMfaService } from './mfa.service.js';
import crypto from 'node:crypto';

export const MIN_BOOKING_LEAD_MINUTES = 30;

export interface CreateDoctorInviteInput {
  email: string;
  fullName: string;
  specialty: string;
  qualifications: string;
  licenseNumber: string;
  experienceYears: number;
  consultationFeeInr: number;
  languages?: string[];
  bio?: string;
  isVerified?: boolean;
  inviteExpiresHours?: number;
}

export interface AvailabilityRuleInput {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  slotDurationMin: number;
  isActive?: boolean;
}

export function createDoctorsService(
  pool: Pool,
  mfaService?: ReturnType<typeof createMfaService>,
) {
  return {
    async adminCreateDoctorWithInvite(
      adminId: string,
      input: CreateDoctorInviteInput,
      ipAddress?: string,
    ) {
      const normalizedEmail = input.email.trim().toLowerCase();
      const existing = await pool.query('SELECT id FROM users WHERE email = $1', [normalizedEmail]);
      if (existing.rowCount && existing.rowCount > 0) {
        throw new ConflictError('An account with this email already exists', 'EMAIL_EXISTS');
      }

      const rawInviteToken = generateRefreshToken();
      const inviteHash = hashRefreshToken(rawInviteToken);
      const placeholderPassword = await hashPassword(crypto.randomBytes(24).toString('hex'));
      const expiresHours = input.inviteExpiresHours ?? 48;
      const expiresAt = new Date(Date.now() + expiresHours * 60 * 60 * 1000);

      const doctor = await withTransaction(pool, async (client) => {
        const uRes = await client.query<{
          id: string;
          email: string;
          full_name: string;
          is_active: boolean;
        }>(
          `INSERT INTO users (email, password_hash, role, full_name)
           VALUES ($1, $2, 'doctor', $3)
           RETURNING id, email, full_name, is_active`,
          [normalizedEmail, placeholderPassword, input.fullName.trim()],
        );
        const user = uRes.rows[0];

        const pRes = await client.query<{
          specialty: string;
          qualifications: string;
          license_number: string;
          experience_years: number;
          consultation_fee_inr: number;
          languages: string[];
          bio: string;
          is_verified: boolean;
        }>(
          `INSERT INTO doctor_profiles
             (user_id, specialty, qualifications, license_number, experience_years,
              consultation_fee_inr, languages, bio, is_verified)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING specialty, qualifications, license_number, experience_years,
                     consultation_fee_inr, languages, bio, is_verified`,
          [
            user.id,
            input.specialty.trim(),
            input.qualifications.trim(),
            input.licenseNumber.trim(),
            input.experienceYears,
            input.consultationFeeInr,
            input.languages && input.languages.length > 0 ? input.languages : ['English'],
            input.bio?.trim() ?? '',
            input.isVerified ?? true,
          ],
        );

        await client.query(
          `INSERT INTO doctor_invites (user_id, token_hash, expires_at, created_by)
           VALUES ($1, $2, $3, $4)`,
          [user.id, inviteHash, expiresAt, adminId],
        );

        await recordAuditLog(client, {
          actorId: adminId,
          actorRole: 'admin',
          action: 'DOCTOR_INVITED',
          resourceType: 'doctor',
          resourceId: user.id,
          ipAddress,
          metadata: { licenseNumber: pRes.rows[0].license_number, expiresAt: expiresAt.toISOString() },
        });

        return {
          id: user.id,
          email: user.email,
          fullName: user.full_name,
          isActive: user.is_active,
          ...{
            specialty: pRes.rows[0].specialty,
            qualifications: pRes.rows[0].qualifications,
            licenseNumber: pRes.rows[0].license_number,
            experienceYears: pRes.rows[0].experience_years,
            consultationFeeInr: pRes.rows[0].consultation_fee_inr,
            languages: pRes.rows[0].languages,
            bio: pRes.rows[0].bio,
            isVerified: pRes.rows[0].is_verified,
          },
        };
      });

      return {
        doctor,
        inviteToken: rawInviteToken,
        expiresAt: expiresAt.toISOString(),
      };
    },

    async adminListDoctors(options: { page?: number; limit?: number } = {}) {
      const { page, limit, offset } = normalizePagination(options.page, options.limit);
      const countRes = await pool.query<{ total: string }>(
        'SELECT count(*)::text AS total FROM doctor_profiles',
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const res = await pool.query(
        `SELECT u.id, u.email, u.full_name, u.is_active, u.created_at,
                d.specialty, d.qualifications, d.license_number, d.experience_years,
                d.consultation_fee_inr, d.languages, d.bio, d.is_verified
         FROM doctor_profiles d
         JOIN users u ON u.id = d.user_id
         ORDER BY u.created_at DESC
         LIMIT $1 OFFSET $2`,
        [limit, offset],
      );
      return {
        doctors: res.rows.map((r) => ({
          id: r.id,
          email: r.email,
          fullName: r.full_name,
          isActive: r.is_active,
          specialty: r.specialty,
          qualifications: r.qualifications,
          licenseNumber: r.license_number,
          experienceYears: r.experience_years,
          consultationFeeInr: r.consultation_fee_inr,
          languages: r.languages,
          bio: r.bio,
          isVerified: r.is_verified,
          createdAt: r.created_at,
        })),
        pagination: buildPaginationMeta(page, limit, total),
      };
    },

    async adminSetDoctorVerified(
      adminId: string,
      doctorId: string,
      isVerified: boolean,
      ipAddress?: string,
    ) {
      const res = await withTransaction(pool, async (client) => {
        const up = await client.query<{ user_id: string; is_verified: boolean }>(
          `UPDATE doctor_profiles
           SET is_verified = $1, updated_at = now()
           WHERE user_id = $2
           RETURNING user_id, is_verified`,
          [isVerified, doctorId],
        );
        if (!up.rows[0]) {
          throw new NotFoundError('Doctor not found');
        }
        await recordAuditLog(client, {
          actorId: adminId,
          actorRole: 'admin',
          action: isVerified ? 'DOCTOR_VERIFIED' : 'DOCTOR_UNVERIFIED',
          resourceType: 'doctor',
          resourceId: doctorId,
          ipAddress,
        });
        return up.rows[0];
      });
      return { doctorId: res.user_id, isVerified: res.is_verified };
    },

    async adminSetDoctorActive(
      adminId: string,
      doctorId: string,
      isActive: boolean,
      currentPassword?: string,
      totpCode?: string,
      ipAddress?: string,
    ) {
      if (!isActive) {
        if (mfaService) {
          await mfaService.assertAdminSensitiveReauth(
            adminId,
            currentPassword,
            totpCode,
            ipAddress,
            'DOCTOR_DEACTIVATED',
          );
        } else {
          const adminRes = await pool.query<{ password_hash: string }>(
            `SELECT password_hash FROM users WHERE id = $1 AND role = 'admin'`,
            [adminId],
          );
          const adminHash = adminRes.rows[0]?.password_hash;
          if (
            !currentPassword ||
            !adminHash ||
            !(await verifyPassword(adminHash, currentPassword))
          ) {
            await recordAuditLog(pool, {
              actorId: adminId,
              actorRole: 'admin',
              action: 'ADMIN_REAUTH_FAILED',
              resourceType: 'doctor',
              resourceId: doctorId,
              ipAddress,
              metadata: { targetAction: 'DOCTOR_DEACTIVATED' },
            });
            throw new ForbiddenError(
              'Administrator password re-authentication is required to deactivate a clinician account.',
              'REAUTH_REQUIRED',
            );
          }
        }
      }

      const res = await withTransaction(pool, async (client) => {
        const check = await client.query('SELECT user_id FROM doctor_profiles WHERE user_id = $1', [
          doctorId,
        ]);
        if (!check.rows[0]) {
          throw new NotFoundError('Doctor not found');
        }

        const up = await client.query<{ id: string; is_active: boolean }>(
          `UPDATE users SET is_active = $1, updated_at = now()
           WHERE id = $2 AND role = 'doctor'
           RETURNING id, is_active`,
          [isActive, doctorId],
        );
        if (!up.rows[0]) {
          throw new NotFoundError('Doctor not found');
        }

        if (!isActive) {
          await client.query(
            `UPDATE refresh_tokens SET revoked_at = now()
             WHERE user_id = $1 AND revoked_at IS NULL`,
            [doctorId],
          );
        }

        await recordAuditLog(client, {
          actorId: adminId,
          actorRole: 'admin',
          action: isActive ? 'DOCTOR_REACTIVATED' : 'DOCTOR_DEACTIVATED',
          resourceType: 'doctor',
          resourceId: doctorId,
          ipAddress,
        });

        return up.rows[0];
      });

      return { doctorId: res.id, isActive: res.is_active };
    },

    /**
     * Public patient-safe doctor listing (only verified + active clinicians).
     * Excludes email, phone, and internal account status flags.
     */
    async listPublicDoctors(filters: {
      specialty?: string;
      language?: string;
      search?: string;
      maxFee?: number;
      page?: number;
      limit?: number;
    }) {
      const conditions = ['d.is_verified = true', 'u.is_active = true'];
      const values: unknown[] = [];

      if (filters.specialty) {
        values.push(filters.specialty.trim().toLowerCase());
        conditions.push(`lower(d.specialty) = $${values.length}`);
      }
      if (filters.language) {
        values.push(filters.language.trim());
        conditions.push(`$${values.length} = ANY(d.languages)`);
      }
      if (filters.maxFee !== undefined) {
        values.push(filters.maxFee);
        conditions.push(`d.consultation_fee_inr <= $${values.length}`);
      }
      if (filters.search) {
        values.push(`%${filters.search.trim()}%`);
        conditions.push(
          `(u.full_name ILIKE $${values.length} OR d.specialty ILIKE $${values.length} OR d.bio ILIKE $${values.length})`,
        );
      }

      const { page, limit, offset } = normalizePagination(filters.page, filters.limit, 20, 50);
      const countRes = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total
         FROM doctor_profiles d
         JOIN users u ON u.id = d.user_id
         WHERE ${conditions.join(' AND ')}`,
        values,
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const res = await pool.query(
        `SELECT d.user_id AS id, u.full_name, u.avatar_url,
                d.specialty, d.qualifications, d.license_number,
                d.experience_years, d.consultation_fee_inr, d.languages, d.bio
         FROM doctor_profiles d
         JOIN users u ON u.id = d.user_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY d.experience_years DESC, u.full_name ASC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, limit, offset],
      );

      return {
        doctors: res.rows.map((r) => ({
          id: r.id,
          fullName: r.full_name,
          avatarUrl: r.avatar_url,
          specialty: r.specialty,
          qualifications: r.qualifications,
          licenseNumber: r.license_number,
          experienceYears: r.experience_years,
          consultationFeeInr: r.consultation_fee_inr,
          languages: r.languages,
          bio: r.bio,
        })),
        pagination: buildPaginationMeta(page, limit, total),
      };
    },

    async getPublicDoctorById(doctorId: string) {
      const res = await pool.query(
        `SELECT d.user_id AS id, u.full_name, u.avatar_url,
                d.specialty, d.qualifications, d.license_number,
                d.experience_years, d.consultation_fee_inr, d.languages, d.bio
         FROM doctor_profiles d
         JOIN users u ON u.id = d.user_id
         WHERE d.user_id = $1 AND d.is_verified = true AND u.is_active = true`,
        [doctorId],
      );
      const r = res.rows[0];
      if (!r) {
        throw new NotFoundError('Doctor not found');
      }
      return {
        id: r.id,
        fullName: r.full_name,
        avatarUrl: r.avatar_url,
        specialty: r.specialty,
        qualifications: r.qualifications,
        licenseNumber: r.license_number,
        experienceYears: r.experience_years,
        consultationFeeInr: r.consultation_fee_inr,
        languages: r.languages,
        bio: r.bio,
      };
    },

    async getOwnProfile(doctorId: string) {
      const res = await pool.query<{
        id: string;
        email: string;
        full_name: string;
        is_active: boolean;
        specialty: string;
        qualifications: string;
        license_number: string;
        experience_years: number;
        consultation_fee_inr: number;
        languages: string[];
        bio: string;
        is_verified: boolean;
      }>(
        `SELECT u.id, u.email, u.full_name, u.is_active,
                d.specialty, d.qualifications, d.license_number,
                d.experience_years, d.consultation_fee_inr, d.languages, d.bio, d.is_verified
         FROM doctor_profiles d
         JOIN users u ON u.id = d.user_id
         WHERE d.user_id = $1`,
        [doctorId],
      );
      const r = res.rows[0];
      if (!r) {
        throw new NotFoundError('Doctor profile not found');
      }
      return {
        id: r.id,
        email: r.email,
        fullName: r.full_name,
        isActive: r.is_active,
        specialty: r.specialty,
        qualifications: r.qualifications,
        licenseNumber: r.license_number,
        experienceYears: r.experience_years,
        consultationFeeInr: r.consultation_fee_inr,
        languages: r.languages,
        bio: r.bio,
        isVerified: r.is_verified,
      };
    },

    async updateOwnProfile(
      doctorId: string,
      input: {
        specialty?: string;
        qualifications?: string;
        consultationFeeInr?: number;
        languages?: string[];
        bio?: string;
      },
      ipAddress?: string,
    ) {
      const res = await pool.query(
        `UPDATE doctor_profiles
         SET specialty = COALESCE($1, specialty),
             qualifications = COALESCE($2, qualifications),
             consultation_fee_inr = COALESCE($3, consultation_fee_inr),
             languages = COALESCE($4, languages),
             bio = COALESCE($5, bio),
             updated_at = now()
         WHERE user_id = $6
         RETURNING user_id AS id, specialty, qualifications, license_number,
                   experience_years, consultation_fee_inr, languages, bio, is_verified`,
        [
          input.specialty?.trim() ?? null,
          input.qualifications?.trim() ?? null,
          input.consultationFeeInr ?? null,
          input.languages ?? null,
          input.bio?.trim() ?? null,
          doctorId,
        ],
      );
      if (!res.rows[0]) {
        throw new NotFoundError('Doctor profile not found');
      }
      await recordAuditLog(pool, {
        actorId: doctorId,
        actorRole: 'doctor',
        action: 'DOCTOR_PROFILE_UPDATED',
        resourceType: 'doctor',
        resourceId: doctorId,
        ipAddress,
      });
      const r = res.rows[0];
      return {
        id: r.id,
        specialty: r.specialty,
        qualifications: r.qualifications,
        licenseNumber: r.license_number,
        experienceYears: r.experience_years,
        consultationFeeInr: r.consultation_fee_inr,
        languages: r.languages,
        bio: r.bio,
        isVerified: r.is_verified,
      };
    },

    async getOwnAvailability(doctorId: string) {
      const [rulesRes, offRes] = await Promise.all([
        pool.query<{
          id: string;
          day_of_week: number;
          start_time: string;
          end_time: string;
          slot_duration_min: number;
          is_active: boolean;
        }>(
          `SELECT id, day_of_week, start_time::text, end_time::text, slot_duration_min, is_active
           FROM doctor_availability
           WHERE doctor_id = $1
           ORDER BY day_of_week ASC, start_time ASC`,
          [doctorId],
        ),
        pool.query<{
          id: string;
          start_at: Date;
          end_at: Date;
          reason: string | null;
        }>(
          `SELECT id, start_at, end_at, reason
           FROM doctor_time_off
           WHERE doctor_id = $1
           ORDER BY start_at ASC`,
          [doctorId],
        ),
      ]);

      return {
        rules: rulesRes.rows.map((r) => ({
          id: r.id,
          dayOfWeek: r.day_of_week,
          startTime: r.start_time.slice(0, 5),
          endTime: r.end_time.slice(0, 5),
          slotDurationMin: r.slot_duration_min,
          isActive: r.is_active,
        })),
        timeOff: offRes.rows.map((t) => ({
          id: t.id,
          startAt: t.start_at.toISOString(),
          endAt: t.end_at.toISOString(),
          reason: t.reason,
        })),
      };
    },

    async replaceOwnAvailability(
      doctorId: string,
      rules: AvailabilityRuleInput[],
      ipAddress?: string,
    ) {
      // Check per-day overlap within submitted rules
      const byDay = new Map<number, Array<{ start: number; end: number }>>();
      for (const r of rules) {
        const start = timeStrToMinutes(r.startTime);
        const end = timeStrToMinutes(r.endTime);
        if (end <= start) {
          throw new AppError(400, 'INVALID_AVAILABILITY', 'endTime must be after startTime');
        }
        const dayList = byDay.get(r.dayOfWeek) ?? [];
        for (const existing of dayList) {
          if (start < existing.end && end > existing.start) {
            throw new AppError(400, 'OVERLAPPING_AVAILABILITY', 'Availability rules on the same day cannot overlap');
          }
        }
        dayList.push({ start, end });
        byDay.set(r.dayOfWeek, dayList);
      }

      await withTransaction(pool, async (client) => {
        await client.query('DELETE FROM doctor_availability WHERE doctor_id = $1', [doctorId]);
        for (const r of rules) {
          await client.query(
            `INSERT INTO doctor_availability (doctor_id, day_of_week, start_time, end_time, slot_duration_min, is_active)
             VALUES ($1, $2, $3::time, $4::time, $5, $6)`,
            [doctorId, r.dayOfWeek, r.startTime, r.endTime, r.slotDurationMin, r.isActive ?? true],
          );
        }
        await recordAuditLog(client, {
          actorId: doctorId,
          actorRole: 'doctor',
          action: 'DOCTOR_AVAILABILITY_UPDATED',
          resourceType: 'doctor_availability',
          resourceId: doctorId,
          ipAddress,
          metadata: { ruleCount: rules.length },
        });
      });

      return this.getOwnAvailability(doctorId);
    },

    async addTimeOff(
      doctorId: string,
      input: { startAt: string; endAt: string; reason?: string },
      ipAddress?: string,
    ) {
      const start = new Date(input.startAt);
      const end = new Date(input.endAt);
      if (end.getTime() <= start.getTime()) {
        throw new AppError(400, 'INVALID_TIME_OFF', 'endAt must be after startAt');
      }

      const res = await withTransaction(pool, async (client) => {
        const ins = await client.query<{
          id: string;
          start_at: Date;
          end_at: Date;
          reason: string | null;
        }>(
          `INSERT INTO doctor_time_off (doctor_id, start_at, end_at, reason)
           VALUES ($1, $2, $3, $4)
           RETURNING id, start_at, end_at, reason`,
          [doctorId, start.toISOString(), end.toISOString(), input.reason?.trim() ?? null],
        );

        await recordAuditLog(client, {
          actorId: doctorId,
          actorRole: 'doctor',
          action: 'DOCTOR_TIME_OFF_CREATED',
          resourceType: 'doctor_time_off',
          resourceId: ins.rows[0].id,
          ipAddress,
        });

        return ins.rows[0];
      });

      return {
        id: res.id,
        startAt: res.start_at.toISOString(),
        endAt: res.end_at.toISOString(),
        reason: res.reason,
      };
    },

    async deleteTimeOff(doctorId: string, timeOffId: string, ipAddress?: string) {
      const res = await pool.query(
        `DELETE FROM doctor_time_off
         WHERE id = $1 AND doctor_id = $2
         RETURNING id`,
        [timeOffId, doctorId],
      );
      if (!res.rows[0]) {
        throw new NotFoundError('Time-off entry not found');
      }
      await recordAuditLog(pool, {
        actorId: doctorId,
        actorRole: 'doctor',
        action: 'DOCTOR_TIME_OFF_DELETED',
        resourceType: 'doctor_time_off',
        resourceId: timeOffId,
        ipAddress,
      });
    },

    /**
     * Generates open UTC slots for a doctor over [startDate, startDate + days - 1]
     * in Asia/Kolkata calendar dates, excluding time-off, active bookings, and
     * slots earlier than now + MIN_BOOKING_LEAD_MINUTES.
     */
    async getAvailableSlots(
      doctorId: string,
      startDateStr: string,
      days: number,
      now: Date = new Date(),
    ) {
      const docCheck = await pool.query(
        `SELECT d.user_id FROM doctor_profiles d
         JOIN users u ON u.id = d.user_id
         WHERE d.user_id = $1 AND d.is_verified = true AND u.is_active = true`,
        [doctorId],
      );
      if (!docCheck.rows[0]) {
        throw new NotFoundError('Doctor not found');
      }

      const endDateStr = addDaysToIstDate(startDateStr, days - 1);
      const rangeStartUtc = istDateToUtcBounds(startDateStr).startUtc;
      const rangeEndUtc = istDateToUtcBounds(endDateStr).endUtc;
      const minStartMs = now.getTime() + MIN_BOOKING_LEAD_MINUTES * 60_000;

      const [availRes, offRes, apptRes] = await Promise.all([
        pool.query<{
          day_of_week: number;
          start_time: string;
          end_time: string;
          slot_duration_min: number;
        }>(
          `SELECT day_of_week, start_time::text, end_time::text, slot_duration_min
           FROM doctor_availability
           WHERE doctor_id = $1 AND is_active = true
           ORDER BY day_of_week ASC, start_time ASC`,
          [doctorId],
        ),
        pool.query<{ start_at: Date; end_at: Date }>(
          `SELECT start_at, end_at FROM doctor_time_off
           WHERE doctor_id = $1 AND end_at > $2 AND start_at < $3`,
          [doctorId, rangeStartUtc.toISOString(), rangeEndUtc.toISOString()],
        ),
        pool.query<{ slot_start: Date; slot_end: Date }>(
          `SELECT slot_start, slot_end FROM appointments
           WHERE doctor_id = $1
             AND status IN ('booked', 'confirmed', 'in_progress')
             AND slot_end > $2 AND slot_start < $3`,
          [doctorId, rangeStartUtc.toISOString(), rangeEndUtc.toISOString()],
        ),
      ]);

      const blockedRanges = [
        ...offRes.rows.map((r) => ({ start: r.start_at.getTime(), end: r.end_at.getTime() })),
        ...apptRes.rows.map((r) => ({ start: r.slot_start.getTime(), end: r.slot_end.getTime() })),
      ];

      const daysOutput: Array<{
        date: string;
        slots: Array<{ slotStart: string; slotEnd: string }>;
      }> = [];

      for (let i = 0; i < days; i++) {
        const currentDate = addDaysToIstDate(startDateStr, i);
        const { dayOfWeek } = istDateToUtcBounds(currentDate);
        const rulesForDay = availRes.rows.filter((r) => r.day_of_week === dayOfWeek);
        const slots: Array<{ slotStart: string; slotEnd: string }> = [];

        for (const rule of rulesForDay) {
          const windowStart = istDateTimeToUtc(currentDate, rule.start_time).getTime();
          const windowEnd = istDateTimeToUtc(currentDate, rule.end_time).getTime();
          const stepMs = rule.slot_duration_min * 60_000;

          for (let cur = windowStart; cur + stepMs <= windowEnd; cur += stepMs) {
            const slotEnd = cur + stepMs;
            if (cur < minStartMs) continue;
            const overlapsBlocked = blockedRanges.some(
              (b) => cur < b.end && slotEnd > b.start,
            );
            if (!overlapsBlocked) {
              slots.push({
                slotStart: new Date(cur).toISOString(),
                slotEnd: new Date(slotEnd).toISOString(),
              });
            }
          }
        }

        daysOutput.push({ date: currentDate, slots });
      }

      return {
        doctorId,
        timezone: 'Asia/Kolkata',
        minLeadMinutes: MIN_BOOKING_LEAD_MINUTES,
        days: daysOutput,
      };
    },
  };
}
