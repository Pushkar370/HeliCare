import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const errors = [];

// 1. Verify .gitignore ignores .env files
const gitignorePath = path.join(rootDir, '.gitignore');
if (!fs.existsSync(gitignorePath)) {
  errors.push('Missing root .gitignore file.');
} else {
  const gitignore = fs.readFileSync(gitignorePath, 'utf8');
  if (!/^\.env$/m.test(gitignore) || !/^\.env\.\*$/m.test(gitignore)) {
    errors.push('.gitignore must exclude .env and .env.* files.');
  }
}

// 2. Verify no .env files are tracked in git (except .env.example)
try {
  const trackedRaw = execFileSync('git', ['ls-files'], { cwd: rootDir, encoding: 'utf8' });
  const trackedFiles = trackedRaw.split(/\r?\n/).filter(Boolean);
  for (const rel of trackedFiles) {
    const base = path.basename(rel);
    if (base === '.env' || (base.startsWith('.env.') && base !== '.env.example')) {
      errors.push(`Tracked secret env file detected in git index: ${rel}`);
    }
  }
} catch {
  // Non-git environment fallback
}

// 3. Verify backend/.env.example documents required configuration keys
const envExamplePath = path.join(rootDir, 'backend', '.env.example');
if (!fs.existsSync(envExamplePath)) {
  errors.push('Missing backend/.env.example.');
} else {
  const envExample = fs.readFileSync(envExamplePath, 'utf8');
  const requiredKeys = [
    'NODE_ENV',
    'APP_ENV',
    'PORT',
    'DATABASE_URL',
    'DIRECT_DATABASE_URL',
    'DATABASE_SSL',
    'DB_POOL_MAX',
    'CORS_ORIGINS',
    'JWT_ACCESS_SECRET',
    'JWT_ACCESS_TTL',
    'REFRESH_TOKEN_TTL_DAYS',
    'COOKIE_SECURE',
    'DEMO_MODE',
    'RATE_LIMIT_STORE',
    'LOGIN_RATE_LIMIT_WINDOW_MS',
    'LOGIN_RATE_LIMIT_MAX',
    'LOGIN_LOCKOUT_THRESHOLD',
    'LOGIN_LOCKOUT_SECONDS',
    'UPLOAD_RATE_LIMIT_MAX',
    'VIDEO_JOIN_RATE_LIMIT_MAX',
    'S3_BUCKET',
    'MALWARE_SCANNER',
    'FILE_SIGNING_SECRET',
    'MFA_ENCRYPTION_KEY',
    'RETENTION_AUDIT_LOGS_DAYS',
    'RESEND_API_KEY',
    'EMAIL_FROM',
    'VIDEO_PROVIDER',
    'DAILY_API_KEY',
  ];
  for (const key of requiredKeys) {
    const pattern = new RegExp(`^#?\\s*${key}=`, 'm');
    if (!pattern.test(envExample)) {
      errors.push(`backend/.env.example is missing documented key: ${key}`);
    }
  }
}

// 4. Scan repository files for accidental hardcoded secret material
const SECRET_PATTERNS = [
  { name: 'Private Key Block', regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'AWS Access Key ID', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'GitHub PAT', regex: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/ },
  { name: 'Stripe Live Key', regex: /\bsk_live_[A-Za-z0-9]{16,}\b/ },
  { name: 'Slack Bot Token', regex: /\bxoxb-[0-9]{10,}-[A-Za-z0-9-]{16,}\b/ },
  { name: 'Google API Key', regex: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  {
    name: 'Hardcoded Daily API Key',
    regex: /DAILY_API_KEY\s*[:=]\s*['"]?[a-f0-9]{48,}['"]?/i,
  },
];

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.uploads', 'coverage']);
const SELF_REL = path.normalize('scripts/secret-scan.mjs');

function walk(dirPath) {
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (entry.isFile()) {
      const rel = path.relative(rootDir, full);
      if (rel === SELF_REL || entry.name === 'package-lock.json') continue;
      if (entry.name === '.env' || (entry.name.startsWith('.env.') && entry.name !== '.env.example')) {
        continue;
      }
      if (!/\.(ts|tsx|js|jsx|mjs|cjs|json|md|yml|yaml|sql|example)$/i.test(entry.name)) {
        continue;
      }
      const content = fs.readFileSync(full, 'utf8');
      for (const { name, regex } of SECRET_PATTERNS) {
        if (regex.test(content)) {
          errors.push(`Potential ${name} found in ${rel}`);
        }
      }
    }
  }
}

walk(rootDir);

if (errors.length > 0) {
  console.error('Secret scan failed:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('Secret scan passed: zero leaked secrets, .env excluded, and .env.example complete.');
