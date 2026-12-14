import { NextFunction, Request, Response } from 'express';
import { ZodError, z } from 'zod';
import { ValidationError } from '../lib/errors.js';

interface ValidationSchemas {
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
}

/**
 * Recursively enforces unknown-key rejection (.strict()) on plain ZodObject schemas
 * so unexpected body/query/params properties cannot be silently stripped or assigned.
 */
export function makeStrictSchema(schema: z.ZodType): z.ZodType {
  if (schema instanceof z.ZodObject) {
    const strictShape: Record<string, z.ZodType> = {};
    for (const [k, v] of Object.entries(schema.shape as Record<string, z.ZodType>)) {
      strictShape[k] = makeStrictSchema(v);
    }
    const hasChecks = Boolean((schema as { _zod?: { def?: { checks?: unknown[] } } })._zod?.def?.checks?.length);
    if (!hasChecks) {
      return z.strictObject(strictShape);
    }
    return schema.strict();
  }
  if (schema instanceof z.ZodArray) {
    return z.array(makeStrictSchema(schema.element as z.ZodType)).check(...(((schema as { _zod?: { def?: { checks?: never[] } } })._zod?.def?.checks ?? []) as never[]));
  }
  if (schema instanceof z.ZodOptional) {
    return makeStrictSchema(schema.unwrap() as z.ZodType).optional();
  }
  if (schema instanceof z.ZodNullable) {
    return makeStrictSchema(schema.unwrap() as z.ZodType).nullable();
  }
  if (schema instanceof z.ZodDefault) {
    const inner = makeStrictSchema((schema as unknown as { _zod: { def: { innerType: z.ZodType } } })._zod.def.innerType);
    return inner.default((schema as unknown as { _zod: { def: { defaultValue: unknown } } })._zod.def.defaultValue);
  }
  return schema;
}

export function validate(schemas: ValidationSchemas) {
  const strictBody = schemas.body ? makeStrictSchema(schemas.body) : undefined;
  const strictQuery = schemas.query ? makeStrictSchema(schemas.query) : undefined;
  const strictParams = schemas.params ? makeStrictSchema(schemas.params) : undefined;

  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (strictBody) {
        req.body = strictBody.parse(req.body);
      }
      if (strictQuery) {
        req.query = strictQuery.parse(req.query) as Request['query'];
      }
      if (strictParams) {
        req.params = strictParams.parse(req.params) as Request['params'];
      }
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const details = err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }));
        return next(new ValidationError('Request validation failed', details));
      }
      next(err);
    }
  };
}
