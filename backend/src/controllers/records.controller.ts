import { NextFunction, Request, Response } from 'express';
import { createRecordsService } from '../services/records.service.js';

export function createRecordsController(service: ReturnType<typeof createRecordsService>) {
  return {
    async createRecord(req: Request, res: Response, next: NextFunction) {
      try {
        const record = await service.createRecord(req.user!.id, req.body, req.ip);
        res.status(201).json({ record });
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

    async listPatientRecordsForDoctor(req: Request, res: Response, next: NextFunction) {
      try {
        const q = req.query as Record<string, unknown>;
        const result = await service.listPatientRecordsForDoctor(
          req.user!.id,
          String(req.params.patientId),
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

    async getById(req: Request, res: Response, next: NextFunction) {
      try {
        const record = await service.getById(req.user!, String(req.params.id), req.ip);
        res.status(200).json({ record });
      } catch (err) {
        next(err);
      }
    },
  };
}
