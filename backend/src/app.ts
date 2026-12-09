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
import { createLoginRateLimiter } from './middleware/rateLimit.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import { createAuthService } from './services/auth.service.js';
import { createAccessService } from './services/access.service.js';
import { createDoctorsService } from './services/doctors.service.js';
import { createAppointmentsService } from './services/appointments.service.js';
import { createAuthController } from './controllers/auth.controller.js';
import { createHealthController } from './controllers/health.controller.js';
import { createAccessController } from './controllers/access.controller.js';
import { createDoctorsController } from './controllers/doctors.controller.js';
import { createAppointmentsController } from './controllers/appointments.controller.js';
import { createAuthRoutes } from './routes/auth.routes.js';
import { createHealthRoutes } from './routes/health.routes.js';
import { createAccessRoutes } from './routes/access.routes.js';
import { createDoctorsRoutes } from './routes/doctors.routes.js';
import { createAppointmentsRoutes } from './routes/appointments.routes.js';

export function createApp(pool: Pool, env: AppEnv) {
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

  // Services, controllers, middleware
  const { requireAuth, requireRole } = createAuthMiddleware(pool, env.JWT_ACCESS_SECRET);
  const csrfProtection = createCsrfProtection(env.CORS_ORIGINS, env.NODE_ENV === 'production');
  const loginRateLimiter = createLoginRateLimiter(
    env.LOGIN_RATE_LIMIT_WINDOW_MS,
    env.LOGIN_RATE_LIMIT_MAX,
  );

  const authService = createAuthService(pool, env);
  const accessService = createAccessService(pool);
  const doctorsService = createDoctorsService(pool);
  const appointmentsService = createAppointmentsService(pool);

  const authController = createAuthController(authService, env);
  const healthController = createHealthController(pool);
  const accessController = createAccessController(accessService);
  const doctorsController = createDoctorsController(doctorsService);
  const appointmentsController = createAppointmentsController(appointmentsService);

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

  app.use((_req, _res, next) => {
    next(new NotFoundError('Route not found'));
  });

  app.use(createErrorHandler(logger));

  return app;
}
