import { NextFunction, Request, Response } from 'express';
import { AppEnv } from '../config/env.js';
import { createAuthService } from '../services/auth.service.js';

export const REFRESH_COOKIE_NAME = 'hc_refresh';

export function createAuthController(authService: ReturnType<typeof createAuthService>, env: AppEnv) {
  const cookieOptions = {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax' as const,
    path: '/api/auth',
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };

  return {
    async register(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await authService.register(req.body, req.ip);
        res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, cookieOptions);
        res.status(201).json({
          accessToken: result.accessToken,
          user: result.user,
        });
      } catch (err) {
        next(err);
      }
    },

    async login(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await authService.login(req.body, req.ip);
        res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, cookieOptions);
        res.status(200).json({
          accessToken: result.accessToken,
          user: result.user,
        });
      } catch (err) {
        next(err);
      }
    },

    async refresh(req: Request, res: Response, next: NextFunction) {
      try {
        const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
        const result = await authService.refresh(rawCookie, req.ip);
        res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, cookieOptions);
        res.status(200).json({
          accessToken: result.accessToken,
          user: result.user,
        });
      } catch (err) {
        res.clearCookie(REFRESH_COOKIE_NAME, { ...cookieOptions, maxAge: 0 });
        next(err);
      }
    },

    async logout(req: Request, res: Response, next: NextFunction) {
      try {
        const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
        await authService.logout(rawCookie, req.ip);
        res.clearCookie(REFRESH_COOKIE_NAME, { ...cookieOptions, maxAge: 0 });
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    },

    async me(req: Request, res: Response, next: NextFunction) {
      try {
        const profile = await authService.getMe(req.user!.id);
        res.status(200).json({ user: profile });
      } catch (err) {
        next(err);
      }
    },

    async acceptInvite(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await authService.acceptDoctorInvite(
          req.body.token,
          req.body.password,
          req.ip,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  };
}
