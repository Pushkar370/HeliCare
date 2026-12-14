import { RequestHandler, Router } from 'express';
import { z } from 'zod';
import { createDoctorsController } from '../controllers/doctors.controller.js';
import { validate } from '../middleware/validate.js';
import { UserRole } from '../lib/tokens.js';

const uuidParam = (key: string) => z.object({ [key]: z.string().uuid(`Invalid ${key}`) });
const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;

const listDoctorsQuery = z.object({
  specialty: z.string().trim().max(80).optional(),
  language: z.string().trim().max(40).optional(),
  search: z.string().trim().max(100).optional(),
  maxFee: z.coerce.number().int().min(0).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

const slotsQuery = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format').optional(),
  days: z.coerce.number().int().min(1).max(14).optional(),
});

const updateDoctorProfileBody = z.object({
  specialty: z.string().trim().min(2).max(80).optional(),
  qualifications: z.string().trim().min(2).max(160).optional(),
  consultationFeeInr: z.number().int().min(0).max(50000).optional(),
  languages: z.array(z.string().trim().min(1).max(40)).min(1).max(10).optional(),
  bio: z.string().trim().max(1000).optional(),
});

const replaceAvailabilityBody = z.object({
  rules: z
    .array(
      z.object({
        dayOfWeek: z.number().int().min(0).max(6),
        startTime: z.string().regex(hhmmRegex, 'Use HH:MM 24h format'),
        endTime: z.string().regex(hhmmRegex, 'Use HH:MM 24h format'),
        slotDurationMin: z.union([
          z.literal(15),
          z.literal(20),
          z.literal(30),
          z.literal(45),
          z.literal(60),
        ]),
        isActive: z.boolean().optional(),
      }),
    )
    .max(42),
});

const addTimeOffBody = z.object({
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }),
  reason: z.string().trim().max(250).optional(),
});

const adminCreateDoctorBody = z.object({
  email: z.string().email().max(254),
  fullName: z.string().trim().min(2).max(120),
  specialty: z.string().trim().min(2).max(80),
  qualifications: z.string().trim().min(2).max(160),
  licenseNumber: z.string().trim().min(3).max(60),
  experienceYears: z.number().int().min(0).max(80),
  consultationFeeInr: z.number().int().min(0).max(50000),
  languages: z.array(z.string().trim().min(1).max(40)).min(1).max(10).optional(),
  bio: z.string().trim().max(1000).optional(),
  isVerified: z.boolean().optional(),
  inviteExpiresHours: z.number().int().min(1).max(168).optional(),
});

export function createDoctorsRoutes(
  controller: ReturnType<typeof createDoctorsController>,
  deps: {
    requireAuth: RequestHandler;
    requireRole: (...roles: UserRole[]) => RequestHandler;
    publicRateLimiter: RequestHandler;
  },
): Router {
  const router = Router();

  // Public patient-safe discovery (rate-limited)
  router.get(
    '/doctors',
    deps.publicRateLimiter,
    validate({ query: listDoctorsQuery }),
    controller.listPublic,
  );
  router.get(
    '/doctors/:doctorId',
    deps.publicRateLimiter,
    validate({ params: uuidParam('doctorId') }),
    controller.getPublic,
  );
  router.get(
    '/doctors/:doctorId/slots',
    deps.publicRateLimiter,
    validate({ params: uuidParam('doctorId'), query: slotsQuery }),
    controller.getSlots,
  );

  // Doctor self-management
  router.get(
    '/doctor/profile',
    deps.requireAuth,
    deps.requireRole('doctor'),
    controller.getOwnProfile,
  );
  router.patch(
    '/doctor/profile',
    deps.requireAuth,
    deps.requireRole('doctor'),
    validate({ body: updateDoctorProfileBody }),
    controller.updateOwnProfile,
  );
  router.get(
    '/doctor/availability',
    deps.requireAuth,
    deps.requireRole('doctor'),
    controller.getOwnAvailability,
  );
  router.put(
    '/doctor/availability',
    deps.requireAuth,
    deps.requireRole('doctor'),
    validate({ body: replaceAvailabilityBody }),
    controller.replaceOwnAvailability,
  );
  router.post(
    '/doctor/time-off',
    deps.requireAuth,
    deps.requireRole('doctor'),
    validate({ body: addTimeOffBody }),
    controller.addTimeOff,
  );
  router.delete(
    '/doctor/time-off/:id',
    deps.requireAuth,
    deps.requireRole('doctor'),
    validate({ params: uuidParam('id') }),
    controller.deleteTimeOff,
  );

  // Admin doctor onboarding & lifecycle
  router.post(
    '/admin/doctors',
    deps.requireAuth,
    deps.requireRole('admin'),
    validate({ body: adminCreateDoctorBody }),
    controller.adminCreateDoctor,
  );
  router.get(
    '/admin/doctors',
    deps.requireAuth,
    deps.requireRole('admin'),
    validate({
      query: z.object({
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      }),
    }),
    controller.adminListDoctors,
  );
  router.patch(
    '/admin/doctors/:doctorId/verify',
    deps.requireAuth,
    deps.requireRole('admin'),
    validate({
      params: uuidParam('doctorId'),
      body: z.object({ isVerified: z.boolean() }),
    }),
    controller.adminVerifyDoctor,
  );
  router.patch(
    '/admin/doctors/:doctorId/status',
    deps.requireAuth,
    deps.requireRole('admin'),
    validate({
      params: uuidParam('doctorId'),
      body: z.object({
        isActive: z.boolean(),
        currentPassword: z.string().min(1).max(128).optional(),
        totpCode: z.string().trim().min(4).max(32).optional(),
      }),
    }),
    controller.adminSetDoctorStatus,
  );

  return router;
}
