import { expect, test } from '@playwright/test';
import {
  generateTotp,
  loginViaUi,
  resetDatabaseToSeed,
  SEEDED,
} from './helpers/fixtures';

test.beforeEach(async () => {
  await resetDatabaseToSeed();
});

test('mandatory MFA enrollment and login challenge for doctor and admin', async ({
  page,
  browser,
}) => {
  // 1. Admin without MFA is redirected to /admin/security to enroll TOTP
  await loginViaUi(page, SEEDED.adminEmail, SEEDED.demoPassword);
  await page.waitForURL('**/admin/security');
  await page.getByRole('button', { name: 'Set up authenticator MFA' }).click();

  const adminSecretEl = page.locator('[data-testid="mfa-manual-secret"]');
  await adminSecretEl.waitFor({ state: 'visible' });
  const adminSecret = (await adminSecretEl.innerText()).trim();

  await page.getByLabel('6-digit authenticator code').fill(await generateTotp(adminSecret));
  await page.getByRole('button', { name: /Verify & activate MFA/i }).click();
  await expect(page.getByText('Save your one-time recovery codes', { exact: true })).toBeVisible();

  const recoveryCode = (
    await page.locator('[aria-label="One-time recovery codes"] code').first().innerText()
  ).trim();

  // Sign out -> login prompts Two-Factor Verification -> single-use recovery code succeeds
  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await page.waitForURL('**/login');

  await loginViaUi(page, SEEDED.adminEmail, SEEDED.demoPassword);
  await expect(page.getByRole('heading', { name: 'Two-Factor Verification' })).toBeVisible();
  await page.getByLabel('Authenticator or recovery code').fill(recoveryCode);
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await page.waitForURL('**/admin');
  await expect(page.getByRole('heading', { name: 'Operations Analytics' })).toBeVisible();

  // 2. Doctor without MFA is redirected to /doctor/profile#mfa to enroll TOTP
  const docCtx = await browser.newContext();
  const docPage = await docCtx.newPage();
  try {
    await loginViaUi(docPage, SEEDED.doc1Email, SEEDED.demoPassword);
    await docPage.waitForURL('**/doctor/profile**');
    await docPage.getByRole('button', { name: 'Set up authenticator MFA' }).click();
    const docSecretEl = docPage.locator('[data-testid="mfa-manual-secret"]');
    await docSecretEl.waitFor({ state: 'visible' });
    const docSecret = (await docSecretEl.innerText()).trim();

    await docPage.getByLabel('6-digit authenticator code').fill(await generateTotp(docSecret));
    await docPage.getByRole('button', { name: /Verify & activate MFA/i }).click();
    await expect(docPage.getByText('Two-factor authentication enabled')).toBeVisible();

    const docRecovery = (
      await docPage.locator('[aria-label="One-time recovery codes"] code').first().innerText()
    ).trim();

    await docPage.getByRole('button', { name: 'Sign out' }).first().click();
    await docPage.waitForURL('**/login');

    await loginViaUi(docPage, SEEDED.doc1Email, SEEDED.demoPassword);
    await expect(docPage.getByRole('heading', { name: 'Two-Factor Verification' })).toBeVisible();
    await docPage.getByLabel('Authenticator or recovery code').fill(docRecovery);
    await docPage.getByRole('button', { name: 'Verify and sign in' }).click();
    await docPage.waitForURL('**/doctor');
  } finally {
    await docCtx.close();
  }
});
