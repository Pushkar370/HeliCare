import { NextFunction, Request, Response } from 'express';
import { AppEnv } from '../config/env.js';
import { ConsentType, createPrivacyService, DataRequestType } from '../services/privacy.service.js';

export function createPrivacyController(
  privacyService: ReturnType<typeof createPrivacyService>,
  env: AppEnv,
) {
  return {
    getLegalNotice(_req: Request, res: Response) {
      res.status(200).json({
        templateDisclaimer:
          'Template placeholders — requires clinic owner and qualified legal counsel sign-off before live patient use.',
        clinicName: env.CLINIC_NAME,
        clinicAddress: env.CLINIC_ADDRESS,
        grievanceOfficer: {
          name: env.GRIEVANCE_OFFICER_NAME,
          email: env.GRIEVANCE_OFFICER_EMAIL,
        },
        cookies: {
          essentialOnly: true,
          summary:
            'Heli Care uses strictly essential first-party authentication cookies (hc_refresh) only. No analytics, advertising, or third-party tracking cookies are set.',
        },
        retentionDays: {
          auditLogs: env.RETENTION_AUDIT_LOGS_DAYS,
          notifications: env.RETENTION_NOTIFICATIONS_DAYS,
          expiredTokens: env.RETENTION_EXPIRED_TOKENS_DAYS,
          videoRooms: env.RETENTION_VIDEO_ROOMS_DAYS,
          dataExports: env.RETENTION_DATA_EXPORTS_DAYS,
          clinicalAnonymization: env.RETENTION_CLINICAL_ANONYMIZATION_DAYS,
        },
      });
    },

    async getConsents(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await privacyService.getConsentState(req.user!.id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async grantConsent(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await privacyService.grantConsent(
          req.user!,
          req.body.consentType as ConsentType,
          req.body.policyVersion,
          req.ip,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async withdrawConsent(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await privacyService.withdrawConsent(
          req.user!,
          String(req.params.consentType) as ConsentType,
          req.ip,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async listPatientDataRequests(req: Request, res: Response, next: NextFunction) {
      try {
        const q = req.query as Record<string, unknown>;
        const result = await privacyService.listPatientDataRequests(req.user!.id, {
          page: typeof q.page === 'number' ? q.page : undefined,
          limit: typeof q.limit === 'number' ? q.limit : undefined,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async createDataRequest(req: Request, res: Response, next: NextFunction) {
      try {
        const item = await privacyService.createDataRequest(req.user!.id, req.body, req.ip);
        res.status(201).json({ request: item });
      } catch (err) {
        next(err);
      }
    },

    async issueExportDownloadUrl(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await privacyService.issueExportDownloadUrl(
          req.user!.id,
          String(req.params.id),
          req.ip,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async streamExportFile(req: Request, res: Response, next: NextFunction) {
      try {
        const token = typeof req.query.token === 'string' ? req.query.token : '';
        const { filename, buffer } = await privacyService.streamExportFile(
          String(req.params.id),
          token,
          req.ip,
        );
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Cache-Control', 'private, no-store');
        res.status(200).send(buffer);
      } catch (err) {
        next(err);
      }
    },

    async listAdminDataRequests(req: Request, res: Response, next: NextFunction) {
      try {
        const q = req.query as Record<string, unknown>;
        const result = await privacyService.listAdminDataRequests({
          status: typeof q.status === 'string' ? q.status : undefined,
          requestType: typeof q.requestType === 'string' ? (q.requestType as DataRequestType) : undefined,
          page: typeof q.page === 'number' ? q.page : undefined,
          limit: typeof q.limit === 'number' ? q.limit : undefined,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async reviewAdminDataRequest(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await privacyService.reviewAdminDataRequest(
          req.user!.id,
          String(req.params.id),
          req.body,
          req.ip,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  };
}
