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

/**
 * Production email adapter placeholder (e.g. Resend / AWS SES / Postmark).
 */
export class ExternalEmailAdapterStub implements EmailProvider {
  async send(_message: EmailMessage): Promise<void> {
    throw new Error('External email provider is not configured in v1 dev/test mode');
  }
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
