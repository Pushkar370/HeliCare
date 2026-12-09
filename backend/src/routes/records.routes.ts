import { RequestHandler, Router } from 'express';
import { z } from 'zod';
import { createRecordsController } from '../controllers/records.controller.js';
import { UserRole } from '../lib/tokens.js';
import { validate } from '../middleware/validate.js';

const idParams = z.object({ id: z.string().uuid('Invalid record ID') });
const patientIdParams = z.object({ patientId: z.string().uuid('Invalid patient ID') });

const createRecordBody = z.object({
  appointmentId: z.string().uuid('Invalid appointmentId'),
  recordType: z.enum(['consultation_note', 'vitals', 'lab_summary']),
  title: z.string().trim().min(2).max(160),
  diagnosis: z.string().trim().max(500).optional(),
  clinicalNotes: z.string().trim().min(2).max(4000),
  vitals: z.record(z.string(), z.unknown()).optional(),
});

const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export function createRecordsRoutes(
  controller: ReturnType<typeof createRecordsController>,
  deps: {
    requireAuth: RequestHandler;
    requireRole: (...roles: UserRole[]) => RequestHandler;
  },
): Router {
  const router = Router();

  router.post(
    '/doctor/records',
    deps.requireAuth,
    deps.requireRole('doctor'),
    validate({ body: createRecordBody }),
    controller.createRecord,
  );

  router.get(
    '/doctor/patients/:patientId/records',
    deps.requireAuth,
    deps.requireRole('doctor'),
    validate({ params: patientIdParams, query: paginationQuery }),
    controller.listPatientRecordsForDoctor,
  );

  router.get(
    '/patient/records',
    deps.requireAuth,
    deps.requireRole('patient'),
    validate({ query: paginationQuery }),
    controller.listForPatient,
  );

  router.get(
    '/records/:id',
    deps.requireAuth,
    deps.requireRole('patient', 'doctor'),
    validate({ params: idParams }),
    controller.getById,
  );

  return router;
}
