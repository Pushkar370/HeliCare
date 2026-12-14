import crypto from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(encoded: string): Buffer {
  const clean = encoded.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function buildOtpAuthUri(issuer: string, accountLabel: string, secret: string): string {
  const encIssuer = encodeURIComponent(issuer);
  const encAccount = encodeURIComponent(accountLabel);
  return `otpauth://totp/${encIssuer}:${encAccount}?secret=${secret}&issuer=${encIssuer}&algorithm=SHA1&digits=6&period=30`;
}

export function computeHotpCode(secretBase32: string, counter: number): string {
  const key = base32Decode(secretBase32);
  const counterBuf = Buffer.alloc(8);
  const high = Math.floor(counter / 0x1_0000_0000);
  const low = counter >>> 0;
  counterBuf.writeUInt32BE(high, 0);
  counterBuf.writeUInt32BE(low, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function generateTotpCode(secretBase32: string, nowMs: number = Date.now()): string {
  const counter = Math.floor(nowMs / 1000 / 30);
  return computeHotpCode(secretBase32, counter);
}

export function findMatchingTotpStep(
  secretBase32: string,
  candidateCode: string,
  nowMs: number = Date.now(),
  windowSteps = 1,
): number | null {
  const trimmed = candidateCode.trim().replace(/\s+/g, '');
  if (!/^\d{6}$/.test(trimmed)) {
    return null;
  }
  const currentCounter = Math.floor(nowMs / 1000 / 30);
  const candBuf = Buffer.from(trimmed, 'utf8');
  for (let delta = -windowSteps; delta <= windowSteps; delta += 1) {
    const step = currentCounter + delta;
    const expected = computeHotpCode(secretBase32, step);
    const expBuf = Buffer.from(expected, 'utf8');
    if (crypto.timingSafeEqual(candBuf, expBuf)) {
      return step;
    }
  }
  return null;
}

export function verifyTotpCode(
  secretBase32: string,
  candidateCode: string,
  nowMs: number = Date.now(),
  windowSteps = 1,
): boolean {
  return findMatchingTotpStep(secretBase32, candidateCode, nowMs, windowSteps) !== null;
}

export interface MfaKeyRing {
  activeVersion: string;
  keys: Record<string, string>;
}

export function buildMfaKeyRing(
  activeKey: string,
  activeVersion = 'v1',
  previousKeysRaw?: string,
): MfaKeyRing {
  const keys: Record<string, string> = {};
  if (previousKeysRaw) {
    for (const pair of previousKeysRaw.split(',')) {
      const idx = pair.indexOf(':');
      if (idx > 0) {
        const ver = pair.slice(0, idx).trim();
        const key = pair.slice(idx + 1).trim();
        if (ver && key.length >= 32) {
          keys[ver] = key;
        }
      }
    }
  }
  keys[activeVersion] = activeKey;
  return { activeVersion, keys };
}

function deriveAesKey(rawKey: string): Buffer {
  return crypto.createHash('sha256').update(rawKey, 'utf8').digest();
}

export function encryptMfaSecret(
  plainSecret: string,
  keyOrRing: string | MfaKeyRing,
  explicitVersion?: string,
): string {
  const ring =
    typeof keyOrRing === 'string'
      ? { activeVersion: explicitVersion ?? 'v1', keys: { [explicitVersion ?? 'v1']: keyOrRing } }
      : keyOrRing;
  const activeKey = ring.keys[ring.activeVersion];
  if (!activeKey) {
    throw new Error(`Missing MFA encryption key for active version ${ring.activeVersion}`);
  }
  const key = deriveAesKey(activeKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plainSecret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ring.activeVersion}:${iv.toString('base64url')}.${ciphertext.toString('base64url')}.${tag.toString('base64url')}`;
}

export function parseEncryptedMfaPayload(payload: string): {
  version: string;
  packedCiphertext: string;
} {
  const colonIdx = payload.indexOf(':');
  if (colonIdx > 0) {
    return {
      version: payload.slice(0, colonIdx),
      packedCiphertext: payload.slice(colonIdx + 1),
    };
  }
  return { version: 'v1', packedCiphertext: payload };
}

export function decryptMfaSecret(
  payload: string,
  keyOrRing: string | MfaKeyRing,
): string {
  const { version, packedCiphertext } = parseEncryptedMfaPayload(payload);
  const parts = packedCiphertext.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted MFA secret');
  }
  const [ivB64, ctB64, tagB64] = parts;
  const rawKey =
    typeof keyOrRing === 'string'
      ? keyOrRing
      : keyOrRing.keys[version] ?? keyOrRing.keys[keyOrRing.activeVersion];
  if (!rawKey) {
    throw new Error(`Unknown MFA encryption key version: ${version}`);
  }
  const key = deriveAesKey(rawKey);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(ctB64, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

export function rotateEncryptedMfaSecret(payload: string, keyRing: MfaKeyRing): string {
  const plain = decryptMfaSecret(payload, keyRing);
  return encryptMfaSecret(plain, keyRing);
}

export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const hex = crypto.randomBytes(4).toString('hex').toUpperCase();
    codes.push(`${hex.slice(0, 4)}-${hex.slice(4, 8)}`);
  }
  return codes;
}

export function hashRecoveryCode(rawCode: string): string {
  const normalized = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}
