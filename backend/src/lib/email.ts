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

export function buildEmailProviderFromEnv(
  env: {
    EMAIL_PROVIDER: 'console' | 'file' | 'resend';
    RESEND_API_KEY?: string;
    EMAIL_FROM?: string;
    RESEND_API_URL?: string;
  },
  logger?: Logger,
): EmailProvider {
  if (env.EMAIL_PROVIDER === 'resend') {
    return new ResendEmailProvider({
      apiKey: env.RESEND_API_KEY ?? '',
      from: env.EMAIL_FROM ?? '',
      apiUrl: env.RESEND_API_URL,
      logger,
    });
  }
  return new DevEmailProvider({
    logger,
    logFilePath: env.EMAIL_PROVIDER === 'file' ? '.uploads/dev-emails.log' : undefined,
  });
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
