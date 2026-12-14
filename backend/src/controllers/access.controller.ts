import { NextFunction, Request, Response } from 'express';
import { createAccessService } from '../services/access.service.js';

export function createAccessController(accessService: ReturnType<typeof createAccessService>) {
  return {
    async getOwnPatientProfile(req: Request, res: Response, next: NextFunction) {
      try {
        const profile = await accessService.getOwnPatientProfile(req.user!.id, req.ip);
        res.status(200).json({ profile });
      } catch (err) {
        next(err);
      }
    },

    async updateOwnPatientProfile(req: Request, res: Response, next: NextFunction) {
      try {
        const profile = await accessService.updateOwnPatientProfile(
          req.user!.id,
          req.body,
          req.ip,
        );
        res.status(200).json({ profile });
      } catch (err) {
        next(err);
      }
    },

    async getPatientSummary(req: Request, res: Response, next: NextFunction) {
      try {
        const data = await accessService.getPatientSummary(
          req.user!,
          String(req.params.patientId),
          req.ip,
        );
        res.status(200).json({ patient: data });
      } catch (err) {
        next(err);
      }
    },

    async getDoctorStatus(req: Request, res: Response, next: NextFunction) {
      try {
        const data = await accessService.getDoctorWorkspaceStatus(req.user!);
        res.status(200).json({ doctor: data });
      } catch (err) {
        next(err);
      }
    },

    async getAuditLogs(req: Request, res: Response, next: NextFunction) {
      try {
        const q = req.query as Record<string, unknown>;
        const result = await accessService.getAuditLogs(
          req.user!,
          {
            page: typeof q.page === 'number' ? q.page : undefined,
            limit: typeof q.limit === 'number' ? q.limit : undefined,
            action: typeof q.action === 'string' ? q.action : undefined,
            actorRole: typeof q.actorRole === 'string' ? q.actorRole : undefined,
          },
          req.ip,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  };
}
