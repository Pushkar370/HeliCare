import { Pool } from 'pg';
import { withTransaction } from '../db/pool.js';
import { AppError, ForbiddenError, NotFoundError } from '../lib/errors.js';
import { VideoProvider } from '../lib/video.js';
import { AuthenticatedUser } from '../middleware/auth.js';
import {
  assertWithinVisitJoinWindow,
  DEFAULT_VISIT_GRACE_MINUTES,
  getVisitJoinWindow,
} from './appointments.service.js';
import { recordAuditLog } from './audit.service.js';
import { hasActiveConsent } from './privacy.service.js';

const ACTIVE_VIDEO_STATUSES = new Set(['booked', 'confirmed', 'in_progress']);
export const DEFAULT_PRESENCE_TIMEOUT_MS = 45_000;

export function createVideoService(
  pool: Pool,
  videoProvider: VideoProvider,
  options: { graceMinutes?: number; presenceTimeoutMs?: number } = {},
) {
  const graceMinutes = options.graceMinutes ?? DEFAULT_VISIT_GRACE_MINUTES;
  const presenceTimeoutMs = options.presenceTimeoutMs ?? DEFAULT_PRESENCE_TIMEOUT_MS;

  async function clearStalePresence(appointmentId: string, now: Date) {
    const cutoffIso = new Date(now.getTime() - presenceTimeoutMs).toISOString();
    await pool.query(
      `UPDATE video_rooms
       SET doctor_present = CASE
             WHEN doctor_present AND (doctor_joined_at IS NULL OR doctor_joined_at < $2) THEN false
             ELSE doctor_present
           END,
           patient_present = CASE
             WHEN patient_present AND (patient_joined_at IS NULL OR patient_joined_at < $2) THEN false
             ELSE patient_present
           END,
           updated_at = now()
       WHERE appointment_id = $1
         AND (
           (doctor_present AND (doctor_joined_at IS NULL OR doctor_joined_at < $2))
           OR (patient_present AND (patient_joined_at IS NULL OR patient_joined_at < $2))
         )`,
      [appointmentId, cutoffIso],
    );
  }

  async function loadAuthorizedAppointment(
    actor: AuthenticatedUser,
    appointmentId: string,
    ipAddress?: string,
  ) {
    const res = await pool.query<{
      id: string;
      patient_id: string;
      doctor_id: string;
      slot_start: Date;
      slot_end: Date;
      mode: string;
      status: string;
      patient_name: string;
      doctor_name: string;
      doctor_license_number: string;
    }>(
      `SELECT a.id, a.patient_id, a.doctor_id, a.slot_start, a.slot_end, a.mode, a.status,
              pu.full_name AS patient_name, du.full_name AS doctor_name,
              dp.license_number AS doctor_license_number
       FROM appointments a
       JOIN users pu ON pu.id = a.patient_id
       JOIN users du ON du.id = a.doctor_id
       JOIN doctor_profiles dp ON dp.user_id = a.doctor_id
       WHERE a.id = $1`,
      [appointmentId],
    );

    const apt = res.rows[0];
    if (!apt) {
      throw new NotFoundError('Appointment not found');
    }

    const isOwner =
      (actor.role === 'patient' && apt.patient_id === actor.id) ||
      (actor.role === 'doctor' && apt.doctor_id === actor.id);

    if (!isOwner) {
      await recordAuditLog(pool, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'VIDEO_ACCESS_DENIED',
        resourceType: 'appointment',
        resourceId: appointmentId,
        ipAddress,
        metadata: { reason: 'not_participant' },
      });
      throw new ForbiddenError('Only the appointment patient and treating doctor may access this video call');
    }

    return apt;
  }

  return {
    async joinRoom(
      actor: AuthenticatedUser,
      appointmentId: string,
      ipAddress?: string,
      now: Date = new Date(),
    ) {
      const apt = await loadAuthorizedAppointment(actor, appointmentId, ipAddress);

      if (apt.mode !== 'video') {
        throw new AppError(400, 'NOT_VIDEO_APPOINTMENT', 'This appointment is scheduled as an in-clinic visit.');
      }

      if (!ACTIVE_VIDEO_STATUSES.has(apt.status)) {
        throw new AppError(
          400,
          'VIDEO_UNAVAILABLE_FOR_STATUS',
          `Video consultation cannot be joined when appointment status is '${apt.status}'.`,
        );
      }

      if (actor.role === 'patient') {
        const hasVideoConsent = await hasActiveConsent(pool, actor.id, 'video_consultation');
        const hasTermsConsent = await hasActiveConsent(pool, actor.id, 'telehealth_terms');
        if (!hasVideoConsent || !hasTermsConsent) {
          await recordAuditLog(pool, {
            actorId: actor.id,
            actorRole: actor.role,
            action: 'VIDEO_ACCESS_DENIED',
            resourceType: 'appointment',
            resourceId: appointmentId,
            ipAddress,
            metadata: { reason: 'video_consent_missing' },
          });
          throw new ForbiddenError(
            'Telehealth video-consultation consent must be granted before joining a call.',
            'VIDEO_CONSENT_REQUIRED',
          );
        }
      }

      try {
        assertWithinVisitJoinWindow(apt.slot_start, apt.slot_end, now, graceMinutes);
      } catch (err) {
        if (err instanceof AppError && err.code === 'VISIT_WINDOW_NOT_OPEN') {
          throw new AppError(400, 'JOIN_WINDOW_NOT_OPEN', err.message);
        }
        if (err instanceof AppError && err.code === 'VISIT_WINDOW_CLOSED') {
          throw new AppError(400, 'JOIN_WINDOW_CLOSED', err.message);
        }
        throw err;
      }

      await clearStalePresence(appointmentId, now);
      const { closesAt } = getVisitJoinWindow(apt.slot_start, apt.slot_end, graceMinutes);

      // Reuse unexpired room if created by same provider, otherwise create lazily
      const existingRes = await pool.query<{
        room_name: string;
        room_url: string;
        provider: string;
        expires_at: Date;
        doctor_present: boolean;
        patient_present: boolean;
      }>('SELECT * FROM video_rooms WHERE appointment_id = $1', [appointmentId]);

      const existing = existingRes.rows[0];
      let roomName: string;
      let roomUrl: string;
      let roomExpiresAt: Date;

      if (
        existing &&
        existing.provider === videoProvider.name &&
        new Date(existing.expires_at).getTime() > now.getTime()
      ) {
        roomName = existing.room_name;
        roomUrl = existing.room_url;
        roomExpiresAt = new Date(existing.expires_at);
      } else {
        const provisioned = await videoProvider.ensurePrivateRoom({
          appointmentId,
          expiresAt: closesAt,
        });
        roomName = provisioned.roomName;
        roomUrl = provisioned.roomUrl;
        roomExpiresAt = provisioned.expiresAt;
      }

      const tokenExpMs = Math.min(now.getTime() + 60 * 60_000, roomExpiresAt.getTime());
      const tokenExp = new Date(Math.max(tokenExpMs, now.getTime() + 60_000));
      const role = actor.role as 'patient' | 'doctor';
      const participantName = role === 'doctor' ? apt.doctor_name : apt.patient_name;

      const token = await videoProvider.createParticipantToken({
        roomName,
        userId: actor.id,
        userName: participantName,
        role,
        expiresAt: tokenExp,
      });

      const waitingRoomRequired = role === 'patient' && apt.status !== 'in_progress';
      const nowIso = now.toISOString();

      const roomRow = await withTransaction(pool, async (client) => {
        const up = await client.query<{
          doctor_present: boolean;
          patient_present: boolean;
        }>(
          `INSERT INTO video_rooms (
             appointment_id, provider, room_name, room_url,
             recording_enabled, transcription_enabled,
             doctor_present, patient_present,
             doctor_joined_at, patient_joined_at, expires_at
           )
           VALUES (
             $1, $2, $3, $4,
             false, false,
             $5, $6,
             CASE WHEN $5 THEN $8::timestamptz ELSE NULL END,
             CASE WHEN $6 THEN $8::timestamptz ELSE NULL END,
             $7
           )
           ON CONFLICT (appointment_id) DO UPDATE SET
             provider = EXCLUDED.provider,
             room_name = EXCLUDED.room_name,
             room_url = EXCLUDED.room_url,
             doctor_present = CASE WHEN $5 THEN true ELSE video_rooms.doctor_present END,
             patient_present = CASE WHEN $6 THEN true ELSE video_rooms.patient_present END,
             doctor_joined_at = CASE WHEN $5 THEN $8::timestamptz ELSE video_rooms.doctor_joined_at END,
             patient_joined_at = CASE WHEN $6 THEN $8::timestamptz ELSE video_rooms.patient_joined_at END,
             expires_at = EXCLUDED.expires_at,
             updated_at = now()
           RETURNING doctor_present, patient_present`,
          [
            appointmentId,
            videoProvider.name,
            roomName,
            roomUrl,
            role === 'doctor',
            role === 'patient',
            roomExpiresAt.toISOString(),
            nowIso,
          ],
        );

        await recordAuditLog(client, {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'VIDEO_ROOM_JOINED',
          resourceType: 'appointment',
          resourceId: appointmentId,
          ipAddress,
          metadata: {
            provider: videoProvider.name,
            role,
            appointmentStatus: apt.status,
            waitingRoomRequired,
          },
        });

        return up.rows[0];
      });

      return {
        provider: videoProvider.name,
        roomName,
        roomUrl,
        token,
        expiresAt: tokenExp.toISOString(),
        roomExpiresAt: roomExpiresAt.toISOString(),
        appointmentStatus: apt.status,
        waitingRoomRequired,
        recordingEnabled: false,
        transcriptionEnabled: false,
        doctorLicenseNumber: apt.doctor_license_number,
        role,
        peerPresent: role === 'patient' ? roomRow.doctor_present : roomRow.patient_present,
      };
    },

    async heartbeat(
      actor: AuthenticatedUser,
      appointmentId: string,
      ipAddress?: string,
      now: Date = new Date(),
    ) {
      const apt = await loadAuthorizedAppointment(actor, appointmentId, ipAddress);
      if (apt.mode !== 'video' || !ACTIVE_VIDEO_STATUSES.has(apt.status)) {
        return { ok: false, doctorPresent: false, patientPresent: false };
      }

      await clearStalePresence(appointmentId, now);
      const role = actor.role as 'patient' | 'doctor';
      const nowIso = now.toISOString();

      const res = await pool.query<{ doctor_present: boolean; patient_present: boolean }>(
        `UPDATE video_rooms
         SET doctor_present = CASE WHEN $2 = 'doctor' THEN true ELSE doctor_present END,
             doctor_joined_at = CASE WHEN $2 = 'doctor' THEN $3::timestamptz ELSE doctor_joined_at END,
             patient_present = CASE WHEN $2 = 'patient' THEN true ELSE patient_present END,
             patient_joined_at = CASE WHEN $2 = 'patient' THEN $3::timestamptz ELSE patient_joined_at END,
             updated_at = now()
         WHERE appointment_id = $1
         RETURNING doctor_present, patient_present`,
        [appointmentId, role, nowIso],
      );

      const row = res.rows[0];
      return {
        ok: Boolean(row),
        doctorPresent: row?.doctor_present ?? false,
        patientPresent: row?.patient_present ?? false,
      };
    },

    async getRoomStatus(
      actor: AuthenticatedUser,
      appointmentId: string,
      ipAddress?: string,
      now: Date = new Date(),
    ) {
      const apt = await loadAuthorizedAppointment(actor, appointmentId, ipAddress);
      await clearStalePresence(appointmentId, now);
      const { opensAt, closesAt } = getVisitJoinWindow(apt.slot_start, apt.slot_end, graceMinutes);

      const roomRes = await pool.query<{
        doctor_present: boolean;
        patient_present: boolean;
      }>('SELECT doctor_present, patient_present FROM video_rooms WHERE appointment_id = $1', [
        appointmentId,
      ]);
      const room = roomRes.rows[0];

      return {
        appointmentId: apt.id,
        appointmentStatus: apt.status,
        mode: apt.mode,
        slotStart: apt.slot_start.toISOString(),
        slotEnd: apt.slot_end.toISOString(),
        joinOpensAt: opensAt.toISOString(),
        joinClosesAt: closesAt.toISOString(),
        withinJoinWindow:
          now.getTime() >= opensAt.getTime() && now.getTime() <= closesAt.getTime(),
        doctorPresent: room?.doctor_present ?? false,
        patientPresent: room?.patient_present ?? false,
        waitingRoomRequired: actor.role === 'patient' && apt.status !== 'in_progress',
        doctorLicenseNumber: apt.doctor_license_number,
        recordingEnabled: false,
        transcriptionEnabled: false,
      };
    },

    async leaveRoom(actor: AuthenticatedUser, appointmentId: string, ipAddress?: string) {
      await loadAuthorizedAppointment(actor, appointmentId, ipAddress);
      const role = actor.role as 'patient' | 'doctor';

      await withTransaction(pool, async (client) => {
        await client.query(
          `UPDATE video_rooms
           SET doctor_present = CASE WHEN $2 = 'doctor' THEN false ELSE doctor_present END,
               patient_present = CASE WHEN $2 = 'patient' THEN false ELSE patient_present END,
               updated_at = now()
           WHERE appointment_id = $1`,
          [appointmentId, role],
        );

        await recordAuditLog(client, {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'VIDEO_ROOM_LEFT',
          resourceType: 'appointment',
          resourceId: appointmentId,
          ipAddress,
          metadata: { role },
        });
      });

      return { ok: true };
    },
  };
}
