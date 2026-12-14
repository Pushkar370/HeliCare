import { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/errors.js';
import { sanitizeUploadFilename } from '../lib/storage.js';
import { createReportsService } from '../services/reports.service.js';

export function createReportsController(service: ReturnType<typeof createReportsService>) {
  return {
    async uploadReport(req: Request, res: Response, next: NextFunction) {
      try {
        if (!req.file) {
          throw new AppError(400, 'FILE_REQUIRED', 'A file upload in field "file" is required');
        }
        const report = await service.uploadReport(
          req.user!,
          {
            fileBuffer: req.file.buffer,
            mimeType: req.file.mimetype,
            originalName: req.file.originalname,
            sizeBytes: req.file.size,
            patientId: typeof req.body?.patientId === 'string' ? req.body.patientId : undefined,
            appointmentId:
              typeof req.body?.appointmentId === 'string' ? req.body.appointmentId : undefined,
          },
          req.ip,
        );
        res.status(201).json({ report });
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

    async listPatientReportsForDoctor(req: Request, res: Response, next: NextFunction) {
      try {
        const q = req.query as Record<string, unknown>;
        const result = await service.listPatientReportsForDoctor(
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

    async issueSignedDownloadUrl(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await service.issueSignedDownloadUrl(
          req.user!,
          String(req.params.id),
          req.ip,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async downloadWithSignedToken(req: Request, res: Response, next: NextFunction) {
      try {
        const token = typeof req.query.token === 'string' ? req.query.token : undefined;
        const result = await service.downloadWithSignedToken(
          String(req.params.id),
          token,
          req.ip,
        );
        const safeName = sanitizeUploadFilename(result.originalName);
        res.setHeader('Content-Type', result.mimeType);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
        res.setHeader('Cache-Control', 'private, no-store');
        res.status(200).send(result.buffer);
      } catch (err) {
        next(err);
      }
    },
  };
}
