import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface StorageProvider {
  readonly providerName: 'local' | 's3';
  putObject(key: string, data: Buffer, contentType: string): Promise<void>;
  getObject(key: string): Promise<Buffer>;
  deleteObject(key: string): Promise<void>;
}

export interface MalwareScanResult {
  clean: boolean;
  scanner: string;
  reason?: string;
}

export interface MalwareScanner {
  readonly isProductionReady: boolean;
  scan(buffer: Buffer, mimeType: string): Promise<MalwareScanResult>;
}

/**
 * Development/test no-op malware scanner placeholder.
 * NOT PRODUCTION-READY: must be replaced with ClamAV / cloud AV scanning before handling real patient uploads.
 */
export class NoopMalwareScanner implements MalwareScanner {
  public readonly isProductionReady = false;

  async scan(_buffer: Buffer, _mimeType: string): Promise<MalwareScanResult> {
    return { clean: true, scanner: 'noop-dev-scanner' };
  }
}

export class LocalDiskStorageProvider implements StorageProvider {
  public readonly providerName = 'local' as const;
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
  }

  private resolveSafePath(key: string): string {
    const clean = key.replace(/[^a-zA-Z0-9._/-]/g, '');
    const full = path.resolve(this.baseDir, clean);
    if (!full.startsWith(this.baseDir + path.sep)) {
      throw new Error('Invalid storage key path');
    }
    return full;
  }

  async putObject(key: string, data: Buffer, _contentType: string): Promise<void> {
    const dest = this.resolveSafePath(key);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, data);
  }

  async getObject(key: string): Promise<Buffer> {
    const dest = this.resolveSafePath(key);
    return fs.readFile(dest);
  }

  async deleteObject(key: string): Promise<void> {
    const dest = this.resolveSafePath(key);
    await fs.rm(dest, { force: true });
  }
}

export class S3StorageAdapterStub implements StorageProvider {
  public readonly providerName = 's3' as const;
  async putObject(): Promise<void> {
    throw new Error('S3 storage adapter requires bucket credentials configuration');
  }
  async getObject(): Promise<Buffer> {
    throw new Error('S3 storage adapter requires bucket credentials configuration');
  }
  async deleteObject(): Promise<void> {
    throw new Error('S3 storage adapter requires bucket credentials configuration');
  }
}

export type AllowedReportMime = 'application/pdf' | 'image/png' | 'image/jpeg';

const EXT_BY_MIME: Record<AllowedReportMime, string> = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
};

export function validateMagicBytes(
  buffer: Buffer,
  declaredMime: string,
): AllowedReportMime | null {
  if (
    declaredMime === 'application/pdf' &&
    buffer.length >= 5 &&
    buffer.subarray(0, 5).toString('ascii') === '%PDF-'
  ) {
    return 'application/pdf';
  }
  if (
    declaredMime === 'image/png' &&
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (
    declaredMime === 'image/jpeg' &&
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  return null;
}

export function sanitizeUploadFilename(originalName: string): string {
  const base = path.posix.basename(originalName.replace(/\\/g, '/'));
  const clean = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '').slice(0, 120);
  return clean || 'medical-report';
}

export function buildRandomStorageKey(mime: AllowedReportMime): string {
  return `reports/${crypto.randomUUID()}${EXT_BY_MIME[mime]}`;
}

export function signReportDownloadToken(
  payload: { reportId: string; userId: string; expiresAtMs: number },
  secret: string,
): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyReportDownloadToken(
  token: string,
  secret: string,
): { reportId: string; userId: string; expiresAtMs: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(data).digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as {
      reportId: string;
      userId: string;
      expiresAtMs: number;
    };
    if (!parsed.reportId || !parsed.userId || !parsed.expiresAtMs) return null;
    if (Date.now() > parsed.expiresAtMs) return null;
    return parsed;
  } catch {
    return null;
  }
}
