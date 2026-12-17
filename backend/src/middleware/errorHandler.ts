import { NextFunction, Request, Response } from 'express';
import type { Logger } from 'pino';
import { AppError } from '../lib/errors.js';
import type { ErrorTracker } from '../lib/sentry.js';

interface PgLikeError {
  code?: string;
  constraint?: string;
}

export function createErrorHandler(logger: Logger, errorTracker?: ErrorTracker) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const requestId = req.requestId ?? 'req_unknown';

    if (err instanceof AppError) {
      return res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
          requestId,
        },
      });
    }

    const pgErr = err as PgLikeError;
    if (pgErr && typeof pgErr.code === 'string') {
      if (pgErr.code === '23505') {
        return res.status(409).json({
          error: {
            code: 'DUPLICATE_RESOURCE',
            message: 'A record with this unique value already exists.',
            details: [],
            requestId,
          },
        });
      }
      if (pgErr.code === '23P01') {
        return res.status(409).json({
          error: {
            code: 'SLOT_UNAVAILABLE',
            message: 'The selected appointment slot overlaps an existing booking.',
            details: [],
            requestId,
          },
        });
      }
      if (pgErr.code === '42501') {
        return res.status(409).json({
          error: {
            code: 'IMMUTABLE_RECORD',
            message: 'This record is immutable and cannot be modified.',
            details: [],
            requestId,
          },
        });
      }
    }

    // SyntaxError from malformed JSON body
    if (err instanceof SyntaxError && 'status' in err) {
      return res.status(400).json({
        error: {
          code: 'INVALID_JSON',
          message: 'Malformed JSON request body.',
          details: [],
          requestId,
        },
      });
    }

    logger.error(
      {
        requestId,
        method: req.method,
        path: req.originalUrl,
        errName: err instanceof Error ? err.name : 'UnknownError',
      },
      'Unhandled server error',
    );

    if (errorTracker?.enabled) {
      void errorTracker.captureException(err, {
        requestId,
        method: req.method,
        path: req.originalUrl,
        statusCode: 500,
        userId: req.user?.id,
        userRole: req.user?.role,
      });
    }

    return res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
        details: [],
        requestId,
      },
    });
  };
}
