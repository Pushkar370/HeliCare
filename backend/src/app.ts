import crypto from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import { Pool } from 'pg';
import { AppEnv } from './config/env.js';
import { createLogger } from './lib/logger.js';
import { createErrorTracker, ErrorTracker } from './lib/sentry.js';
import { ForbiddenError, NotFoundError } from './lib/errors.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createCsrfProtection } from './middleware/csrf.js';
import {
  createDemoLoginRateLimiter,
  createGlobalActionRateLimiter,
  createLoginRateLimiter,
  createPublicReadRateLimiter,
  createUserActionRateLimiter,
} from './middleware/rateLimit.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import {
  buildEmailProviderFromEnv,
  EmailProvider,
} from './lib/email.js';
import {
  buildMalwareScannerFromEnv,
  buildStorageProviderFromEnv,
  MalwareScanner,
  StorageProvider,
} from './lib/storage.js';
import {
  DailyVideoProvider,
  FakeVideoProvider,
  LiveKitVideoProvider,
  VideoProvider,
} from './lib/video.js';
import { recordAuditLog } from './services/audit.service.js';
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
import { createSystemService } from './services/system.service.js';
import { createVideoService } from './services/video.service.js';
import { createMfaService } from './services/mfa.service.js';
import { createPrivacyService } from './services/privacy.service.js';
import { createAuthController } from './controllers/auth.controller.js';
import { createDemoController } from './controllers/demo.controller.js';
import { createHealthController } from './controllers/health.controller.js';
import { createAccessController } from './controllers/access.controller.js';
import { createDoctorsController } from './controllers/doctors.controller.js';
import { createAppointmentsController } from './controllers/appointments.controller.js';
import { createPrescriptionsController } from './controllers/prescriptions.controller.js';
import { createRecordsController } from './controllers/records.controller.js';
import { createReportsController } from './controllers/reports.controller.js';
import { createNotificationsController } from './controllers/notifications.controller.js';
import { createAnalyticsController } from './controllers/analytics.controller.js';
import { createVideoController } from './controllers/video.controller.js';
import { createMfaController } from './controllers/mfa.controller.js';
import { createPrivacyController } from './controllers/privacy.controller.js';
import { createAuthRoutes } from './routes/auth.routes.js';
import { createDemoRoutes } from './routes/demo.routes.js';
import { createHealthRoutes, createReadyRoutes } from './routes/health.routes.js';
import { createAccessRoutes } from './routes/access.routes.js';
import { createDoctorsRoutes } from './routes/doctors.routes.js';
import { createAppointmentsRoutes } from './routes/appointments.routes.js';
import { createPrescriptionsRoutes } from './routes/prescriptions.routes.js';
import { createRecordsRoutes } from './routes/records.routes.js';
import { createReportsRoutes } from './routes/reports.routes.js';
import { createNotificationsRoutes } from './routes/notifications.routes.js';
import { createAnalyticsRoutes } from './routes/analytics.routes.js';
import { createVideoRoutes } from './routes/video.routes.js';
import { createMfaRoutes } from './routes/mfa.routes.js';
import { createPrivacyRoutes } from './routes/privacy.routes.js';

export interface AppDependencies {
  emailProvider?: EmailProvider;
  storageProvider?: StorageProvider;
  malwareScanner?: MalwareScanner;
  reminderScheduler?: ReminderScheduler;
  videoProvider?: VideoProvider;
  errorTracker?: ErrorTracker;
}

