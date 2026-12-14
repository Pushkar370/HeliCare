import { RequestHandler, Router } from 'express';
import { z } from 'zod';
import { createAppointmentsController } from '../controllers/appointments.controller.js';
import { validate } from '../middleware/validate.js';
import { UserRole } from '../lib/tokens.js';

const idParams = z.object({ id: z.string().uuid('Invalid appointment ID') });
const statusEnum = z.enum([
  'booked',
  'confirmed',
  'in_progress',
  'completed',
  'cancelled',
  'no_show',
]);

const bookBody = z.object({
  doctorId: z.string().uuid('Invalid doctorId'),
  slotStart: z.string().datetime({ offset: true }),
  slotEnd: z.string().datetime({ offset: true }),
  mode: z.enum(['video', 'in_clinic']),
  reason: z.string().trim().max(500).default(''),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
});

const cancelBody = z
  .object({
    cancellationReason: z.string().trim().max(300).optional(),
  })
  .optional()
  .default({});

const rescheduleBody = z.object({
  slotStart: z.string().datetime({ offset: true }),
  slotEnd: z.string().datetime({ offset: true }),
});

const doctorUpdateStatusBody = z.object({
  status: statusEnum,
  cancellationReason: z.string().trim().max(300).optional(),
});

export function createAppointmentsRoutes(
  controller: ReturnType<typeof createAppointmentsController>,
  deps: {
    requireAuth: RequestHandler;
    requireRole: (...roles: UserRole[]) => RequestHandler;
  },
): Router {
  const router = Router();

  // Patient endpoints
  router.post(
    '/appointments',
    deps.requireAuth,
    deps.requireRole('patient'),
    validate({ body: bookBody }),
    controller.book,
  );
  router.get(
    '/patient/appointments',
    deps.requireAuth,
    deps.requireRole('patient'),
    validate({
      query: z.object({
        status: statusEnum.optional(),
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      }),
    }),
    controller.listPatient,
  );
  router.get(
    '/appointments/:id',
    deps.requireAuth,
    deps.requireRole('patient', 'doctor', 'admin'),
    validate({ params: idParams }),
    controller.getById,
  );
  router.patch(
    '/appointments/:id/cancel',
    deps.requireAuth,
    deps.requireRole('patient'),
    validate({ params: idParams, body: cancelBody }),
    controller.cancelPatient,
  );
  router.patch(
    '/appointments/:id/reschedule',
    deps.requireAuth,
    deps.requireRole('patient'),
    validate({ params: idParams, body: rescheduleBody }),
    controller.reschedulePatient,
  );

  // Doctor endpoints
  router.get(
    '/doctor/appointments',
    deps.requireAuth,
    deps.requireRole('doctor'),
    validate({
      query: z.object({
        status: statusEnum.optional(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      }),
    }),
    controller.listDoctor,
  );
  router.patch(
    '/doctor/appointments/:id/status',
    deps.requireAuth,
    deps.requireRole('doctor'),
    validate({ params: idParams, body: doctorUpdateStatusBody }),
    controller.updateStatusDoctor,
  );

  // Admin endpoint
  router.get(
    '/admin/appointments',
    deps.requireAuth,
    deps.requireRole('admin'),
    validate({
      query: z.object({
        status: statusEnum.optional(),
        doctorId: z.string().uuid().optional(),
        patientId: z.string().uuid().optional(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      }),
    }),
    controller.listAdmin,
  );

  return router;
}
