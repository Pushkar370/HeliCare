import pino from 'pino';

export function createLogger(level = 'info') {
  return pino({
    level,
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
        '*.fileToken',
        '*.signedToken',
        '*.signedUrl',
        '*.clinical_notes',
        '*.clinicalNotes',
        '*.diagnosis',
        '*.allergies',
        '*.emergency_contact',
        '*.emergencyContact',
        '*.phone',
        '*.email',
      ],
      censor: '[REDACTED]',
    },
  });
}
