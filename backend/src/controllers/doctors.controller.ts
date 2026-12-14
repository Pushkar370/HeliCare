import { NextFunction, Request, Response } from 'express';
import { AppEnv } from '../config/env.js';
import { createDoctorsService } from '../services/doctors.service.js';
import { utcToIstParts } from '../lib/istTime.js';

export function createDoctorsController(
  service: ReturnType<typeof createDoctorsService>,
  env?: Pick<AppEnv, 'NODE_ENV' | 'ALLOW_DEV_INVITE_TOKEN_RESPONSE'>,
) {
  return {
    async listPublic(req: Request, res: Response, next: NextFunction) {
      try {
        const q = req.query as Record<string, unknown>;
        const result = await service.listPublicDoctors({
          specialty: typeof q.specialty === 'string' ? q.specialty : undefined,
          language: typeof q.language === 'string' ? q.language : undefined,
          search: typeof q.search === 'string' ? q.search : undefined,
          maxFee: typeof q.maxFee === 'number' ? q.maxFee : undefined,
          page: typeof q.page === 'number' ? q.page : undefined,
          limit: typeof q.limit === 'number' ? q.limit : undefined,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async getPublic(req: Request, res: Response, next: NextFunction) {
      try {
        const doctor = await service.getPublicDoctorById(String(req.params.doctorId));
        res.status(200).json({ doctor });
      } catch (err) {
        next(err);
      }
    },

    async getSlots(req: Request, res: Response, next: NextFunction) {
      try {
        const q = req.query as Record<string, unknown>;
        const date =
          typeof q.date === 'string' ? q.date : utcToIstParts(new Date()).dateStr;
        const days = typeof q.days === 'number' ? q.days : 7;
        const data = await service.getAvailableSlots(String(req.params.doctorId), date, days);
        res.status(200).json(data);
      } catch (err) {
        next(err);
      }
    },

    async getOwnProfile(req: Request, res: Response, next: NextFunction) {
      try {
        const doctor = await service.getOwnProfile(req.user!.id);
        res.status(200).json({ doctor });
      } catch (err) {
        next(err);
      }
    },

    async updateOwnProfile(req: Request, res: Response, next: NextFunction) {
      try {
        const doctor = await service.updateOwnProfile(req.user!.id, req.body, req.ip);
        res.status(200).json({ doctor });
      } catch (err) {
        next(err);
      }
    },

    async getOwnAvailability(req: Request, res: Response, next: NextFunction) {
      try {
        const data = await service.getOwnAvailability(req.user!.id);
        res.status(200).json(data);
      } catch (err) {
        next(err);
      }
    },

    async replaceOwnAvailability(req: Request, res: Response, next: NextFunction) {
      try {
        const data = await service.replaceOwnAvailability(req.user!.id, req.body.rules, req.ip);
        res.status(200).json(data);
      } catch (err) {
        next(err);
      }
    },

    async addTimeOff(req: Request, res: Response, next: NextFunction) {
      try {
        const timeOff = await service.addTimeOff(req.user!.id, req.body, req.ip);
        res.status(201).json({ timeOff });
      } catch (err) {
        next(err);
      }
    },

    async deleteTimeOff(req: Request, res: Response, next: NextFunction) {
      try {
        await service.deleteTimeOff(req.user!.id, String(req.params.id), req.ip);
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    },

    async adminCreateDoctor(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await service.adminCreateDoctorWithInvite(req.user!.id, req.body, req.ip);
        const includeDevToken =
          Boolean(env) &&
          env!.NODE_ENV !== 'production' &&
          env!.ALLOW_DEV_INVITE_TOKEN_RESPONSE === true;

        res.status(201).json({
          doctor: result.doctor,
          expiresAt: result.expiresAt,
          ...(includeDevToken ? { inviteToken: result.inviteToken } : {}),
        });
      } catch (err) {
        next(err);
      }
    },

    async adminListDoctors(req: Request, res: Response, next: NextFunction) {
      try {
        const q = req.query as Record<string, unknown>;
        const result = await service.adminListDoctors({
          page: typeof q.page === 'number' ? q.page : undefined,
          limit: typeof q.limit === 'number' ? q.limit : undefined,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async adminVerifyDoctor(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await service.adminSetDoctorVerified(
          req.user!.id,
          String(req.params.doctorId),
          req.body.isVerified,
          req.ip,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async adminSetDoctorStatus(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await service.adminSetDoctorActive(
          req.user!.id,
          String(req.params.doctorId),
          req.body.isActive,
          typeof req.body.currentPassword === 'string' ? req.body.currentPassword : undefined,
          typeof req.body.totpCode === 'string' ? req.body.totpCode : undefined,
          req.ip,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  };
}
