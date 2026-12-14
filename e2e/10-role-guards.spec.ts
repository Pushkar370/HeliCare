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

test('role guards enforce 401 unauthenticated, 403 cross-role, and 404 unknown route barriers', async ({
  page,
  browser,
}) => {
  // Unauthenticated visits show HTTP 401
  for (const route of ['/patient', '/doctor', '/admin']) {
    await page.goto(route);
    await expect(page.getByText('HTTP 401')).toBeVisible();
  }

  // Patient -> /doctor, /admin show HTTP 403; /patient/unknown shows HTTP 404
  await loginViaUi(page, SEEDED.patient1Email, SEEDED.demoPassword);
  await page.waitForURL('**/patient');
  await page.goto('/doctor');
  await expect(page.getByText('HTTP 403')).toBeVisible();
  await page.goto('/admin');
  await expect(page.getByText('HTTP 403')).toBeVisible();
  await page.goto('/patient/unknown-route');
  await expect(page.getByText('HTTP 404')).toBeVisible();

  // Doctor -> /patient, /admin show HTTP 403
  const docSecret = await enrollMfaForUser(SEEDED.doc1Email);
  const docCtx = await browser.newContext();
  const docPage = await docCtx.newPage();
  try {
    await loginViaUi(docPage, SEEDED.doc1Email, SEEDED.demoPassword);
    await docPage.getByLabel('Authenticator or recovery code').fill(await generateTotp(docSecret));
    await docPage.getByRole('button', { name: 'Verify and sign in' }).click();
    await docPage.waitForURL('**/doctor');

    await docPage.goto('/patient');
    await expect(docPage.getByText('HTTP 403')).toBeVisible();
    await docPage.goto('/admin');
    await expect(docPage.getByText('HTTP 403')).toBeVisible();
  } finally {
    await docCtx.close();
  }

  // Admin -> /patient, /doctor show HTTP 403
  const adminSecret = await enrollMfaForUser(SEEDED.adminEmail);
  const adminCtx = await browser.newContext();
  const adminPage = await adminCtx.newPage();
  try {
    await loginViaUi(adminPage, SEEDED.adminEmail, SEEDED.demoPassword);
    await adminPage.getByLabel('Authenticator or recovery code').fill(await generateTotp(adminSecret));
    await adminPage.getByRole('button', { name: 'Verify and sign in' }).click();
    await adminPage.waitForURL('**/admin');

    await adminPage.goto('/patient');
    await expect(adminPage.getByText('HTTP 403')).toBeVisible();
    await adminPage.goto('/doctor');
    await expect(adminPage.getByText('HTTP 403')).toBeVisible();
  } finally {
    await adminCtx.close();
  }
});
