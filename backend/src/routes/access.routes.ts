import { RequestHandler, Router } from 'express';
import { z } from 'zod';
import { createAccessController } from '../controllers/access.controller.js';
import { validate } from '../middleware/validate.js';
import { UserRole } from '../lib/tokens.js';

const patientParamsSchema = z.object({
  patientId: z.string().uuid('patientId must be a valid UUID'),
});

const auditQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  action: z.string().trim().max(80).optional(),
  actorRole: z.enum(['patient', 'doctor', 'admin', 'anonymous', 'system', 'authorized_token']).optional(),
});

const updatePatientProfileBody = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  gender: z.string().trim().max(30).nullable().optional(),
  phone: z.string().trim().min(7).max(20).nullable().optional(),
  bloodGroup: z.string().trim().max(10).nullable().optional(),
  allergies: z.string().trim().max(500).nullable().optional(),
  emergencyContact: z.string().trim().max(120).nullable().optional(),
});

export function createAccessRoutes(
  controller: ReturnType<typeof createAccessController>,
  deps: {
    requireAuth: RequestHandler;
    requireRole: (...roles: UserRole[]) => RequestHandler;
  },
): Router {
  const router = Router();

  router.get(
    '/patient/profile',
    deps.requireAuth,
    deps.requireRole('patient'),
    controller.getOwnPatientProfile,
  );

  router.patch(
    '/patient/profile',
    deps.requireAuth,
    deps.requireRole('patient'),
    validate({ body: updatePatientProfileBody }),
    controller.updateOwnPatientProfile,
  );

  router.get(
    '/patients/:patientId/summary',
    deps.requireAuth,
    deps.requireRole('patient', 'doctor', 'admin'),
    validate({ params: patientParamsSchema }),
    controller.getPatientSummary,
  );

  router.get(
    '/doctor/workspace-status',
    deps.requireAuth,
    deps.requireRole('doctor'),
    controller.getDoctorStatus,
  );

  router.get(
    '/admin/audit-logs',
    deps.requireAuth,
    deps.requireRole('admin'),
    validate({ query: auditQuerySchema }),
    controller.getAuditLogs,
  );

  return router;
}
