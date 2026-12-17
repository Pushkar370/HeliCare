import { NextFunction, Request, Response } from 'express';
import { createAnalyticsService } from '../services/analytics.service.js';
import { createSystemService } from '../services/system.service.js';

export function createAnalyticsController(
  service: ReturnType<typeof createAnalyticsService>,
  systemService?: ReturnType<typeof createSystemService>,
) {
  return {
    async getAdminAnalytics(req: Request, res: Response, next: NextFunction) {
      try {
        const q = req.query as Record<string, unknown>;
        const days = typeof q.days === 'number' ? q.days : 30;
        const analytics = await service.getAdminAnalytics(days);
        res.status(200).json({ analytics });
      } catch (err) {
        next(err);
      }
    },

    async getSystemHealth(_req: Request, res: Response, next: NextFunction) {
      try {
        if (!systemService) {
          res.status(503).json({ error: { code: 'SYSTEM_UNAVAILABLE', message: 'System service unavailable', details: [] } });
          return;
        }
        const system = await systemService.getSystemHealth();
        res.status(200).json({ system });
      } catch (err) {
        next(err);
      }
    },
  };
}
