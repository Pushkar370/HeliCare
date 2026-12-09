import { RequestHandler, Router } from 'express';
import { z } from 'zod';
import { createAccessController } from '../controllers/access.controller.js';
import { validate } from '../middleware/validate.js';
import { UserRole } from '../lib/tokens.js';

const patientParamsSchema = z.object({
  patientId: z.string().uuid('patientId must be a valid UUID'),
});

const auditQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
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
