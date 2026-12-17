import { expect, test } from '@playwright/test';
import {
  extractTokenFromEmailText,
  loginViaUi,
  readLatestEmail,
  resetDatabaseToSeed,
} from './helpers/fixtures';

test.beforeEach(async () => {
  await resetDatabaseToSeed();
});

test('patient registration, email verification, login, and forgot/reset password end to end', async ({
  page,
}) => {
  const email = 'riya.e2e@patient.example';
  const initialPassword = 'RiyaInitial!2026';
  const updatedPassword = 'RiyaUpdated!2026';

  await page.goto('/register');
  await page.getByLabel('Full name').fill('Riya Sharma');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Date of birth').fill('1995-07-12');
  await page.getByLabel('Phone number').fill('+91 98111 22334');
  await page.getByLabel(/^Password/).fill(initialPassword);
  await page.getByLabel('Confirm password').fill(initialPassword);
  await page.getByText(/processing my demographic/i).click();
  await page.getByText(/I accept the/i).click();
  await page.getByRole('button', { name: 'Create patient account' }).click();

  await page.waitForURL('**/patient');
  await expect(page.getByText('Verify your email address before booking').first()).toBeVisible();

  // Security check: access/refresh tokens never stored in localStorage/sessionStorage
  const storageKeys = await page.evaluate(() => ({
    local: Object.keys(window.localStorage),
    session: Object.keys(window.sessionStorage),
  }));
  expect(storageKeys.local).toEqual([]);
  expect(storageKeys.session).toEqual([]);

  // Email verification from captured verification message
  await page.getByRole('button', { name: 'Verify email now' }).click();
  await page.waitForURL('**/verify-email');
  const verifMsg = readLatestEmail(email, 'Verify your email');
  const verifToken = extractTokenFromEmailText(verifMsg.text);
  await page.getByLabel('Verification token').fill(verifToken);
  await page.getByRole('button', { name: 'Confirm email address' }).click();
  await expect(page.getByText('Email address confirmed')).toBeVisible();

  // Navigate back to Patient Portal where header Account menu holds Sign out, then sign out
  await page.getByRole('button', { name: 'Find a doctor' }).click();
  await page.waitForURL('**/patient/doctors');
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.waitForURL('**/login');

  await page.goto('/forgot-password');
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Send reset instructions' }).click();
  await expect(page.getByRole('button', { name: 'Enter reset token' })).toBeVisible();

  await page.getByRole('button', { name: 'Enter reset token' }).click();
  await page.waitForURL('**/reset-password');

  const resetMsg = readLatestEmail(email, 'Password reset');
  const resetToken = extractTokenFromEmailText(resetMsg.text);
  await page.getByLabel(/^Reset token/).fill(resetToken);
  await page.getByLabel(/^New password/).fill(updatedPassword);
  await page.getByLabel(/^Confirm new password/).fill(updatedPassword);
  await page.getByRole('button', { name: 'Update password' }).click();
  await expect(page.getByRole('button', { name: 'Sign in with new password' })).toBeVisible();

  // Sign in with new password
  await loginViaUi(page, email, updatedPassword);
  await page.waitForURL('**/patient');
  await expect(page.getByText('Hello, Riya')).toBeVisible();
});
