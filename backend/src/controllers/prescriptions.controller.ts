import { NextFunction, Request, Response } from 'express';
import { createPrescriptionsService } from '../services/prescriptions.service.js';

export function createPrescriptionsController(
  service: ReturnType<typeof createPrescriptionsService>,
) {
  return {
    async createDraft(req: Request, res: Response, next: NextFunction) {
      try {
        const prescription = await service.createDraft(req.user!.id, req.body, req.ip);
        res.status(201).json({ prescription });
      } catch (err) {
        next(err);
      }
    },

    async updateDraft(req: Request, res: Response, next: NextFunction) {
      try {
        const prescription = await service.updateDraft(
          req.user!.id,
          String(req.params.id),
          req.body,
          req.ip,
        );
        res.status(200).json({ prescription });
      } catch (err) {
        next(err);
      }
    },

    async issuePrescription(req: Request, res: Response, next: NextFunction) {
      try {
        const prescription = await service.issuePrescription(
          req.user!.id,
          String(req.params.id),
          req.ip,
        );
        res.status(200).json({ prescription });
      } catch (err) {
        next(err);
      }
    },

    async createCorrectionVersion(req: Request, res: Response, next: NextFunction) {
      try {
        const prescription = await service.createCorrectionVersion(
          req.user!.id,
          String(req.params.id),
          req.body,
          req.ip,
        );
        res.status(201).json({ prescription });
      } catch (err) {
        next(err);
      }
    },

    async getById(req: Request, res: Response, next: NextFunction) {
      try {
        const prescription = await service.getById(
          req.user!,
          String(req.params.id),
          req.ip,
        );
        res.status(200).json({ prescription });
      } catch (err) {
        next(err);
      }
    },

    async listForPatient(req: Request, res: Response, next: NextFunction) {
      try {
        const q = req.query as Record<string, unknown>;
        const result = await service.listForPatient(
          req.user!.id,
          {
            page: typeof q.page === 'number' ? q.page : undefined,
            limit: typeof q.limit === 'number' ? q.limit : undefined,
          },
          req.ip,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async listForDoctor(req: Request, res: Response, next: NextFunction) {
      try {
        const q = req.query as Record<string, unknown>;
        const result = await service.listForDoctor(req.user!.id, {
          page: typeof q.page === 'number' ? q.page : undefined,
          limit: typeof q.limit === 'number' ? q.limit : undefined,
          appointmentId: typeof q.appointmentId === 'string' ? q.appointmentId : undefined,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  };
}
