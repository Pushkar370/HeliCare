import { expect, test } from '@playwright/test';
import {
  enrollMfaForUser,
  generateTotp,
  loginViaUi,
  resetDatabaseToSeed,
  SEEDED,
} from './helpers/fixtures';

test.beforeEach(async () => {
  await resetDatabaseToSeed();
});

test('consent withdrawal blocks dependent features, re-authenticated data export produces user archive, and erasure request surfaces for admin review', async ({
  page,
  browser,
}) => {
  await loginViaUi(page, SEEDED.patient1Email, SEEDED.demoPassword);
  await page.waitForURL('**/patient');

  // 1. Open Consent & Data Rights -> withdraw data_processing consent
  await page
    .getByRole('navigation', { name: 'Patient navigation' })
    .getByRole('button', { name: 'Privacy & Rights' })
    .click();
  await page.waitForURL('**/patient/privacy');
  await expect(page.getByRole('heading', { name: 'Consent & Data Rights' })).toBeVisible();

  await page.getByRole('button', { name: 'Withdraw', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Withdraw consent?' })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm withdrawal' }).click();
  await expect(page.getByText(/Consent withdrawn/i).first()).toBeVisible();

  // Try booking an appointment while data_processing is withdrawn -> clear block message
  const futureDateStr = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  await page.goto(`/patient/doctors/${SEEDED.doc1Id}`);
  await page.getByLabel('Starting date (IST)').fill(futureDateStr);
  const slotBtns = page.locator('[role="group"] button[aria-pressed]');
  await slotBtns.first().waitFor({ state: 'visible' });
  await slotBtns.first().click();
  await page.getByLabel('Reason for visit').fill('Should be blocked by withdrawn consent');
  await page.getByRole('button', { name: 'Confirm appointment booking' }).click();
  await expect(page.getByText(/consent/i).first()).toBeVisible();
  expect(page.url()).toContain(`/patient/doctors/${SEEDED.doc1Id}`);

  // Re-grant consent -> return to Data Export & Rights
  await page.goto('/patient/privacy');
  await page.getByRole('button', { name: 'Grant consent' }).first().click();
  await expect(page.getByText('Consent granted and recorded')).toBeVisible();

  // 2. Re-authenticated JSON Data Export
  await page.getByRole('tab', { name: /Data Export & Rights/i }).click();
  await page.getByRole('button', { name: 'Export my data (JSON)' }).click();
  await expect(page.getByRole('heading', { name: 'Verify identity before data export' })).toBeVisible();

  await page.getByLabel('Current password').fill(SEEDED.demoPassword);
  await page.getByRole('button', { name: 'Confirm & generate export' }).click();
  const downloadBtn = page.getByRole('button', { name: 'Download archive' }).first();
  await downloadBtn.waitFor({ state: 'visible' });

  const downloadPromise = page.waitForEvent('download');
  await downloadBtn.click();
  const dl = await downloadPromise;
  const archivePath = await dl.path();
  expect(archivePath).toBeTruthy();

  // 3. Submit Account Closure / Erasure request -> visible on Admin Privacy Queue
  await page.getByRole('button', { name: 'Account closure / erasure' }).click();
  await page
    .getByLabel('Reason for closure / erasure request (optional)')
    .fill('E2E erasure workflow check');
  await page.getByRole('button', { name: 'Request account closure' }).click();
  await expect(page.getByRole('heading', { name: /Request account closure & anonymization/i })).toBeVisible();
  await page.getByRole('button', { name: 'Submit erasure request' }).click();
  await expect(page.getByText('erasure').first()).toBeVisible();

  const adminSecret = await enrollMfaForUser(SEEDED.adminEmail);
  const adminCtx = await browser.newContext();
  const adminPage = await adminCtx.newPage();
  try {
    await loginViaUi(adminPage, SEEDED.adminEmail, SEEDED.demoPassword);
    await adminPage.getByLabel('Authenticator or recovery code').fill(await generateTotp(adminSecret));
    await adminPage.getByRole('button', { name: 'Verify and sign in' }).click();
    await adminPage.waitForURL('**/admin');
    await adminPage.goto('/admin/privacy');
    await expect(adminPage.getByText('E2E erasure workflow check')).toBeVisible();
  } finally {
    await adminCtx.close();
  }
});
