import { expect, test } from '@playwright/test';
import {
  enrollMfaForUser,
  generateTotp,
  loginViaUi,
  resetDatabaseToSeed,
  SEEDED,
  setKnownInviteTokenForDoctor,
} from './helpers/fixtures';

test.beforeEach(async () => {
  await resetDatabaseToSeed();
});

test('admin journey: onboard doctor by invite, accept invite, verify, deactivate with re-auth, analytics, and audit log', async ({
  page,
  browser,
}) => {
  const adminSecret = await enrollMfaForUser(SEEDED.adminEmail);
  await loginViaUi(page, SEEDED.adminEmail, SEEDED.demoPassword);
  await expect(page.getByRole('heading', { name: 'Two-Factor Verification' })).toBeVisible();
  // Use single-use recovery code for login so subsequent sensitive re-auth has an unconsumed TOTP step
  await page.getByLabel('Authenticator or recovery code').fill('E2ERECOV1234');
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await page.waitForURL('**/admin');

  // 1. Analytics dashboard renders aggregate series
  await expect(page.getByRole('heading', { name: 'Operations Analytics' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Appointments per day by status' })).toBeVisible();

  // 2. Doctors directory -> invite clinician (invite token stays hidden from UI)
  await page
    .locator('aside[aria-label="Admin navigation"]')
    .getByRole('button', { name: 'Doctors Directory' })
    .click();
  await page.waitForURL('**/admin/doctors');

  const newDocEmail = 'dr.meera.e2e@clinic.example';
  await page.getByRole('button', { name: 'Onboard doctor' }).click();
  await page.getByLabel('Full name').fill('Dr. Meera Nair');
  await page.getByLabel('Work email').fill(newDocEmail);
  await page.getByLabel('Specialty').fill('Dermatology');
  await page.getByLabel('Medical license number').fill('MCI-48210');
  await page.getByLabel('Qualifications').fill('MBBS, MD');
  await page
    .getByLabel('Clinical bio')
    .fill('Specialist in clinical dermatology and teledermatology consultations.');
  await page.getByRole('button', { name: 'Send clinician invite' }).click();
  await expect(page.getByText('Invitation sent for Dr. Meera Nair')).toBeVisible();
  await expect(page.getByText(/Invite tokens are hidden from the UI by policy/i)).toBeVisible();

  // 3. Invited doctor activates account via /accept-invite in a separate browser context
  const inviteToken = 'e2e_known_doctor_invite_token_32chars_ok';
  await setKnownInviteTokenForDoctor(newDocEmail, inviteToken);

  const docCtx = await browser.newContext();
  const docPage = await docCtx.newPage();
  try {
    await docPage.goto(`/accept-invite?token=${inviteToken}`);
    await docPage.getByLabel(/^New password/).fill('MeeraDocPass!2026');
    await docPage.getByLabel(/^Confirm password/).fill('MeeraDocPass!2026');
    await docPage.getByRole('button', { name: 'Activate account' }).click();
    await expect(docPage.getByText('Your clinician account is ready.')).toBeVisible();
  } finally {
    await docCtx.close();
  }

  // 4. Admin verifies Dr. Meera Nair, then deactivates with password + MFA re-authentication
  const meeraRow = page.locator('tr', { hasText: 'Dr. Meera Nair' });
  await meeraRow.getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Verify clinician license' })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm change' }).click();
  await expect(meeraRow.getByText('Verified', { exact: true })).toBeVisible();

  await meeraRow.getByRole('button', { name: 'Deactivate', exact: true }).click();
  await expect(page.getByLabel('Confirm your admin password')).toBeVisible();
  await page.getByLabel('Confirm your admin password').fill(SEEDED.demoPassword);
  await page.getByLabel('6-digit authenticator code').fill(await generateTotp(adminSecret));
  await page.getByRole('button', { name: 'Confirm change' }).click();
  await expect(meeraRow.getByText('Inactive', { exact: true })).toBeVisible();

  // 5. Audit log viewer shows lifecycle audit actions and zero clinical text
  await page
    .locator('aside[aria-label="Admin navigation"]')
    .getByRole('button', { name: 'Audit Logs' })
    .click();
  await page.waitForURL('**/admin/audit');
  await page.getByLabel('Filter by action code').fill('DOCTOR_DEACTIVATED');
  await expect(page.locator('table').getByText('DOCTOR_DEACTIVATED').first()).toBeVisible();

  const auditMainText = await page.locator('main').innerText();
  expect(auditMainText).not.toContain('Paracetamol');
  expect(auditMainText).not.toContain('Borderline dyslipidemia');
});
