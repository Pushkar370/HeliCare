import { NextFunction, Request, Response } from 'express';
import { ForbiddenError, UnauthorizedError } from '../lib/errors.js';
import { UserRole, verifyAccessToken } from '../lib/tokens.js';
import { Queryable } from '../db/pool.js';

export interface AuthenticatedUser {
  id: string;
  role: UserRole;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      requestId?: string;
    }
  }
}

export function createAuthMiddleware(db: Queryable, jwtSecret: string) {
  const requireAuth = async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const header = req.headers.authorization;
      if (!header || !header.startsWith('Bearer ')) {
        throw new UnauthorizedError('Missing or malformed Authorization header');
      }
      const token = header.slice('Bearer '.length).trim();
      if (!token) {
        throw new UnauthorizedError('Missing access token');
      }

      let payload;
      try {
        payload = verifyAccessToken(token, jwtSecret);
      } catch {
        throw new UnauthorizedError('Invalid or expired access token', 'INVALID_ACCESS_TOKEN');
      }

      const result = await db.query<{
        id: string;
        role: UserRole;
        is_active: boolean;
        must_change_password: boolean;
      }>(
        'SELECT id, role, is_active, must_change_password FROM users WHERE id = $1',
        [payload.sub],
      );
      const user = result.rows[0];
      if (!user || !user.is_active) {
        throw new UnauthorizedError('Account is inactive or no longer exists');
      }
      if (user.must_change_password && !req.originalUrl.startsWith('/api/auth/')) {
        throw new ForbiddenError(
          'Password change is required on first login before accessing this endpoint',
          'PASSWORD_CHANGE_REQUIRED',
        );
      }

      req.user = { id: user.id, role: user.role };
      next();
    } catch (err) {
      next(err);
    }
  };

  const requireRole = (...allowedRoles: UserRole[]) => {
    return (req: Request, _res: Response, next: NextFunction) => {
      if (!req.user) {
        return next(new UnauthorizedError());
      }
      if (!allowedRoles.includes(req.user.role)) {
        return next(new ForbiddenError('Insufficient role permissions'));
      }
      next();
    };
  };

  return { requireAuth, requireRole };
}
