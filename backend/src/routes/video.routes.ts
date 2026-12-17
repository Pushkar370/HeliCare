import { RequestHandler, Router } from 'express';
import { z } from 'zod';
import { createVideoController } from '../controllers/video.controller.js';
import { UserRole } from '../lib/tokens.js';
import { validate } from '../middleware/validate.js';

const idParams = z.object({ id: z.string().uuid('Invalid appointment ID') });

export function createVideoRoutes(
  controller: ReturnType<typeof createVideoController>,
  deps: {
    requireAuth: RequestHandler;
    requireRole: (...roles: UserRole[]) => RequestHandler;
    videoJoinRateLimiter: RequestHandler;
    videoJoinGlobalRateLimiter?: RequestHandler;
  },
): Router {
  const router = Router();
  const joinLimiters = deps.videoJoinGlobalRateLimiter
    ? [deps.videoJoinRateLimiter, deps.videoJoinGlobalRateLimiter]
    : [deps.videoJoinRateLimiter];

  router.post(
    '/appointments/:id/video/join',
    deps.requireAuth,
    deps.requireRole('patient', 'doctor'),
    ...joinLimiters,
    validate({ params: idParams }),
    controller.join,
  );

  router.post(
    '/appointments/:id/video/heartbeat',
    deps.requireAuth,
    deps.requireRole('patient', 'doctor'),
    deps.videoJoinRateLimiter,
    validate({ params: idParams }),
    controller.heartbeat,
  );

  router.get(
    '/appointments/:id/video/status',
    deps.requireAuth,
    deps.requireRole('patient', 'doctor'),
    validate({ params: idParams }),
    controller.status,
  );

  router.post(
    '/appointments/:id/video/leave',
    deps.requireAuth,
    deps.requireRole('patient', 'doctor'),
    validate({ params: idParams }),
    controller.leave,
  );

  return router;
}
