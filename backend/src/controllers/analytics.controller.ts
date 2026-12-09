import { NextFunction, Request, Response } from 'express';
import { createAnalyticsService } from '../services/analytics.service.js';

export function createAnalyticsController(service: ReturnType<typeof createAnalyticsService>) {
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
  };
}