export function createApp(pool: Pool, env: AppEnv, deps: AppDependencies = {}) {
  const app = express();
  const logger = createLogger(env.LOG_LEVEL);
  const errorTracker =
    deps.errorTracker ??
    createErrorTracker({
      dsn: env.SENTRY_DSN,
      environment: env.APP_ENV,
      release: `${env.APP_BUILD_VERSION}+${env.APP_GIT_SHA}`,
    });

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

  // Track repeated 403s per actor/IP within a 60s window for security monitoring
  const forbiddenTracker = new Map<string, { count: number; resetAt: number }>();
  app.use((req, res, next) => {
    res.on('finish', () => {
      if (res.statusCode !== 403) return;
      const key = `${req.user?.id ?? 'anon'}:${req.ip ?? 'unknown'}`;
      const now = Date.now();
      const entry = forbiddenTracker.get(key);
      if (!entry || entry.resetAt <= now) {
        forbiddenTracker.set(key, { count: 1, resetAt: now + 60_000 });
        return;
      }
      entry.count += 1;
      if (entry.count === 5) {
        logger.warn(
          {
            requestId: req.requestId,
            actorId: req.user?.id ?? null,
            actorRole: req.user?.role ?? 'anonymous',
            event: 'SECURITY_REPEATED_FORBIDDEN',
            countInWindow: entry.count,
          },
          'Repeated 403 authorization failures detected',
        );
        void recordAuditLog(pool, {
          actorId: req.user?.id ?? null,
          actorRole: req.user?.role ?? 'anonymous',
          action: 'SECURITY_REPEATED_FORBIDDEN',
          resourceType: 'security',
          ipAddress: req.ip,
          metadata: { countInWindow: entry.count },
        }).catch(() => {});
      }
    });
    next();
  });

  const connectSrc = [
    "'self'",
    'https://*.daily.co',
    'wss://*.daily.co',
    'https://*.livekit.cloud',
    'wss://*.livekit.cloud',
    'https://*.turn.livekit.cloud',
    'wss://*.turn.livekit.cloud',
    ...(env.CSP_CONNECT_EXTRA ?? []),
  ];
  const frameSrc = ["'self'", 'https://*.daily.co', ...(env.CSP_FRAME_EXTRA ?? [])];

  app.use(
    helmet({
      hsts: { maxAge: 31536000, includeSubDomains: true },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc,
          frameSrc,
          mediaSrc: ["'self'", 'blob:', 'https://*.daily.co'],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
        },
      },
    }),
  );

  app.use((_req, res, next) => {
    res.setHeader(
      'Permissions-Policy',
      'camera=(self "https://*.daily.co"), microphone=(self "https://*.daily.co"), geolocation=(), payment=()',
    );
    next();
  });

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
    deps.emailProvider ?? buildEmailProviderFromEnv(env, logger);

  const storageProvider: StorageProvider =
    deps.storageProvider ?? buildStorageProviderFromEnv(env);

  const malwareScanner: MalwareScanner =
    deps.malwareScanner ?? buildMalwareScannerFromEnv(env);

  const isDemoEnv = env.APP_ENV === 'demo';
  const hasLiveKitCreds = Boolean(
    env.LIVEKIT_URL?.trim() && env.LIVEKIT_API_KEY?.trim() && env.LIVEKIT_API_SECRET?.trim(),
  );
  const hasDailyCreds = Boolean(env.DAILY_API_KEY?.trim());

  const resolvedVideoProvider: VideoProvider =
    deps.videoProvider ??
    (env.VIDEO_PROVIDER === 'livekit' && hasLiveKitCreds
      ? new LiveKitVideoProvider({
          url: env.LIVEKIT_URL!,
          apiKey: env.LIVEKIT_API_KEY!,
          apiSecret: env.LIVEKIT_API_SECRET!,
        })
      : isDemoEnv && hasLiveKitCreds
        ? new LiveKitVideoProvider({
            url: env.LIVEKIT_URL!,
            apiKey: env.LIVEKIT_API_KEY!,
            apiSecret: env.LIVEKIT_API_SECRET!,
          })
        : (isDemoEnv ? hasDailyCreds : env.VIDEO_PROVIDER === 'daily')
          ? new DailyVideoProvider(env.DAILY_API_KEY ?? '')
          : new FakeVideoProvider(env.FILE_SIGNING_SECRET));

  const videoProvider: VideoProvider = resolvedVideoProvider;

  const rateLimitStoreCfg = {
    pool,
    usePostgres: env.RATE_LIMIT_STORE === 'postgres',
  };

  const { requireAuth, requireRole } = createAuthMiddleware(pool, env.JWT_ACCESS_SECRET);
  const csrfProtection = createCsrfProtection(env.CORS_ORIGINS, env.NODE_ENV === 'production');
  const loginRateLimiter = createLoginRateLimiter(
    env.LOGIN_RATE_LIMIT_WINDOW_MS,
    isDemoEnv ? Math.min(env.LOGIN_RATE_LIMIT_MAX, 5) : env.LOGIN_RATE_LIMIT_MAX,
    rateLimitStoreCfg,
  );
  const demoLoginRateLimiter = createDemoLoginRateLimiter(
    env.LOGIN_RATE_LIMIT_WINDOW_MS,
    30,
    rateLimitStoreCfg,
  );
  const publicRateLimiter = createPublicReadRateLimiter(
    env.PUBLIC_RATE_LIMIT_WINDOW_MS,
    isDemoEnv ? Math.min(env.PUBLIC_RATE_LIMIT_MAX, 30) : env.PUBLIC_RATE_LIMIT_MAX,
    rateLimitStoreCfg,
  );
  const uploadRateLimiter = createUserActionRateLimiter(
    env.PUBLIC_RATE_LIMIT_WINDOW_MS,
    isDemoEnv ? Math.min(env.UPLOAD_RATE_LIMIT_MAX, 5) : env.UPLOAD_RATE_LIMIT_MAX,
    'upload',
    rateLimitStoreCfg,
  );
  const videoJoinRateLimiter = createUserActionRateLimiter(
    env.PUBLIC_RATE_LIMIT_WINDOW_MS,
    isDemoEnv ? Math.min(env.VIDEO_JOIN_RATE_LIMIT_MAX, 10) : env.VIDEO_JOIN_RATE_LIMIT_MAX,
    'video-join',
    rateLimitStoreCfg,
  );
  const videoJoinGlobalRateLimiter = createGlobalActionRateLimiter(
    env.PUBLIC_RATE_LIMIT_WINDOW_MS,
    isDemoEnv ? Math.min(env.VIDEO_JOIN_GLOBAL_RATE_LIMIT_MAX, 60) : env.VIDEO_JOIN_GLOBAL_RATE_LIMIT_MAX,
    'video-join',
    rateLimitStoreCfg,
  );
  const mfaRateLimiter = createUserActionRateLimiter(
    env.PUBLIC_RATE_LIMIT_WINDOW_MS,
    env.MFA_RATE_LIMIT_MAX,
    'mfa-verify',
    rateLimitStoreCfg,
  );

  // Services
  const mfaService = createMfaService(pool, env);
  const authService = createAuthService(pool, env, emailProvider, mfaService);
  const accessService = createAccessService(pool);
  const doctorsService = createDoctorsService(pool, mfaService);
  const appointmentsService = createAppointmentsService(pool, deps.reminderScheduler, {
    graceMinutes: env.VIDEO_GRACE_MINUTES,
  });
  const prescriptionsService = createPrescriptionsService(pool, emailProvider);
  const recordsService = createRecordsService(pool, emailProvider);
  const reportsService = createReportsService(pool, storageProvider, env, malwareScanner);
  const notificationsService = createNotificationsService(pool);
  const analyticsService = createAnalyticsService(pool);
  const systemService = createSystemService(pool, env, {
    reminderScheduler: deps.reminderScheduler,
    videoProviderName: videoProvider.name,
  });
  const videoService = createVideoService(pool, videoProvider, {
    graceMinutes: env.VIDEO_GRACE_MINUTES,
  });
  const privacyService = createPrivacyService(pool, storageProvider, env, mfaService);

  // Controllers
  const authController = createAuthController(authService, env);
  const demoController = createDemoController(pool, env, {
    videoSimulated: videoProvider.name === 'fake',
  });
  const mfaController = createMfaController(mfaService);
  const privacyController = createPrivacyController(privacyService, env);
  const healthController = createHealthController(pool, deps.reminderScheduler, {
    environment: env.APP_ENV,
    videoSimulated: videoProvider.name === 'fake',
  });
  const accessController = createAccessController(accessService);
  const doctorsController = createDoctorsController(doctorsService, env);
  const appointmentsController = createAppointmentsController(appointmentsService);
  const prescriptionsController = createPrescriptionsController(prescriptionsService);
  const recordsController = createRecordsController(recordsService);
  const reportsController = createReportsController(reportsService);
  const notificationsController = createNotificationsController(notificationsService);
  const analyticsController = createAnalyticsController(analyticsService, systemService);
  const videoController = createVideoController(videoService);

  // Routes
  const healthRouter = createHealthRoutes(healthController);
  const readyRouter = createReadyRoutes(healthController);
  app.use('/health', healthRouter);
  app.use('/api/health', healthRouter);
  app.use('/ready', readyRouter);
  app.use('/api/ready', readyRouter);

  if (env.APP_ENV === 'demo') {
    app.use(
      '/api/demo',
      createDemoRoutes(demoController, {
        loginRateLimiter: demoLoginRateLimiter,
        statusRateLimiter: publicRateLimiter,
      }),
    );
  }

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
      uploadRateLimiter,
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

  app.use(
    '/api',
    createVideoRoutes(videoController, {
      requireAuth,
      requireRole,
      videoJoinRateLimiter,
      videoJoinGlobalRateLimiter,
    }),
  );

  app.use(
    '/api',
    createMfaRoutes(mfaController, authController, {
      requireAuth,
      requireRole,
      mfaRateLimiter,
      loginRateLimiter,
    }),
  );

  app.use(
    '/api',
    createPrivacyRoutes(privacyController, {
      requireAuth,
      requireRole,
    }),
  );

  app.use((_req, _res, next) => {
    next(new NotFoundError('Route not found'));
  });

  app.use(createErrorHandler(logger, errorTracker));

  return app;
}
