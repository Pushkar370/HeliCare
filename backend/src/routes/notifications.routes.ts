import { RequestHandler, Router } from 'express';
import { z } from 'zod';
import { createNotificationsController } from '../controllers/notifications.controller.js';
import { UserRole } from '../lib/tokens.js';
import { validate } from '../middleware/validate.js';

const idParams = z.object({ id: z.string().uuid('Invalid notification ID') });

export function createNotificationsRoutes(
  controller: ReturnType<typeof createNotificationsController>,
  deps: {
    requireAuth: RequestHandler;
    requireRole: (...roles: UserRole[]) => RequestHandler;
  },
): Router {
  const router = Router();

  router.get(
    '/notifications',
    deps.requireAuth,
    deps.requireRole('patient', 'doctor', 'admin'),
    validate({
      query: z.object({
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
        unreadOnly: z
          .enum(['true', 'false'])
          .transform((v) => v === 'true')
          .optional(),
      }),
    }),
    controller.listForUser,
  );

  router.get(
    '/notifications/unread-count',
    deps.requireAuth,
    deps.requireRole('patient', 'doctor', 'admin'),
    controller.getUnreadCount,
  );

  router.patch(
    '/notifications/read-all',
    deps.requireAuth,
    deps.requireRole('patient', 'doctor', 'admin'),
    controller.markAllRead,
  );

  router.patch(
    '/notifications/:id/read',
    deps.requireAuth,
    deps.requireRole('patient', 'doctor', 'admin'),
    validate({ params: idParams }),
    controller.markRead,
  );

  return router;
}
