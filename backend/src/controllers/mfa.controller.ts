import { NextFunction, Request, Response } from 'express';
import { createMfaService } from '../services/mfa.service.js';

export function createMfaController(mfaService: ReturnType<typeof createMfaService>) {
  return {
    async getStatus(req: Request, res: Response, next: NextFunction) {
      try {
        const status = await mfaService.getStatus(req.user!.id);
        res.status(200).json(status);
      } catch (err) {
        next(err);
      }
    },

    async beginSetup(req: Request, res: Response, next: NextFunction) {
      try {
        const setup = await mfaService.beginSetup(req.user!.id, req.ip);
        res.status(200).json(setup);
      } catch (err) {
        next(err);
      }
    },

    async confirmSetup(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await mfaService.confirmSetup(req.user!.id, req.body.code, req.ip);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async adminResetDoctorMfa(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await mfaService.adminResetDoctorMfa(
          req.user!.id,
          String(req.params.doctorId),
          req.body.currentPassword,
          req.body.totpCode,
          req.ip,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  };
}
