import fs from 'node:fs';
import path from 'node:path';
import type { Logger } from 'pino';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface EmailProvider {
  send(message: EmailMessage): Promise<void>;
}

/**
 * Development email adapter: records generic non-PHI emails in memory (for test
 * assertions) and logs only the email subject and recipient domain.
 */
export class DevEmailProvider implements EmailProvider {
  public readonly sent: EmailMessage[] = [];
  private readonly logger?: Logger;
  private readonly logFilePath?: string;

  constructor(options: { logger?: Logger; logFilePath?: string } = {}) {
    this.logger = options.logger;
    this.logFilePath = options.logFilePath;
  }

  async send(message: EmailMessage): Promise<void> {
    this.sent.push(message);
    const domain = message.to.split('@')[1] ?? 'unknown';
    this.logger?.info({ recipientDomain: domain, subject: message.subject }, 'Dev email dispatched');
    if (this.logFilePath) {
      fs.mkdirSync(path.dirname(this.logFilePath), { recursive: true });
      fs.appendFileSync(
        this.logFilePath,
        `${JSON.stringify({ at: new Date().toISOString(), domain, subject: message.subject })}\n`,
        'utf8',
      );
    }
  }
}

export interface ResendConfig {
  apiKey: string;
  from: string;
  apiUrl?: string;
  fetchFn?: typeof fetch;
  logger?: Logger;
}

/**
 * Production transactional email adapter powered by Resend REST API.
 * Logs only recipient domain, subject, and provider message ID — never email body, tokens, or PHI.
 */
export class ResendEmailProvider implements EmailProvider {
  private readonly apiKey: string;
  private readonly from: string;
  private readonly apiUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly logger?: Logger;

  constructor(config: ResendConfig) {
    if (!config.apiKey || !config.from) {
      throw new Error('RESEND_API_KEY and EMAIL_FROM are required for ResendEmailProvider');
    }
    this.apiKey = config.apiKey;
    this.from = config.from;
    this.apiUrl = (config.apiUrl ?? 'https://api.resend.com').replace(/\/+$/, '');
    this.fetchFn = config.fetchFn ?? fetch;
    this.logger = config.logger;
  }

  async send(message: EmailMessage): Promise<void> {
    const res = await this.fetchFn(`${this.apiUrl}/emails`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        text: message.text,
      }),
    });

    if (!res.ok) {
      throw new Error(`Resend email delivery failed with status ${res.status}`);
    }

    const body = (await res.json().catch(() => ({}))) as { id?: string };
    const domain = message.to.split('@')[1] ?? 'unknown';
    this.logger?.info(
      { recipientDomain: domain, subject: message.subject, messageId: body.id ?? null },
      'Resend transactional email dispatched',
    );
  }
}

export class NoopEmailProvider implements EmailProvider {
  public readonly sent: EmailMessage[] = [];

  async send(message: EmailMessage): Promise<void> {
    this.sent.push(message);
  }
}

export class GuardedEmailProvider implements EmailProvider {
  private readonly inner: EmailProvider;
  private readonly perUserMax: number;
  private readonly globalMax: number;
  private readonly windowMs: number;
  private readonly logger?: Logger;
  private globalCount = 0;
  private globalResetAt = 0;
  private readonly perRecipient = new Map<string, { count: number; resetAt: number }>();

  constructor(
    inner: EmailProvider,
    options: { perUserMax?: number; globalMax?: number; windowMs?: number; logger?: Logger } = {},
  ) {
    this.inner = inner;
    this.perUserMax = options.perUserMax ?? 10;
    this.globalMax = options.globalMax ?? 100;
    this.windowMs = options.windowMs ?? 3_600_000;
    this.logger = options.logger;
  }

