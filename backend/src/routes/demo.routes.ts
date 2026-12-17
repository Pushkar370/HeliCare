import { RequestHandler, Router } from 'express';
import { z } from 'zod';
import { createDemoController } from '../controllers/demo.controller.js';
import { validate } from '../middleware/validate.js';

const demoLoginSchema = z.object({
  role: z.enum(['patient', 'doctor', 'admin']),
});

export function createDemoRoutes(
  controller: ReturnType<typeof createDemoController>,
  deps: { rateLimiter: RequestHandler },
): Router {
  const router = Router();
  router.get('/status', deps.rateLimiter, controller.status);
  router.post('/login', deps.rateLimiter, validate({ body: demoLoginSchema }), controller.login);
  return router;
}
