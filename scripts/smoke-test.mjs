#!/usr/bin/env node
/**
 * Heli Care Post-Deploy Smoke Test
 * Checks /health, /ready, security headers, doctor listing, and optional read-only login flow.
 * Safe for staging and production: explicitly refuses write tests when target environment is production.
 *
 * Usage:
 *   node scripts/smoke-test.mjs --url https://staging.clinic.example --env staging
 *   node scripts/smoke-test.mjs --url https://app.clinic.example --env production
 *   node scripts/smoke-test.mjs --url https://staging.clinic.example --env staging --email test@patient.example --password ...
 */

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = 'true';
      } else {
        args[key] = next;
        i += 1;
      }
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const rawUrl = args.url || process.env.SMOKE_BASE_URL;
const targetEnv = (args.env || process.env.SMOKE_ENV || 'staging').toLowerCase();
const allowWrites = args['allow-writes'] === 'true' || process.env.SMOKE_ALLOW_WRITES === 'true';

if (!rawUrl) {
  console.error('Usage: node scripts/smoke-test.mjs --url <baseUrl> [--env staging|production] [--email ... --password ...]');
  process.exit(1);
}

if (targetEnv === 'production' && allowWrites) {
  console.error('REFUSED: Write smoke tests are strictly forbidden against production.');
  process.exit(1);
}

const baseUrl = rawUrl.replace(/\/+$/, '');

function assert(cond, message) {
  if (!cond) {
    throw new Error(`Smoke assertion failed: ${message}`);
  }
}

async function run() {
  console.log(`[smoke] Target: ${baseUrl} (env=${targetEnv}, allowWrites=${allowWrites})`);

  // 1. Liveness (/health)
  const healthRes = await fetch(`${baseUrl}/health`);
  assert(healthRes.status === 200, `/health returned ${healthRes.status}`);
  const healthBody = await healthRes.json();
  assert(healthBody.status === 'ok', `/health status expected ok, got ${healthBody.status}`);
  console.log('[smoke] /health OK');

  // 2. Readiness (/ready)
  const readyRes = await fetch(`${baseUrl}/ready`);
  assert(readyRes.status === 200, `/ready returned ${readyRes.status}`);
  const readyBody = await readyRes.json();
  assert(readyBody.status === 'ready', `/ready status expected ready, got ${readyBody.status}`);
  assert(readyBody.database === 'connected', `/ready database expected connected, got ${readyBody.database}`);
  console.log(`[smoke] /ready OK (database=${readyBody.database}, jobs=${readyBody.jobs})`);

  // 3. Public frontend & security headers check
  const rootRes = await fetch(`${baseUrl}/`);
  assert(rootRes.status === 200, `GET / returned ${rootRes.status}`);
  assert(
    rootRes.headers.get('x-content-type-options') === 'nosniff',
    'Missing X-Content-Type-Options: nosniff on /',
  );
  const csp = rootRes.headers.get('content-security-policy') || '';
  assert(csp.includes("default-src 'self'"), 'Missing strict Content-Security-Policy on /');
  const perms = rootRes.headers.get('permissions-policy') || '';
  assert(perms.includes('camera=') && perms.includes('microphone='), 'Missing Permissions-Policy for telehealth video');
  console.log('[smoke] Security headers OK');

  // 4. Public doctor discovery endpoint
  const doctorsRes = await fetch(`${baseUrl}/api/doctors?limit=5`);
  assert(doctorsRes.status === 200, `GET /api/doctors returned ${doctorsRes.status}`);
  assert(
    doctorsRes.headers.get('x-content-type-options') === 'nosniff',
    'Missing X-Content-Type-Options: nosniff on /api/doctors',
  );
  const doctorsBody = await doctorsRes.json();
  assert(Array.isArray(doctorsBody.doctors), 'GET /api/doctors did not return doctors array');
  console.log(`[smoke] Doctor listing OK (count=${doctorsBody.doctors.length})`);

  // 5. Optional read-only login check using provided test account
  const email = args.email || process.env.SMOKE_EMAIL;
  const password = args.password || process.env.SMOKE_PASSWORD;
  if (email && password) {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert(loginRes.status === 200, `POST /api/auth/login returned ${loginRes.status}`);
    const loginData = await loginRes.json();
    if (loginData.mfaRequired) {
      console.log('[smoke] Login triggered MFA challenge as expected');
    } else {
      assert(typeof loginData.accessToken === 'string' && loginData.accessToken.length > 10, 'Missing accessToken');
      const meRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${loginData.accessToken}` },
      });
      assert(meRes.status === 200, `GET /api/auth/me returned ${meRes.status}`);
      const setCookie = loginRes.headers.get('set-cookie');
      if (setCookie) {
        await fetch(`${baseUrl}/api/auth/logout`, {
          method: 'POST',
          headers: {
            Cookie: setCookie.split(';')[0],
            'X-CSRF-Check': '1',
          },
        }).catch(() => {});
      }
      console.log('[smoke] Auth login & /api/auth/me verified cleanly');
    }
  } else {
    console.log('[smoke] Skipped login probe (provide --email and --password on staging to test auth)');
  }

  console.log('[smoke] All post-deploy smoke checks passed.');
}

run().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
