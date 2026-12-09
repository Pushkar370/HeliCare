import { NextFunction, Request, Response } from 'express';
import { ForbiddenError } from '../lib/errors.js';

function extractOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

export function createCsrfProtection(allowedOrigins: string[], isProduction: boolean) {
  const allowedSet = new Set(allowedOrigins.map((o) => o.toLowerCase()));

  return (req: Request, _res: Response, next: NextFunction) => {
    const csrfHeader = req.get('x-csrf-check');
    if (csrfHeader !== '1') {
      return next(new ForbiddenError('Missing required X-CSRF-Check header', 'CSRF_HEADER_MISSING'));
    }

    const originHeader = req.get('origin');
    const refererOrigin = extractOrigin(req.get('referer'));
    const effectiveOrigin = originHeader ? extractOrigin(originHeader) : refererOrigin;

    if (originHeader && !effectiveOrigin) {
      return next(new ForbiddenError('Malformed Origin header', 'CSRF_ORIGIN_MISMATCH'));
    }

    if (effectiveOrigin) {
      if (!allowedSet.has(effectiveOrigin.toLowerCase())) {
        return next(new ForbiddenError('Origin is not allowlisted', 'CSRF_ORIGIN_MISMATCH'));
      }
    } else if (isProduction) {
      return next(new ForbiddenError('Missing Origin or Referer header', 'CSRF_ORIGIN_MISMATCH'));
    }

    next();
  };
}
