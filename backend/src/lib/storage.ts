import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { AppError } from './errors.js';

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

/**
 * Default production fail-closed guard: rejects uploads until a real AV scanner
 * (e.g. ClamAV, cloud AV, or quarantine-bucket workflow) is configured or switched.
 */
export class UnconfiguredMalwareScanner implements MalwareScanner {
  public readonly isProductionReady = false;

  async scan(_buffer: Buffer, _mimeType: string): Promise<MalwareScanResult> {
    throw new AppError(
      503,
      'MALWARE_SCANNER_NOT_CONFIGURED',
      'File uploads are blocked in production until malware scanning is configured',
    );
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

export interface S3ClientLike {
  send(command: unknown): Promise<unknown>;
}

export interface S3StorageConfig {
  bucket: string;
  region?: string;
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle?: boolean;
  client?: S3ClientLike;
}

/**
 * S3-compatible object storage adapter supporting AWS S3, Cloudflare R2, MinIO, and Backblaze B2.
 * All objects stay private (no public bucket ACLs); downloads still flow through short-lived HMAC endpoints.
 */
export class S3CompatibleStorageProvider implements StorageProvider {
  public readonly providerName = 's3' as const;
  private readonly bucket: string;
  private readonly client: S3ClientLike;
  private readonly useAwsSse: boolean;

  constructor(config: S3StorageConfig) {
    if (!config.bucket) {
      throw new Error('S3_BUCKET is required for S3CompatibleStorageProvider');
    }
    this.bucket = config.bucket;
    this.useAwsSse = !config.endpoint;

    if (config.client) {
      this.client = config.client;
    } else {
      if (!config.accessKeyId || !config.secretAccessKey) {
        throw new Error('S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are required for S3 storage');
      }
      this.client = new S3Client({
        region: config.region || 'auto',
        endpoint: config.endpoint || undefined,
        forcePathStyle: Boolean(config.forcePathStyle),
        credentials: {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
        },
      });
    }
  }

  async putObject(key: string, data: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: data,
        ContentType: contentType,
        ...(this.useAwsSse ? { ServerSideEncryption: 'AES256' } : {}),
      }),
    );
  }

  async getObject(key: string): Promise<Buffer> {
    const res = (await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    )) as {
      Body?: {
        transformToByteArray?: () => Promise<Uint8Array>;
        [Symbol.asyncIterator]?: () => AsyncIterator<Uint8Array | string>;
      };
    };

    if (!res?.Body) {
      throw new Error('Empty response body from S3 object store');
    }
    if (typeof res.Body.transformToByteArray === 'function') {
      const bytes = await res.Body.transformToByteArray();
      return Buffer.from(bytes);
    }
    if (typeof res.Body[Symbol.asyncIterator] === 'function') {
      const chunks: Buffer[] = [];
      for await (const chunk of res.Body as AsyncIterable<Uint8Array | string>) {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk));
      }
      return Buffer.concat(chunks);
    }
    throw new Error('Unsupported S3 response body stream');
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );
  }
}

export function buildStorageProviderFromEnv(env: {
  STORAGE_PROVIDER: 'local' | 's3';
  UPLOAD_DIR: string;
  S3_BUCKET?: string;
  S3_REGION?: string;
  S3_ENDPOINT?: string;
  S3_ACCESS_KEY_ID?: string;
  S3_SECRET_ACCESS_KEY?: string;
  S3_FORCE_PATH_STYLE?: boolean;
}): StorageProvider {
  if (env.STORAGE_PROVIDER === 's3') {
    return new S3CompatibleStorageProvider({
      bucket: env.S3_BUCKET ?? '',
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
    });
  }
  return new LocalDiskStorageProvider(env.UPLOAD_DIR);
}

export function buildMalwareScannerFromEnv(env: {
  NODE_ENV: 'development' | 'test' | 'production';
  APP_ENV?: 'local' | 'demo' | 'staging' | 'production';
  MALWARE_SCANNER: 'noop' | 'blocked' | 'allow_unscanned';
}): MalwareScanner {
  if (env.MALWARE_SCANNER === 'blocked') {
    return new UnconfiguredMalwareScanner();
  }
  if ((env.NODE_ENV === 'production' || env.APP_ENV === 'demo') && env.MALWARE_SCANNER !== 'allow_unscanned') {
    return new UnconfiguredMalwareScanner();
  }
  return new NoopMalwareScanner();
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
