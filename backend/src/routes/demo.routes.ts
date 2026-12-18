import { RequestHandler, Router } from 'express';
import { z } from 'zod';
import { createDemoController } from '../controllers/demo.controller.js';
import { validate } from '../middleware/validate.js';

const demoLoginSchema = z.object({
  role: z.enum(['patient', 'doctor', 'admin']),
});

export function createDemoRoutes(
  controller: ReturnType<typeof createDemoController>,
  deps: { loginRateLimiter: RequestHandler; statusRateLimiter: RequestHandler },
): Router {
  const router = Router();
  router.get('/status', deps.statusRateLimiter, controller.status);
  router.post('/login', deps.loginRateLimiter, validate({ body: demoLoginSchema }), controller.login);
  return router;
}
