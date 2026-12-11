import crypto from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import { Pool } from 'pg';
import { AppEnv } from './config/env.js';
import { createLogger } from './lib/logger.js';
import { ForbiddenError, NotFoundError } from './lib/errors.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createCsrfProtection } from './middleware/csrf.js';
import { createLoginRateLimiter, createPublicReadRateLimiter } from './middleware/rateLimit.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import {
  DevEmailProvider,
  EmailProvider,
  ExternalEmailAdapterStub,
} from './lib/email.js';
import {
  LocalDiskStorageProvider,
  S3StorageAdapterStub,
  StorageProvider,
} from './lib/storage.js';
import { ReminderScheduler } from './jobs/reminders.js';
import { createAuthService } from './services/auth.service.js';
import { createAccessService } from './services/access.service.js';
import { createDoctorsService } from './services/doctors.service.js';
import { createAppointmentsService } from './services/appointments.service.js';
import { createPrescriptionsService } from './services/prescriptions.service.js';
import { createRecordsService } from './services/records.service.js';
import { createReportsService } from './services/reports.service.js';
import { createNotificationsService } from './services/notifications.service.js';
import { createAnalyticsService } from './services/analytics.service.js';
import { createAuthController } from './controllers/auth.controller.js';
import { createHealthController } from './controllers/health.controller.js';
import { createAccessController } from './controllers/access.controller.js';
import { createDoctorsController } from './controllers/doctors.controller.js';
import { createAppointmentsController } from './controllers/appointments.controller.js';
import { createPrescriptionsController } from './controllers/prescriptions.controller.js';
import { createRecordsController } from './controllers/records.controller.js';
import { createReportsController } from './controllers/reports.controller.js';
import { createNotificationsController } from './controllers/notifications.controller.js';
import { createAnalyticsController } from './controllers/analytics.controller.js';
import { createAuthRoutes } from './routes/auth.routes.js';
import { createHealthRoutes } from './routes/health.routes.js';
import { createAccessRoutes } from './routes/access.routes.js';
import { createDoctorsRoutes } from './routes/doctors.routes.js';
import { createAppointmentsRoutes } from './routes/appointments.routes.js';
import { createPrescriptionsRoutes } from './routes/prescriptions.routes.js';
import { createRecordsRoutes } from './routes/records.routes.js';
import { createReportsRoutes } from './routes/reports.routes.js';
import { createNotificationsRoutes } from './routes/notifications.routes.js';
import { createAnalyticsRoutes } from './routes/analytics.routes.js';

export interface AppDependencies {
  emailProvider?: EmailProvider;
  storageProvider?: StorageProvider;
  reminderScheduler?: ReminderScheduler;
}

export function createApp(pool: Pool, env: AppEnv, deps: AppDependencies = {}) {
  const app = express();
  const logger = createLogger(env.LOG_LEVEL);

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Request ID assignment
  app.use((req, res, next) => {
    const id = `req_${crypto.randomUUID().slice(0, 12)}`;
    req.requestId = id;
    res.setHeader('X-Request-Id', id);
    next();
  });

  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req as express.Request).requestId ?? crypto.randomUUID(),
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    }),
  );

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          objectSrc: ["'none'"],
        },
      },
    }),
  );

  const allowedOrigins = new Set(env.CORS_ORIGINS.map((o) => o.toLowerCase()));
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (allowedOrigins.has(origin.toLowerCase())) {
          return callback(null, true);
        }
        return callback(new ForbiddenError('Origin not allowed by CORS policy', 'CORS_FORBIDDEN'));
      },
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Check'],
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    }),
  );

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  // Providers & middleware
  const emailProvider: EmailProvider =
    deps.emailProvider ??
    (env.EMAIL_PROVIDER === 'resend'
      ? new ExternalEmailAdapterStub()
      : new DevEmailProvider({
          logger,
          logFilePath: env.EMAIL_PROVIDER === 'file' ? '.uploads/dev-emails.log' : undefined,
        }));

  const storageProvider: StorageProvider =
    deps.storageProvider ??
    (env.STORAGE_PROVIDER === 's3'
      ? new S3StorageAdapterStub()
      : new LocalDiskStorageProvider(env.UPLOAD_DIR));

  const { requireAuth, requireRole } = createAuthMiddleware(pool, env.JWT_ACCESS_SECRET);
  const csrfProtection = createCsrfProtection(env.CORS_ORIGINS, env.NODE_ENV === 'production');
  const loginRateLimiter = createLoginRateLimiter(
    env.LOGIN_RATE_LIMIT_WINDOW_MS,
    env.LOGIN_RATE_LIMIT_MAX,
  );
  const publicRateLimiter = createPublicReadRateLimiter(
    env.PUBLIC_RATE_LIMIT_WINDOW_MS,
    env.PUBLIC_RATE_LIMIT_MAX,
  );

  // Services
  const authService = createAuthService(pool, env, emailProvider);
  const accessService = createAccessService(pool);
  const doctorsService = createDoctorsService(pool);
  const appointmentsService = createAppointmentsService(pool, deps.reminderScheduler);
  const prescriptionsService = createPrescriptionsService(pool, emailProvider);
  const recordsService = createRecordsService(pool, emailProvider);
  const reportsService = createReportsService(pool, storageProvider, env);
  const notificationsService = createNotificationsService(pool);
  const analyticsService = createAnalyticsService(pool);

  // Controllers
  const authController = createAuthController(authService, env);
  const healthController = createHealthController(pool);
  const accessController = createAccessController(accessService);
  const doctorsController = createDoctorsController(doctorsService, env);
  const appointmentsController = createAppointmentsController(appointmentsService);
  const prescriptionsController = createPrescriptionsController(prescriptionsService);
  const recordsController = createRecordsController(recordsService);
  const reportsController = createReportsController(reportsService);
  const notificationsController = createNotificationsController(notificationsService);
  const analyticsController = createAnalyticsController(analyticsService);

  // Routes
  const healthRouter = createHealthRoutes(healthController);
  app.use('/health', healthRouter);
  app.use('/api/health', healthRouter);

  app.use(
    '/api/auth',
    createAuthRoutes(authController, {
      requireAuth,
      csrfProtection,
      loginRateLimiter,
    }),
  );

  app.use(
    '/api',
    createDoctorsRoutes(doctorsController, {
      requireAuth,
      requireRole,
      publicRateLimiter,
    }),
  );

  app.use(
    '/api',
    createAppointmentsRoutes(appointmentsController, {
      requireAuth,
      requireRole,
    }),
  );

  app.use(
    '/api',
    createAccessRoutes(accessController, {
      requireAuth,
      requireRole,
    }),
  );

  app.use(
    '/api',
    createPrescriptionsRoutes(prescriptionsController, {
      requireAuth,
      requireRole,
    }),
  );

  app.use(
    '/api',
    createRecordsRoutes(recordsController, {
      requireAuth,
      requireRole,
    }),
  );

  app.use(
    '/api',
    createReportsRoutes(reportsController, {
      requireAuth,
      requireRole,
      maxUploadBytes: env.MAX_UPLOAD_BYTES,
    }),
  );

  app.use(
    '/api',
    createNotificationsRoutes(notificationsController, {
      requireAuth,
      requireRole,
    }),
  );

  app.use(
    '/api',
    createAnalyticsRoutes(analyticsController, {
      requireAuth,
      requireRole,
    }),
  );

  app.use((_req, _res, next) => {
    next(new NotFoundError('Route not found'));
  });

  app.use(createErrorHandler(logger));

  return app;
}
