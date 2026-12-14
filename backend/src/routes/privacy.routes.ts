import { RequestHandler, Router } from 'express';
import { z } from 'zod';
import { createPrivacyController } from '../controllers/privacy.controller.js';
import { UserRole } from '../lib/tokens.js';
import { validate } from '../middleware/validate.js';

const consentTypeEnum = z.enum(['data_processing', 'telehealth_terms', 'video_consultation']);
const requestTypeEnum = z.enum(['export', 'correction', 'erasure']);
const requestStatusEnum = z.enum(['pending', 'processing', 'completed', 'rejected']);

const idParams = z.object({
  id: z.string().uuid('Invalid request ID'),
});

const consentTypeParams = z.object({
  consentType: consentTypeEnum,
});

const grantConsentBody = z.object({
  consentType: consentTypeEnum,
  policyVersion: z.string().trim().min(2).max(20).optional(),
});

const createDataRequestBody = z.object({
  requestType: requestTypeEnum,
  details: z.string().trim().max(1000).optional(),
  currentPassword: z.string().min(1).max(128).optional(),
  totpCode: z.string().trim().min(4).max(32).optional(),
});

const reviewDataRequestBody = z.object({
  status: z.enum(['completed', 'rejected']),
  adminNotes: z.string().trim().max(500).optional(),
  currentPassword: z.string().min(1).max(128).optional(),
  totpCode: z.string().trim().min(4).max(32).optional(),
});

export function createPrivacyRoutes(
  controller: ReturnType<typeof createPrivacyController>,
  deps: {
    requireAuth: RequestHandler;
    requireRole: (...roles: UserRole[]) => RequestHandler;
  },
): Router {
  const router = Router();

  router.get('/legal/notice', controller.getLegalNotice);

  router.get(
    '/patient/consents',
    deps.requireAuth,
    deps.requireRole('patient'),
    controller.getConsents,
  );
  router.post(
    '/patient/consents',
    deps.requireAuth,
    deps.requireRole('patient'),
    validate({ body: grantConsentBody }),
    controller.grantConsent,
  );
  router.post(
    '/patient/consents/:consentType/withdraw',
    deps.requireAuth,
    deps.requireRole('patient'),
    validate({ params: consentTypeParams }),
    controller.withdrawConsent,
  );

  router.get(
    '/patient/data-requests',
    deps.requireAuth,
    deps.requireRole('patient'),
    validate({
      query: z.object({
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      }),
    }),
    controller.listPatientDataRequests,
  );
  router.post(
    '/patient/data-requests',
    deps.requireAuth,
    deps.requireRole('patient'),
    validate({ body: createDataRequestBody }),
    controller.createDataRequest,
  );
  router.get(
    '/patient/data-requests/:id/download-url',
    deps.requireAuth,
    deps.requireRole('patient'),
    validate({ params: idParams }),
    controller.issueExportDownloadUrl,
  );
  router.get(
    '/patient/data-requests/:id/file',
    validate({
      params: idParams,
      query: z.object({ token: z.string().min(10).optional() }),
    }),
    controller.streamExportFile,
  );

  router.get(
    '/admin/data-requests',
    deps.requireAuth,
    deps.requireRole('admin'),
    validate({
      query: z.object({
        status: requestStatusEnum.optional(),
        requestType: requestTypeEnum.optional(),
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      }),
    }),
    controller.listAdminDataRequests,
  );
  router.patch(
    '/admin/data-requests/:id',
    deps.requireAuth,
    deps.requireRole('admin'),
    validate({ params: idParams, body: reviewDataRequestBody }),
    controller.reviewAdminDataRequest,
  );

  return router;
}
