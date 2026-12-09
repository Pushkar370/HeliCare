import { Router } from 'express';
import { createHealthController } from '../controllers/health.controller.js';

export function createHealthRoutes(controller: ReturnType<typeof createHealthController>): Router {
  const router = Router();
  router.get('/', controller.check);
  return router;
}
