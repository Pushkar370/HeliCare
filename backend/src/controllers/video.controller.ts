import { NextFunction, Request, Response } from 'express';
import { createVideoService } from '../services/video.service.js';

export function createVideoController(service: ReturnType<typeof createVideoService>) {
  return {
    async join(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await service.joinRoom(req.user!, String(req.params.id), req.ip);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async heartbeat(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await service.heartbeat(req.user!, String(req.params.id), req.ip);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async status(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await service.getRoomStatus(req.user!, String(req.params.id), req.ip);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async leave(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await service.leaveRoom(req.user!, String(req.params.id), req.ip);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  };
}
