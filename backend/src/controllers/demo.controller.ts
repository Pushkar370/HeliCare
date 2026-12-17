import { NextFunction, Request, Response } from 'express';
import { AppEnv } from '../config/env.js';
import { demoLogin, DemoRole } from '../services/demo.service.js';
import { REFRESH_COOKIE_NAME } from './auth.controller.js';
import { Pool } from 'pg';

export function createDemoController(pool: Pool, env: AppEnv) {
  const cookieOptions = {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax' as const,
    path: '/api/auth',
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };

  return {
    status(_req: Request, res: Response) {
      res.status(200).json({
        demo: true,
        bannerText: 'Demo - synthetic data - resets daily',
        registrationEnabled: false,
        realEmailEnabled: false,
        uploadsEnabled: env.MALWARE_SCANNER === 'allow_unscanned',
        videoSimulated: !env.DAILY_API_KEY,
        roles: ['patient', 'doctor', 'admin'],
      });
    },

    async login(req: Request, res: Response, next: NextFunction) {
      try {
        const { role } = req.body as { role: DemoRole };
        const result = await demoLogin(pool, env, role, req.ip, req.get('user-agent'));
        res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, cookieOptions);
        res.status(200).json({
          accessToken: result.accessToken,
          user: result.user,
          demo: true,
        });
      } catch (err) {
        next(err);
      }
    },
  };
}
