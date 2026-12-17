import { RequestHandler, Router } from 'express';
import { z } from 'zod';
import { createAnalyticsController } from '../controllers/analytics.controller.js';
import { UserRole } from '../lib/tokens.js';
import { validate } from '../middleware/validate.js';

export function createAnalyticsRoutes(
  controller: ReturnType<typeof createAnalyticsController>,
  deps: {
    requireAuth: RequestHandler;
    requireRole: (...roles: UserRole[]) => RequestHandler;
  },
): Router {
  const router = Router();

  router.get(
    '/admin/analytics',
    deps.requireAuth,
    deps.requireRole('admin'),
    validate({
      query: z.object({
        days: z.coerce.number().int().min(1).max(90).optional(),
      }),
    }),
    controller.getAdminAnalytics,
  );

  router.get(
    '/admin/system-health',
    deps.requireAuth,
    deps.requireRole('admin'),
    controller.getSystemHealth,
  );

  return router;
}
