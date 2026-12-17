import { Router } from 'express';
import { createHealthController } from '../controllers/health.controller.js';

export function createHealthRoutes(controller: ReturnType<typeof createHealthController>): Router {
  const router = Router();
  router.get('/', controller.liveness);
  return router;
}

export function createReadyRoutes(controller: ReturnType<typeof createHealthController>): Router {
  const router = Router();
  router.get('/', controller.readiness);
  return router;
}
