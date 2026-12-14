import argon2 from 'argon2';
import { ValidationError } from './errors.js';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * OWASP Password Storage Cheat Sheet baseline for Argon2id:
 * 19 MiB memory cost, 2 iterations, 1 parallelism lane.
 */
export const ARGON2_POLICY = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

const COMMON_PASSWORDS = new Set([
  'password123',
  'password1234',
  '1234567890',
  '123456789012',
  'qwerty1234',
  'qwertyuiop',
  'admin12345',
  'welcome123',
  'welcome1234',
  'letmein123',
  'iloveyou12',
  'changeme12',
  'changeme123',
  'helicare123',
  'healthcare1',
  'telehealth1',
]);

export function validatePasswordStrength(
  plain: string,
  context: { email?: string } = {},
): void {
  if (plain.length < PASSWORD_MIN_LENGTH) {
    throw new ValidationError(
      `Password must be at least ${PASSWORD_MIN_LENGTH} characters long`,
      [{ path: 'password', message: `Minimum length is ${PASSWORD_MIN_LENGTH} characters` }],
    );
  }
  if (plain.length > PASSWORD_MAX_LENGTH) {
    throw new ValidationError(
      `Password cannot exceed ${PASSWORD_MAX_LENGTH} characters`,
      [{ path: 'password', message: `Maximum length is ${PASSWORD_MAX_LENGTH} characters` }],
    );
  }

  const lower = plain.trim().toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) {
    throw new ValidationError(
      'Choose a stronger password; this password appears on common password lists.',
      [{ path: 'password', message: 'Password is too common' }],
    );
  }

  if (context.email) {
    const localPart = context.email.trim().toLowerCase().split('@')[0] ?? '';
    if (localPart.length >= 4 && lower.includes(localPart)) {
      throw new ValidationError(
        'Password cannot contain your email username.',
        [{ path: 'password', message: 'Password cannot include your email address' }],
      );
    }
  }
}

export async function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, ARGON2_POLICY);
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}