  async send(message: EmailMessage): Promise<void> {
    const now = Date.now();
    if (now >= this.globalResetAt) {
      this.globalCount = 0;
      this.globalResetAt = now + this.windowMs;
    }

    const recipientKey = message.to.trim().toLowerCase();
    const rec = this.perRecipient.get(recipientKey);
    const activeRec = !rec || now >= rec.resetAt ? { count: 0, resetAt: now + this.windowMs } : rec;

    if (this.globalCount >= this.globalMax || activeRec.count >= this.perUserMax) {
      this.logger?.warn(
        {
          event: 'EMAIL_COST_GUARD_SUPPRESSED',
          recipientDomain: recipientKey.split('@')[1] ?? 'unknown',
          globalCount: this.globalCount,
          perRecipientCount: activeRec.count,
        },
        'Email send suppressed by cost guard cap',
      );
      return;
    }

    this.globalCount += 1;
    activeRec.count += 1;
    this.perRecipient.set(recipientKey, activeRec);

    await this.inner.send(message);
  }
}

export function buildEmailProviderFromEnv(
  env: {
    APP_ENV?: 'local' | 'demo' | 'staging' | 'production';
    EMAIL_PROVIDER: 'console' | 'file' | 'noop' | 'resend';
    RESEND_API_KEY?: string;
    EMAIL_FROM?: string;
    RESEND_API_URL?: string;
    EMAIL_SEND_USER_RATE_LIMIT_MAX?: number;
    EMAIL_SEND_GLOBAL_RATE_LIMIT_MAX?: number;
  },
  logger?: Logger,
): EmailProvider {
  // Demo environments must never dispatch real external emails
  if (env.APP_ENV === 'demo') {
    return env.EMAIL_PROVIDER === 'noop'
      ? new NoopEmailProvider()
      : new DevEmailProvider({ logger });
  }

  const baseProvider =
    env.EMAIL_PROVIDER === 'resend'
      ? new ResendEmailProvider({
          apiKey: env.RESEND_API_KEY ?? '',
          from: env.EMAIL_FROM ?? '',
          apiUrl: env.RESEND_API_URL,
          logger,
        })
      : env.EMAIL_PROVIDER === 'noop'
        ? new NoopEmailProvider()
        : new DevEmailProvider({
            logger,
            logFilePath: env.EMAIL_PROVIDER === 'file' ? '.uploads/dev-emails.log' : undefined,
          });

  if (env.EMAIL_PROVIDER === 'resend') {
    return new GuardedEmailProvider(baseProvider, {
      perUserMax: env.EMAIL_SEND_USER_RATE_LIMIT_MAX ?? 10,
      globalMax: env.EMAIL_SEND_GLOBAL_RATE_LIMIT_MAX ?? 100,
      logger,
    });
  }

  return baseProvider;
}

// Generic non-PHI email builders — NEVER include medication names, diagnoses, or clinical notes.
export function buildNewPrescriptionEmail(to: string): EmailMessage {
  return {
    to,
    subject: 'Heli Care: New prescription available',
    text: 'You have a new prescription in your Heli Care account. Please log in to view it.',
  };
}

export function buildNewRecordEmail(to: string): EmailMessage {
  return {
    to,
    subject: 'Heli Care: New visit summary available',
    text: 'A new consultation summary has been added to your Heli Care account. Log in to view it.',
  };
}

export function buildAppointmentReminderEmail(
  to: string,
  windowLabel: '24 hours' | '1 hour',
): EmailMessage {
  return {
    to,
    subject: `Heli Care: Appointment reminder (${windowLabel})`,
    text: `You have an upcoming appointment in approximately ${windowLabel}. Log in to Heli Care to view details.`,
  };
}

export function buildEmailVerificationEmail(to: string, verificationToken: string): EmailMessage {
  return {
    to,
    subject: 'Heli Care: Verify your email address',
    text: `Use this verification token to verify your Heli Care email address: ${verificationToken}`,
  };
}

export function buildPasswordResetEmail(to: string, resetToken: string): EmailMessage {
  return {
    to,
    subject: 'Heli Care: Password reset request',
    text: `Use this single-use reset token to set a new password: ${resetToken}. If you did not request this, you can ignore this message.`,
  };
}
