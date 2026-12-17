import { NextFunction, Request, Response } from 'express';
import { AppEnv } from '../config/env.js';
import { ForbiddenError } from '../lib/errors.js';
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
        if (env.APP_ENV === 'demo') {
          throw new ForbiddenError(
            'Public self-registration is disabled in demo mode. Use one of the demo role sign-in buttons.',
            'DEMO_REGISTRATION_DISABLED',
          );
        }
        const result = await authService.register(req.body, req.ip, req.get('user-agent'));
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
        const result = await authService.login(req.body, req.ip, req.get('user-agent'));
        if (result.mfaRequired) {
          res.status(200).json({
            mfaRequired: true,
            mfaChallengeToken: result.mfaChallengeToken,
            user: result.user,
          });
          return;
        }
        res.cookie(REFRESH_COOKIE_NAME, result.refreshToken!, cookieOptions);
        res.status(200).json({
          mfaRequired: false,
          accessToken: result.accessToken,
          user: result.user,
        });
      } catch (err) {
        next(err);
      }
    },

    async completeMfaLogin(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await authService.completeMfaLogin(
          req.body.challengeToken,
          req.body.code,
          req.ip,
          req.get('user-agent'),
        );
        res.cookie(REFRESH_COOKIE_NAME, result.refreshToken!, cookieOptions);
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
        const result = await authService.refresh(rawCookie, req.ip, req.get('user-agent'));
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

    async requestVerification(req: Request, res: Response, next: NextFunction) {
      try {
        await authService.requestEmailVerification(req.body.email, req.ip);
        res.status(200).json({
          message: 'If an unverified account exists for this email, a verification message has been sent.',
        });
      } catch (err) {
        next(err);
      }
    },

    async verifyEmail(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await authService.verifyEmail(req.body.token, req.ip);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async forgotPassword(req: Request, res: Response, next: NextFunction) {
      try {
        await authService.requestPasswordReset(req.body.email, req.ip);
        res.status(200).json({
          message: 'If an active account exists for this email, password reset instructions have been sent.',
        });
      } catch (err) {
        next(err);
      }
    },

    async resetPassword(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await authService.resetPassword(
          req.body.token,
          req.body.newPassword,
          req.ip,
        );
        res.clearCookie(REFRESH_COOKIE_NAME, { ...cookieOptions, maxAge: 0 });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async listSessions(req: Request, res: Response, next: NextFunction) {
      try {
        const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
        const sessions = await authService.listSessions(req.user!.id, rawCookie);
        res.status(200).json({ sessions });
      } catch (err) {
        next(err);
      }
    },

    async revokeSession(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await authService.revokeSession(
          req.user!.id,
          req.user!.role,
          String(req.params.id),
          req.ip,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async logoutAll(req: Request, res: Response, next: NextFunction) {
      try {
        const result = await authService.logoutAll(req.user!.id, req.user!.role, req.ip);
        res.clearCookie(REFRESH_COOKIE_NAME, { ...cookieOptions, maxAge: 0 });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async changePassword(req: Request, res: Response, next: NextFunction) {
      try {
        const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
        const result = await authService.changePassword(
          req.user!.id,
          req.body.currentPassword,
          req.body.newPassword,
          rawCookie,
          req.ip,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  };
}
