import pino from 'pino';

export function createLogger(level = 'info') {
  return pino({
    level,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        '*.password',
        '*.password_hash',
        '*.passwordHash',
        '*.token',
        '*.accessToken',
        '*.refreshToken',
        '*.clinical_notes',
        '*.diagnosis',
        '*.allergies',
        '*.emergency_contact',
        '*.phone',
        '*.email',
      ],
      censor: '[REDACTED]',
    },
  });
}
