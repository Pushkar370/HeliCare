import { NextFunction, Request, Response } from 'express';
import {
  AppointmentStatus,
  createAppointmentsService,
} from '../services/appointments.service.js';

export function createAppointmentsController(
  service: ReturnType<typeof createAppointmentsService>,
) {
  return {
    async book(req: Request, res: Response, next: NextFunction) {
      try {
        const appointment = await service.bookAppointment(req.user!.id, req.body, req.ip);
        res.status(201).json({ appointment });
      } catch (err) {
        next(err);
      }
    },

    async listPatient(req: Request, res: Response, next: NextFunction) {
      try {
        const q = req.query as Record<string, unknown>;
        const result = await service.listPatientAppointments(req.user!.id, {
          status: typeof q.status === 'string' ? q.status : undefined,
          page: typeof q.page === 'number' ? q.page : undefined,
          limit: typeof q.limit === 'number' ? q.limit : undefined,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async getById(req: Request, res: Response, next: NextFunction) {
      try {
        const appointment = await service.getAppointmentById(
          req.user!,
          String(req.params.id),
          req.ip,
        );
        res.status(200).json({ appointment });
      } catch (err) {
        next(err);
      }
    },

    async cancelPatient(req: Request, res: Response, next: NextFunction) {
      try {
        const appointment = await service.cancelByPatient(
          req.user!.id,
          String(req.params.id),
          req.body?.cancellationReason,
          req.ip,
        );
        res.status(200).json({ appointment });
      } catch (err) {
        next(err);
      }
    },

    async reschedulePatient(req: Request, res: Response, next: NextFunction) {
      try {
        const appointment = await service.rescheduleByPatient(
          req.user!.id,
          String(req.params.id),
          req.body,
          req.ip,
        );
        res.status(200).json({ appointment });
      } catch (err) {
        next(err);
      }
    },

    async listDoctor(req: Request, res: Response, next: NextFunction) {
      try {
        const q = req.query as Record<string, unknown>;
        const result = await service.listDoctorAppointments(req.user!.id, {
          status: typeof q.status === 'string' ? q.status : undefined,
          date: typeof q.date === 'string' ? q.date : undefined,
          page: typeof q.page === 'number' ? q.page : undefined,
          limit: typeof q.limit === 'number' ? q.limit : undefined,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async updateStatusDoctor(req: Request, res: Response, next: NextFunction) {
      try {
        const appointment = await service.updateStatusByDoctor(
          req.user!.id,
          String(req.params.id),
          req.body.status as AppointmentStatus,
          req.body.cancellationReason,
          req.ip,
        );
        res.status(200).json({ appointment });
      } catch (err) {
        next(err);
      }
    },

    async listAdmin(req: Request, res: Response, next: NextFunction) {
      try {
        const q = req.query as Record<string, unknown>;
        const result = await service.listAdminAppointments({
          status: typeof q.status === 'string' ? q.status : undefined,
          doctorId: typeof q.doctorId === 'string' ? q.doctorId : undefined,
          patientId: typeof q.patientId === 'string' ? q.patientId : undefined,
          date: typeof q.date === 'string' ? q.date : undefined,
          page: typeof q.page === 'number' ? q.page : undefined,
          limit: typeof q.limit === 'number' ? q.limit : undefined,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  };
}
