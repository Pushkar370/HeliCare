import { expect, test } from '@playwright/test';
import { loginViaUi, resetDatabaseToSeed, SEEDED } from './helpers/fixtures';

test.beforeEach(async () => {
  await resetDatabaseToSeed();
});

test('restores session quietly on reload and shares one single-flight refresh across simultaneous 401 responses', async ({
  page,
}) => {
  await loginViaUi(page, SEEDED.patient1Email, SEEDED.demoPassword);
  await page.waitForURL('**/patient');

  // 1. Navigate cleanly inside SPA, then track refresh calls on a full browser reload
  await page
    .getByRole('navigation', { name: 'Patient navigation' })
    .getByRole('button', { name: 'Appointments' })
    .click();
  await page.waitForURL('**/patient/appointments');

  let reloadRefreshCalls = 0;
  const onReloadReq = (req: import('@playwright/test').Request) => {
    if (req.url().includes('/api/auth/refresh') && req.method() === 'POST') {
      reloadRefreshCalls += 1;
    }
  };
  page.on('request', onReloadReq);

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'My appointments' })).toBeVisible();
  expect(reloadRefreshCalls).toBe(1);
  page.off('request', onReloadReq);

  // 2. Simulate expired access token across simultaneous patient API calls after reload:
  // Intercept first request wave returning HTTP 401 once, then allow real refresh + retry.
  let batchRefreshCalls = 0;
  const expiredRoutesHit = new Set<string>();

  const onBatchRefresh = (req: import('@playwright/test').Request) => {
    if (req.url().includes('/api/auth/refresh') && req.method() === 'POST') {
      batchRefreshCalls += 1;
    }
  };
  page.on('request', onBatchRefresh);

  await page.route('**/api/patient/appointments**', async (route) => {
    const key = 'appointments';
    if (!expiredRoutesHit.has(key)) {
      expiredRoutesHit.add(key);
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Expired access token' } }),
      });
      return;
    }
    await route.continue();
  });

  await page.route('**/api/notifications**', async (route) => {
    const key = 'notifications';
    if (!expiredRoutesHit.has(key)) {
      expiredRoutesHit.add(key);
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Expired access token' } }),
      });
      return;
    }
    await route.continue();
  });

  // Trigger both endpoints simultaneously via UI navigation (Patient Overview queries appointments + notifications + prescriptions concurrently)
  await page.getByRole('navigation', { name: 'Patient navigation' }).getByRole('button', { name: 'Overview' }).click();
  await expect(page.getByText('Hello, Aarav')).toBeVisible();
  await expect(page.getByText('Total visits')).toBeVisible();

  // Only ONE refresh POST should have fired across concurrent 401 retries
  expect(batchRefreshCalls).toBe(1);
});
