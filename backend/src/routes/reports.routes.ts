import { NextFunction, Request, RequestHandler, Response, Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { createReportsController } from '../controllers/reports.controller.js';
import { AppError } from '../lib/errors.js';
import { UserRole } from '../lib/tokens.js';
import { validate } from '../middleware/validate.js';

const idParams = z.object({ id: z.string().uuid('Invalid report ID') });
const uploadBody = z.object({
  patientId: z.string().uuid('Invalid patientId').optional(),
  appointmentId: z.string().uuid('Invalid appointmentId').optional(),
});

export function createReportsRoutes(
  controller: ReturnType<typeof createReportsController>,
  deps: {
    requireAuth: RequestHandler;
    requireRole: (...roles: UserRole[]) => RequestHandler;
    maxUploadBytes: number;
    uploadRateLimiter: RequestHandler;
  },
): Router {
  const router = Router();

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: deps.maxUploadBytes, files: 1 },
  });

  const handleUploadMiddleware: RequestHandler = (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (!err) return next();
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return next(
          new AppError(
            400,
            'FILE_TOO_LARGE',
            `Uploaded file exceeds the maximum limit of ${deps.maxUploadBytes} bytes`,
          ),
        );
      }
      if (err instanceof multer.MulterError) {
        return next(new AppError(400, 'UPLOAD_ERROR', err.message));
      }
      return next(err);
    });
  };

  router.get(
    '/patient/reports',
    deps.requireAuth,
    deps.requireRole('patient'),
    validate({
      query: z.object({
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      }),
    }),
    controller.listForPatient,
  );

  router.get(
    '/doctor/patients/:patientId/reports',
    deps.requireAuth,
    deps.requireRole('doctor'),
    validate({
      params: z.object({ patientId: z.string().uuid('Invalid patient ID') }),
      query: z.object({
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      }),
    }),
    controller.listPatientReportsForDoctor,
  );

  router.post(
    '/reports/upload',
    deps.requireAuth,
    deps.requireRole('patient', 'doctor'),
    deps.uploadRateLimiter,
    handleUploadMiddleware,
    validate({ body: uploadBody }),
    controller.uploadReport,
  );

  router.get(
    '/reports/:id/download-url',
    deps.requireAuth,
    deps.requireRole('patient', 'doctor'),
    validate({ params: idParams }),
    controller.issueSignedDownloadUrl,
  );

  router.get(
    '/reports/:id/file',
    validate({
      params: idParams,
      query: z.object({ token: z.string().min(10).optional() }),
    }),
    controller.downloadWithSignedToken,
  );

  return router;
}
