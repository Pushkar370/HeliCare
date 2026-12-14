import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { SignOptions } from 'jsonwebtoken';

export type UserRole = 'patient' | 'doctor' | 'admin';

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
}

export function signAccessToken(
  payload: AccessTokenPayload,
  secret: string,
  expiresIn: string,
): string {
  return jwt.sign(payload, secret, {
    expiresIn: expiresIn as SignOptions['expiresIn'],
    algorithm: 'HS256',
  });
}

export function verifyAccessToken(token: string, secret: string): AccessTokenPayload {
  const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
  if (
    typeof decoded !== 'object' ||
    decoded === null ||
    (decoded as { purpose?: unknown }).purpose === 'mfa_challenge' ||
    typeof decoded.sub !== 'string' ||
    (decoded.role !== 'patient' && decoded.role !== 'doctor' && decoded.role !== 'admin')
  ) {
    throw new Error('Invalid token payload');
  }
  return { sub: decoded.sub, role: decoded.role };
}

export function signMfaChallengeToken(
  userId: string,
  role: UserRole,
  secret: string,
): string {
  return jwt.sign({ sub: userId, role, purpose: 'mfa_challenge' }, secret, {
    expiresIn: '5m',
    algorithm: 'HS256',
  });
}

export function verifyMfaChallengeToken(token: string, secret: string): AccessTokenPayload {
  const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
  if (
    typeof decoded !== 'object' ||
    decoded === null ||
    (decoded as { purpose?: unknown }).purpose !== 'mfa_challenge' ||
    typeof decoded.sub !== 'string' ||
    (decoded.role !== 'patient' && decoded.role !== 'doctor' && decoded.role !== 'admin')
  ) {
    throw new Error('Invalid MFA challenge token');
  }
  return { sub: decoded.sub, role: decoded.role };
}

export function generateRefreshToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashRefreshToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}
