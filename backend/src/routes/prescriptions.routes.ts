import { RequestHandler, Router } from 'express';
import { z } from 'zod';
import { createPrescriptionsController } from '../controllers/prescriptions.controller.js';
import { UserRole } from '../lib/tokens.js';
import { validate } from '../middleware/validate.js';

const idParams = z.object({ id: z.string().uuid('Invalid prescription ID') });

const itemSchema = z.object({
  medicationName: z.string().trim().min(1).max(160),
  dosage: z.string().trim().min(1).max(100),
  frequency: z.string().trim().min(1).max(120),
  duration: z.string().trim().min(1).max(100),
  notes: z.string().trim().max(300).optional(),
});

const createDraftBody = z.object({
  appointmentId: z.string().uuid('Invalid appointmentId'),
  diagnosis: z.string().trim().min(2).max(500),
  generalInstructions: z.string().trim().max(1000).optional(),
  items: z.array(itemSchema).min(1).max(20),
});

const updateDraftBody = z
  .strictObject({
    diagnosis: z.string().trim().min(2).max(500).optional(),
    generalInstructions: z.string().trim().max(1000).nullable().optional(),
    items: z.array(itemSchema.strict()).min(1).max(20).optional(),
  })
  .refine(
    (b) =>
      b.diagnosis !== undefined ||
      b.generalInstructions !== undefined ||
      b.items !== undefined,
    { message: 'At least one field is required to update a draft' },
  );

const correctionBody = z.object({
  diagnosis: z.string().trim().min(2).max(500),
  generalInstructions: z.string().trim().max(1000).optional(),
  items: z.array(itemSchema).min(1).max(20),
  issueImmediately: z.boolean().optional(),
});

const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export function createPrescriptionsRoutes(
  controller: ReturnType<typeof createPrescriptionsController>,
  deps: {
    requireAuth: RequestHandler;
    requireRole: (...roles: UserRole[]) => RequestHandler;
  },
): Router {
  const router = Router();

  router.post(
    '/doctor/prescriptions',
    deps.requireAuth,
    deps.requireRole('doctor'),
    validate({ body: createDraftBody }),
    controller.createDraft,
  );

  router.patch(
    '/doctor/prescriptions/:id',
    deps.requireAuth,
    deps.requireRole('doctor'),
    validate({ params: idParams, body: updateDraftBody }),
    controller.updateDraft,
  );

  router.post(
    '/doctor/prescriptions/:id/issue',
    deps.requireAuth,
    deps.requireRole('doctor'),
    validate({ params: idParams }),
    controller.issuePrescription,
  );

  router.post(
    '/doctor/prescriptions/:id/correct',
    deps.requireAuth,
    deps.requireRole('doctor'),
    validate({ params: idParams, body: correctionBody }),
    controller.createCorrectionVersion,
  );

  router.get(
    '/doctor/prescriptions',
    deps.requireAuth,
    deps.requireRole('doctor'),
    validate({
      query: paginationQuery.extend({
        appointmentId: z.string().uuid().optional(),
      }),
    }),
    controller.listForDoctor,
  );

  router.get(
    '/patient/prescriptions',
    deps.requireAuth,
    deps.requireRole('patient'),
    validate({ query: paginationQuery }),
    controller.listForPatient,
  );

  router.get(
    '/prescriptions/:id',
    deps.requireAuth,
    deps.requireRole('patient', 'doctor'),
    validate({ params: idParams }),
    controller.getById,
  );

  return router;
}
