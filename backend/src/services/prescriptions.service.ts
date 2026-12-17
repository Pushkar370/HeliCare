import { Pool, PoolClient } from 'pg';
import { withTransaction } from '../db/pool.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../lib/errors.js';
import { buildNewPrescriptionEmail, EmailProvider } from '../lib/email.js';
import { buildPaginationMeta, normalizePagination } from '../lib/pagination.js';
import { AuthenticatedUser } from '../middleware/auth.js';
import { recordAuditLog } from './audit.service.js';
import { insertNotification } from './notifications.service.js';

export interface PrescriptionItemInput {
  medicationName: string;
  dosage: string;
  frequency: string;
  duration: string;
  notes?: string;
}

export interface CreatePrescriptionDraftInput {
  appointmentId: string;
  diagnosis: string;
  generalInstructions?: string;
  items: PrescriptionItemInput[];
}

export function createPrescriptionsService(pool: Pool, emailProvider: EmailProvider) {
  async function fetchStructuredByIds(db: Pool | PoolClient, prescriptionIds: string[]) {
    if (prescriptionIds.length === 0) return [];
    const [rxRes, itemsRes] = await Promise.all([
      db.query(
        `SELECT p.*,
                du.full_name AS doctor_name, d.specialty AS doctor_specialty,
                d.qualifications AS doctor_qualifications, d.license_number AS doctor_license_number,
                pu.full_name AS patient_name, pp.date_of_birth::text AS patient_dob,
                a.slot_start, a.mode AS appointment_mode
         FROM prescriptions p
         JOIN doctor_profiles d ON d.user_id = p.doctor_id
         JOIN users du ON du.id = p.doctor_id
         JOIN patient_profiles pp ON pp.user_id = p.patient_id
         JOIN users pu ON pu.id = p.patient_id
         JOIN appointments a ON a.id = p.appointment_id
         WHERE p.id = ANY($1::uuid[])`,
        [prescriptionIds],
      ),
      db.query(
        `SELECT id, prescription_id, medication_name, dosage, frequency, duration, notes
         FROM prescription_items
         WHERE prescription_id = ANY($1::uuid[])
         ORDER BY id ASC`,
        [prescriptionIds],
      ),
    ]);

    const itemsByRx = new Map<string, Array<{
      id: string;
      medicationName: string;
      dosage: string;
      frequency: string;
      duration: string;
      notes: string | null;
    }>>();
    for (const it of itemsRes.rows) {
      const rxId = it.prescription_id as string;
      const list = itemsByRx.get(rxId) ?? [];
      list.push({
        id: it.id as string,
        medicationName: it.medication_name as string,
        dosage: it.dosage as string,
        frequency: it.frequency as string,
        duration: it.duration as string,
        notes: (it.notes as string | null) ?? null,
      });
      itemsByRx.set(rxId, list);
    }

    const byId = new Map<string, ReturnType<typeof mapRxRow>>();
    function mapRxRow(r: Record<string, unknown>) {
      return {
        id: r.id,
        appointmentId: r.appointment_id,
        patientId: r.patient_id,
        doctorId: r.doctor_id,
        status: r.status as 'draft' | 'issued',
        version: r.version as number,
        supersedesId: (r.supersedes_id as string | null) ?? null,
        diagnosis: r.diagnosis as string,
        generalInstructions: (r.general_instructions as string | null) ?? null,
        issuedAt: r.issued_at ? (r.issued_at as Date).toISOString() : null,
        createdAt: (r.created_at as Date).toISOString(),
        printMeta: {
          clinicName: 'Heli Care Clinic',
          doctor: {
            fullName: r.doctor_name as string,
            specialty: r.doctor_specialty as string,
            qualifications: r.doctor_qualifications as string,
            licenseNumber: r.doctor_license_number as string,
          },
          patient: {
            fullName: r.patient_name as string,
            dateOfBirth: r.patient_dob as string,
          },
          appointment: {
            slotStart: (r.slot_start as Date).toISOString(),
            mode: r.appointment_mode as string,
          },
        },
        items: itemsByRx.get(r.id as string) ?? [],
      };
    }

    for (const r of rxRes.rows) {
      byId.set(r.id as string, mapRxRow(r));
    }

    return prescriptionIds.map((id) => byId.get(id)).filter((x): x is NonNullable<typeof x> => Boolean(x));
  }

  async function fetchStructuredById(db: Pool | PoolClient, prescriptionId: string) {
    const rows = await fetchStructuredByIds(db, [prescriptionId]);
    return rows[0] ?? null;
  }

  return {
    async createDraft(
      doctorId: string,
      input: CreatePrescriptionDraftInput,
      ipAddress?: string,
    ) {
      return withTransaction(pool, async (client) => {
        const aptRes = await client.query<{
          id: string;
          patient_id: string;
          doctor_id: string;
          status: string;
        }>('SELECT id, patient_id, doctor_id, status FROM appointments WHERE id = $1', [
          input.appointmentId,
        ]);
        const apt = aptRes.rows[0];
        if (!apt) {
          throw new NotFoundError('Appointment not found');
        }
        if (apt.doctor_id !== doctorId) {
          throw new ForbiddenError('Only the appointment doctor can create a prescription');
        }
        if (!['confirmed', 'in_progress', 'completed'].includes(apt.status)) {
          throw new AppError(
            400,
            'INVALID_APPOINTMENT_STATUS',
            `Cannot create a prescription for an appointment in '${apt.status}' status`,
          );
        }

        const existingDraft = await client.query(
          `SELECT id FROM prescriptions WHERE appointment_id = $1 AND status = 'draft'`,
          [apt.id],
        );
        if (existingDraft.rowCount && existingDraft.rowCount > 0) {
          throw new ConflictError(
            'A draft prescription already exists for this appointment; edit or issue it first.',
            'DRAFT_ALREADY_EXISTS',
          );
        }

        const latestRes = await client.query<{ id: string; version: number }>(
          `SELECT id, version FROM prescriptions
           WHERE appointment_id = $1
           ORDER BY version DESC LIMIT 1`,
          [apt.id],
        );
        const latest = latestRes.rows[0];
        if (latest) {
          throw new ConflictError(
            'An issued prescription already exists; use the correction endpoint to create a new version.',
            'PRESCRIPTION_EXISTS',
          );
        }

        const rxIns = await client.query<{ id: string }>(
          `INSERT INTO prescriptions
             (appointment_id, patient_id, doctor_id, status, version, diagnosis, general_instructions)
           VALUES ($1, $2, $3, 'draft', 1, $4, $5)
           RETURNING id`,
          [
            apt.id,
            apt.patient_id,
            doctorId,
            input.diagnosis.trim(),
            input.generalInstructions?.trim() ?? null,
          ],
        );
        const rxId = rxIns.rows[0].id;

        for (const item of input.items) {
          await client.query(
            `INSERT INTO prescription_items
               (prescription_id, medication_name, dosage, frequency, duration, notes)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              rxId,
              item.medicationName.trim(),
              item.dosage.trim(),
              item.frequency.trim(),
              item.duration.trim(),
              item.notes?.trim() ?? null,
            ],
          );
        }

        await recordAuditLog(client, {
          actorId: doctorId,
          actorRole: 'doctor',
          action: 'PRESCRIPTION_DRAFT_CREATED',
          resourceType: 'prescription',
          resourceId: rxId,
          ipAddress,
          metadata: { appointmentId: apt.id, version: 1, itemCount: input.items.length },
        });

        return (await fetchStructuredById(client, rxId))!;
      });
    },

    async updateDraft(
      doctorId: string,
      prescriptionId: string,
      input: {
        diagnosis?: string;
        generalInstructions?: string | null;
        items?: PrescriptionItemInput[];
      },
      ipAddress?: string,
    ) {
      return withTransaction(pool, async (client) => {
        const res = await client.query<{
          id: string;
          doctor_id: string;
          status: string;
        }>('SELECT id, doctor_id, status FROM prescriptions WHERE id = $1', [prescriptionId]);
        const rx = res.rows[0];
        if (!rx) {
          throw new NotFoundError('Prescription not found');
        }
        if (rx.doctor_id !== doctorId) {
          throw new ForbiddenError('Only the prescribing doctor can edit this prescription');
        }
        if (rx.status === 'issued') {
          throw new ConflictError(
            'Issued prescriptions are immutable; create a corrected version instead.',
            'PRESCRIPTION_IMMUTABLE',
          );
        }

        await client.query(
          `UPDATE prescriptions
           SET diagnosis = COALESCE($1, diagnosis),
               general_instructions = CASE WHEN $2::boolean THEN $3 ELSE general_instructions END,
               updated_at = now()
           WHERE id = $4`,
          [
            input.diagnosis?.trim() ?? null,
            input.generalInstructions !== undefined,
            input.generalInstructions ?? null,
            prescriptionId,
          ],
        );

        if (input.items) {
          await client.query('DELETE FROM prescription_items WHERE prescription_id = $1', [
            prescriptionId,
          ]);
          for (const item of input.items) {
            await client.query(
              `INSERT INTO prescription_items
                 (prescription_id, medication_name, dosage, frequency, duration, notes)
               VALUES ($1, $2, $3, $4, $5, $6)`,
              [
                prescriptionId,
                item.medicationName.trim(),
                item.dosage.trim(),
                item.frequency.trim(),
                item.duration.trim(),
                item.notes?.trim() ?? null,
              ],
            );
          }
        }

        await recordAuditLog(client, {
          actorId: doctorId,
          actorRole: 'doctor',
          action: 'PRESCRIPTION_DRAFT_UPDATED',
          resourceType: 'prescription',
          resourceId: prescriptionId,
          ipAddress,
        });

        return (await fetchStructuredById(client, prescriptionId))!;
      });
    },

    async issuePrescription(doctorId: string, prescriptionId: string, ipAddress?: string) {
      const issued = await withTransaction(pool, async (client) => {
        const res = await client.query<{
          id: string;
          doctor_id: string;
          patient_id: string;
          status: string;
          version: number;
          patient_email: string;
        }>(
          `SELECT p.id, p.doctor_id, p.patient_id, p.status, p.version, u.email AS patient_email
           FROM prescriptions p
           JOIN users u ON u.id = p.patient_id
           WHERE p.id = $1`,
          [prescriptionId],
        );
        const rx = res.rows[0];
        if (!rx) {
          throw new NotFoundError('Prescription not found');
        }
        if (rx.doctor_id !== doctorId) {
          throw new ForbiddenError('Only the prescribing doctor can issue this prescription');
        }
        if (rx.status === 'issued') {
          throw new ConflictError('Prescription is already issued', 'ALREADY_ISSUED');
        }

        const itemCount = await client.query<{ count: string }>(
          'SELECT count(*)::text AS count FROM prescription_items WHERE prescription_id = $1',
          [prescriptionId],
        );
        if (Number(itemCount.rows[0]?.count ?? 0) === 0) {
          throw new AppError(400, 'EMPTY_PRESCRIPTION', 'Add at least one medication before issuing');
        }

        await client.query(
          `UPDATE prescriptions
           SET status = 'issued', issued_at = now(), updated_at = now()
           WHERE id = $1`,
          [prescriptionId],
        );

        await recordAuditLog(client, {
          actorId: doctorId,
          actorRole: 'doctor',
          action: 'PRESCRIPTION_ISSUED',
          resourceType: 'prescription',
          resourceId: prescriptionId,
          ipAddress,
          metadata: { version: rx.version },
        });

        await insertNotification(client, {
          userId: rx.patient_id,
          type: 'prescription_issued',
          title: 'New prescription available',
          body: 'You have a new prescription in your Heli Care account. Log in to view it.',
          metadata: { prescriptionId },
        });

        const structured = (await fetchStructuredById(client, prescriptionId))!;
        return { structured, patientEmail: rx.patient_email };
      });

      await emailProvider.send(buildNewPrescriptionEmail(issued.patientEmail));
      return issued.structured;
    },

    async createCorrectionVersion(
      doctorId: string,
      priorPrescriptionId: string,
      input: {
        diagnosis: string;
        generalInstructions?: string;
        items: PrescriptionItemInput[];
        issueImmediately?: boolean;
      },
      ipAddress?: string,
    ) {
      let patientEmailToNotify: string | null = null;

      const created = await withTransaction(pool, async (client) => {
        const priorRes = await client.query<{
          id: string;
          appointment_id: string;
          patient_id: string;
          doctor_id: string;
          status: string;
          version: number;
          patient_email: string;
        }>(
          `SELECT p.id, p.appointment_id, p.patient_id, p.doctor_id, p.status, p.version,
                  u.email AS patient_email
           FROM prescriptions p
           JOIN users u ON u.id = p.patient_id
           WHERE p.id = $1`,
          [priorPrescriptionId],
        );
        const prior = priorRes.rows[0];
        if (!prior) {
          throw new NotFoundError('Original prescription not found');
        }
        if (prior.doctor_id !== doctorId) {
          throw new ForbiddenError('Only the prescribing doctor can correct this prescription');
        }
        if (prior.status !== 'issued') {
          throw new AppError(
            400,
            'NOT_ISSUED',
            'Only an issued prescription can be corrected via a new version; edit the draft directly.',
          );
        }

        const alreadySuperseded = await client.query(
          'SELECT id FROM prescriptions WHERE supersedes_id = $1',
          [prior.id],
        );
        if (alreadySuperseded.rowCount && alreadySuperseded.rowCount > 0) {
          throw new ConflictError(
            'A newer version already supersedes this prescription.',
            'ALREADY_SUPERSEDED',
          );
        }

        const nextVersion = prior.version + 1;
        // Always insert as draft while adding items so the DB trigger strictly
        // forbids inserting items into an already-issued prescription.
        const ins = await client.query<{ id: string }>(
          `INSERT INTO prescriptions
             (appointment_id, patient_id, doctor_id, status, version, supersedes_id,
              diagnosis, general_instructions, issued_at)
           VALUES ($1, $2, $3, 'draft', $4, $5, $6, $7, NULL)
           RETURNING id`,
          [
            prior.appointment_id,
            prior.patient_id,
            doctorId,
            nextVersion,
            prior.id,
            input.diagnosis.trim(),
            input.generalInstructions?.trim() ?? null,
          ],
        );
        const newId = ins.rows[0].id;

        for (const item of input.items) {
          await client.query(
            `INSERT INTO prescription_items
               (prescription_id, medication_name, dosage, frequency, duration, notes)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              newId,
              item.medicationName.trim(),
              item.dosage.trim(),
              item.frequency.trim(),
              item.duration.trim(),
              item.notes?.trim() ?? null,
            ],
          );
        }

        if (input.issueImmediately) {
          await client.query(
            `UPDATE prescriptions
             SET status = 'issued', issued_at = now(), updated_at = now()
             WHERE id = $1`,
            [newId],
          );
        }

        await recordAuditLog(client, {
          actorId: doctorId,
          actorRole: 'doctor',
          action: input.issueImmediately
            ? 'PRESCRIPTION_CORRECTION_ISSUED'
            : 'PRESCRIPTION_CORRECTION_DRAFTED',
          resourceType: 'prescription',
          resourceId: newId,
          ipAddress,
          metadata: { supersedesId: prior.id, version: nextVersion },
        });

        if (input.issueImmediately) {
          await insertNotification(client, {
            userId: prior.patient_id,
            type: 'prescription_issued',
            title: 'Updated prescription available',
            body: 'A corrected prescription has been issued to your Heli Care account. Log in to view it.',
            metadata: { prescriptionId: newId, version: nextVersion },
          });
          patientEmailToNotify = prior.patient_email;
        }

        return (await fetchStructuredById(client, newId))!;
      });

      if (patientEmailToNotify) {
        await emailProvider.send(buildNewPrescriptionEmail(patientEmailToNotify));
      }
      return created;
    },

    async getById(actor: AuthenticatedUser, prescriptionId: string, ipAddress?: string) {
      const structured = await fetchStructuredById(pool, prescriptionId);
      if (!structured) {
        throw new NotFoundError('Prescription not found');
      }

      if (actor.role === 'patient') {
        if (structured.patientId !== actor.id || structured.status !== 'issued') {
          await recordAuditLog(pool, {
            actorId: actor.id,
            actorRole: actor.role,
            action: 'PRESCRIPTION_ACCESS_DENIED',
            resourceType: 'prescription',
            resourceId: prescriptionId,
            ipAddress,
          });
          throw new ForbiddenError('You do not have access to this prescription');
        }
      } else if (actor.role === 'doctor') {
        if (structured.doctorId !== actor.id) {
          await recordAuditLog(pool, {
            actorId: actor.id,
            actorRole: actor.role,
            action: 'PRESCRIPTION_ACCESS_DENIED',
            resourceType: 'prescription',
            resourceId: prescriptionId,
            ipAddress,
          });
          throw new ForbiddenError('You do not have access to this prescription');
        }
      }

      await recordAuditLog(pool, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'PRESCRIPTION_READ',
        resourceType: 'prescription',
        resourceId: prescriptionId,
        ipAddress,
      });

      return structured;
    },

    async listForPatient(
      patientId: string,
      options: { page?: number; limit?: number },
      ipAddress?: string,
    ) {
      const { page, limit, offset } = normalizePagination(options.page, options.limit);
      const countRes = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM prescriptions
         WHERE patient_id = $1 AND status = 'issued'`,
        [patientId],
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const idsRes = await pool.query<{ id: string }>(
        `SELECT id FROM prescriptions
         WHERE patient_id = $1 AND status = 'issued'
         ORDER BY issued_at DESC, version DESC
         LIMIT $2 OFFSET $3`,
        [patientId, limit, offset],
      );

      const prescriptions = await fetchStructuredByIds(
        pool,
        idsRes.rows.map((r) => r.id),
      );

      await recordAuditLog(pool, {
        actorId: patientId,
        actorRole: 'patient',
        action: 'PRESCRIPTION_LIST_READ',
        resourceType: 'prescription',
        ipAddress,
        metadata: { count: prescriptions.length },
      });

      return {
        prescriptions,
        pagination: buildPaginationMeta(page, limit, total),
      };
    },

    async listForDoctor(
      doctorId: string,
      options: { page?: number; limit?: number; appointmentId?: string },
    ) {
      const { page, limit, offset } = normalizePagination(options.page, options.limit);
      const conditions = ['doctor_id = $1'];
      const values: unknown[] = [doctorId];
      if (options.appointmentId) {
        values.push(options.appointmentId);
        conditions.push(`appointment_id = $${values.length}`);
      }
      const where = conditions.join(' AND ');

      const countRes = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM prescriptions WHERE ${where}`,
        values,
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const idsRes = await pool.query<{ id: string }>(
        `SELECT id FROM prescriptions
         WHERE ${where}
         ORDER BY created_at DESC, version DESC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, limit, offset],
      );

      const prescriptions = await fetchStructuredByIds(
        pool,
        idsRes.rows.map((r) => r.id),
      );

      return {
        prescriptions,
        pagination: buildPaginationMeta(page, limit, total),
      };
    },
  };
}
