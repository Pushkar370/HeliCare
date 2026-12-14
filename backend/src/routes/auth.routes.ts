import { Router } from 'express';
import { z } from 'zod';
import { createAuthController } from '../controllers/auth.controller.js';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../lib/password.js';
import { validate } from '../middleware/validate.js';
import type { RequestHandler } from 'express';

const registerSchema = z.object({
  email: z.string().email().max(254),
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
    .max(PASSWORD_MAX_LENGTH),
  fullName: z.string().trim().min(2).max(120),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  phone: z.string().trim().min(7).max(20).optional(),
  acceptDataProcessing: z.literal(true, {
    message: 'Data processing consent is required',
  }),
  acceptTelehealthTerms: z.literal(true, {
    message: 'Telehealth terms consent is required',
  }),
});

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});

const acceptInviteSchema = z.object({
  token: z.string().trim().min(16, 'Invalid invite token').max(256),
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
    .max(PASSWORD_MAX_LENGTH),
});

const emailOnlySchema = z.object({
  email: z.string().email().max(254),
});

const tokenOnlySchema = z.object({
  token: z.string().trim().min(16, 'Invalid token').max(256),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(16, 'Invalid reset token').max(256),
  newPassword: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
    .max(PASSWORD_MAX_LENGTH),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(PASSWORD_MAX_LENGTH),
  newPassword: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
    .max(PASSWORD_MAX_LENGTH),
});

const sessionIdParam = z.object({
  id: z.string().uuid('Invalid session ID'),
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
  router.get('/sessions', deps.requireAuth, controller.listSessions);
  router.delete(
    '/sessions/:id',
    deps.requireAuth,
    validate({ params: sessionIdParam }),
    controller.revokeSession,
  );
  router.post('/logout-all', deps.requireAuth, controller.logoutAll);
  router.post(
    '/change-password',
    deps.requireAuth,
    validate({ body: changePasswordSchema }),
    controller.changePassword,
  );

  return router;
}
