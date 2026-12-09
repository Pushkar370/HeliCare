import { Router } from 'express';
import { z } from 'zod';
import { createAuthController } from '../controllers/auth.controller.js';
import { validate } from '../middleware/validate.js';
import type { RequestHandler } from 'express';

const registerSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  fullName: z.string().trim().min(2).max(120),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  phone: z.string().trim().min(7).max(20).optional(),
  acceptDataProcessing: z.literal(true, {
    errorMap: () => ({ message: 'Data processing consent is required' }),
  }),
  acceptTelehealthTerms: z.literal(true, {
    errorMap: () => ({ message: 'Telehealth terms consent is required' }),
  }),
});

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(128),
});

const acceptInviteSchema = z.object({
  token: z.string().trim().min(16, 'Invalid invite token').max(256),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

const emailOnlySchema = z.object({
  email: z.string().email().max(254),
});

const tokenOnlySchema = z.object({
  token: z.string().trim().min(16, 'Invalid token').max(256),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(16, 'Invalid reset token').max(256),
  newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export function createAuthRoutes(
  controller: ReturnType<typeof createAuthController>,
  deps: {
    requireAuth: RequestHandler;
    csrfProtection: RequestHandler;
    loginRateLimiter: RequestHandler;
  },
): Router {
  const router = Router();

  router.post(
    '/register',
    deps.loginRateLimiter,
    validate({ body: registerSchema }),
    controller.register,
  );
  router.post(
    '/login',
    deps.loginRateLimiter,
    validate({ body: loginSchema }),
    controller.login,
  );
  router.post('/refresh', deps.csrfProtection, controller.refresh);
  router.post('/logout', deps.csrfProtection, controller.logout);
  router.post(
    '/accept-invite',
    deps.loginRateLimiter,
    validate({ body: acceptInviteSchema }),
    controller.acceptInvite,
  );
  router.post(
    '/request-verification',
    deps.loginRateLimiter,
    validate({ body: emailOnlySchema }),
    controller.requestVerification,
  );
  router.post(
    '/verify-email',
    deps.loginRateLimiter,
    validate({ body: tokenOnlySchema }),
    controller.verifyEmail,
  );
  router.post(
    '/forgot-password',
    deps.loginRateLimiter,
    validate({ body: emailOnlySchema }),
    controller.forgotPassword,
  );
  router.post(
    '/reset-password',
    deps.loginRateLimiter,
    validate({ body: resetPasswordSchema }),
    controller.resetPassword,
  );
  router.get('/me', deps.requireAuth, controller.me);

  return router;
}
