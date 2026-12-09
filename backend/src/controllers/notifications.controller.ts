import { NextFunction, Request, Response } from 'express';
import { createNotificationsService } from '../services/notifications.service.js';

export function createNotificationsController(
  service: ReturnType<typeof createNotificationsService>,
) {
  return {
    async listForUser(req: Request, res: Response, next: NextFunction) {
      try {
        const q = req.query as Record<string, unknown>;
        const result = await service.listForUser(req.user!.id, {
          page: typeof q.page === 'number' ? q.page : undefined,
          limit: typeof q.limit === 'number' ? q.limit : undefined,
          unreadOnly: q.unreadOnly === true,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async getUnreadCount(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await service.getUnreadCount(req.user!.id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async markRead(req: Request, res: Response, next: NextFunction) {
      try {
        const notification = await service.markRead(req.user!.id, String(req.params.id));
        res.status(200).json({ notification });
      } catch (err) {
        next(err);
      }
    },

    async markAllRead(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await service.markAllRead(req.user!.id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  };
}
