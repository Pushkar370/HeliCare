import { RequestHandler, Router } from 'express';
import { z } from 'zod';
import { createAuthController } from '../controllers/auth.controller.js';
import { createMfaController } from '../controllers/mfa.controller.js';
import { UserRole } from '../lib/tokens.js';
import { validate } from '../middleware/validate.js';

const verifyCodeBody = z.object({
  code: z.string().trim().min(4).max(32),
});

const challengeBody = z.object({
  challengeToken: z.string().min(16).max(2048),
  code: z.string().trim().min(4).max(32),
});

const doctorIdParams = z.object({
  doctorId: z.string().uuid('Invalid doctor ID'),
});

const resetDoctorMfaBody = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(128),
  totpCode: z.string().trim().min(4).max(32).optional(),
});

export function createMfaRoutes(
  controller: ReturnType<typeof createMfaController>,
  authController: ReturnType<typeof createAuthController>,
  deps: {
    requireAuth: RequestHandler;
    requireRole: (...roles: UserRole[]) => RequestHandler;
    mfaRateLimiter: RequestHandler;
    loginRateLimiter: RequestHandler;
  },
): Router {
  const router = Router();

  router.get('/auth/mfa/status', deps.requireAuth, controller.getStatus);
  router.post('/auth/mfa/setup', deps.requireAuth, controller.beginSetup);
  router.post(
    '/auth/mfa/verify-setup',
    deps.requireAuth,
    deps.mfaRateLimiter,
    validate({ body: verifyCodeBody }),
    controller.confirmSetup,
  );
  router.post(
    '/auth/mfa/challenge',
    deps.loginRateLimiter,
    deps.mfaRateLimiter,
    validate({ body: challengeBody }),
    authController.completeMfaLogin,
  );

  router.post(
    '/admin/doctors/:doctorId/mfa-reset',
    deps.requireAuth,
    deps.requireRole('admin'),
    deps.mfaRateLimiter,
    validate({ params: doctorIdParams, body: resetDoctorMfaBody }),
    controller.adminResetDoctorMfa,
  );

  return router;
}
