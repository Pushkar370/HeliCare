import { NextFunction, Request, Response } from 'express';
import { createAccessService } from '../services/access.service.js';

export function createAccessController(accessService: ReturnType<typeof createAccessService>) {
  return {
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
        const limit = typeof req.query.limit === 'number' ? req.query.limit : 50;
        const rows = await accessService.getAuditLogs(req.user!, limit, req.ip);
        res.status(200).json({ logs: rows });
      } catch (err) {
        next(err);
      }
    },
  };
}
