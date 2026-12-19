import pino, { DestinationStream } from 'pino';

export function scrubSensitiveString(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_JWT]');
}

function scrubValue(val: unknown, seen = new WeakSet<object>(), depth = 0): unknown {
  if (typeof val === 'string') {
    return scrubSensitiveString(val);
  }
  if (val === null || typeof val !== 'object') {
    return val;
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (val instanceof Buffer) {
    return '[Buffer]';
  }
  if (seen.has(val)) {
    return '[Circular]';
  }
  if (depth > 8) {
    return '[MaxDepth]';
  }
  seen.add(val);

  if (Array.isArray(val)) {
    return val.map((item) => scrubValue(item, seen, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (
      /^(password|newPassword|password_hash|passwordHash|token|accessToken|refreshToken|inviteToken|resetToken|verificationToken|mfaChallengeToken|manualSecret|otpauthUrl|recoveryCodes|totpCode|mfa_secret_enc|fileToken|signedToken|signedUrl|meetingToken|videoToken|roomToken|dailyApiKey|DAILY_API_KEY|livekitApiKey|LIVEKIT_API_KEY|livekitApiSecret|LIVEKIT_API_SECRET|clinical_notes|clinicalNotes|diagnosis|allergies|emergency_contact|emergencyContact|phone|email|medication_name|medicationName|dosage|fullName|full_name|patientName|cookie|authorization|set-cookie)$/i.test(
        k,
      )
    ) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = scrubValue(v, seen, depth + 1);
    }
  }
  return out;
}

export function createLogger(level = 'info', destination?: DestinationStream) {
  return pino(
    {
      level,
      formatters: {
        log(object) {
          const safeClone: Record<string, unknown> = {};
          const passthrough: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(object)) {
            if (k === 'req' || k === 'res') {
              passthrough[k] = v;
            } else {
              safeClone[k] = v;
            }
          }
          return {
            ...passthrough,
            ...(scrubValue(safeClone) as Record<string, unknown>),
          };
        },
      },
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.query.token',
          'res.headers["set-cookie"]',
          '*.password',
          '*.newPassword',
          '*.password_hash',
          '*.passwordHash',
          '*.token',
          '*.accessToken',
          '*.refreshToken',
          '*.inviteToken',
          '*.resetToken',
          '*.verificationToken',
          '*.mfaChallengeToken',
          '*.manualSecret',
          '*.otpauthUrl',
          '*.recoveryCodes',
          '*.totpCode',
          '*.mfa_secret_enc',
          '*.fileToken',
          '*.signedToken',
          '*.signedUrl',
          '*.meetingToken',
          '*.videoToken',
          '*.roomToken',
          '*.dailyApiKey',
          '*.DAILY_API_KEY',
          '*.livekitApiKey',
          '*.LIVEKIT_API_KEY',
          '*.livekitApiSecret',
          '*.LIVEKIT_API_SECRET',
          '*.clinical_notes',
          '*.clinicalNotes',
          '*.diagnosis',
          '*.allergies',
          '*.emergency_contact',
          '*.emergencyContact',
          '*.medication_name',
          '*.medicationName',
          '*.dosage',
          '*.fullName',
          '*.full_name',
          '*.patientName',
          '*.phone',
          '*.email',
        ],
        censor: '[REDACTED]',
      },
    },
    destination,
  );
}
