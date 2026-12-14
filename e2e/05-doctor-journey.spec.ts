import { expect, test } from '@playwright/test';
import {
  enrollMfaForUser,
  generateTotp,
  insertAppointment,
  loginViaUi,
  resetDatabaseToSeed,
  SEEDED,
} from './helpers/fixtures';

test.beforeEach(async () => {
  await resetDatabaseToSeed();
});

test('doctor journey: schedule, start visit inside window, record, issue Rx, correct Rx, and end visit', async ({
  page,
}) => {
  const secret = await enrollMfaForUser(SEEDED.doc1Email);
  const futureAptId = await insertAppointment({
    startOffsetMinutes: 24 * 60,
    status: 'confirmed',
    reason: 'Future scheduled visit',
  });
  const activeAptId = await insertAppointment({
    startOffsetMinutes: -2,
    status: 'confirmed',
    reason: 'Active consultation window visit',
  });

  await loginViaUi(page, SEEDED.doc1Email, SEEDED.demoPassword);
  await expect(page.getByRole('heading', { name: 'Two-Factor Verification' })).toBeVisible();
  await page.getByLabel('Authenticator or recovery code').fill(await generateTotp(secret));
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await page.waitForURL('**/doctor');

  // Verify future appointment cannot be started before the 10-minute join window
  await page.goto(`/doctor/appointments/${futureAptId}`);
  await expect(page.getByRole('button', { name: 'Start visit' })).toBeDisabled();

  // Open in-window appointment workbench -> Start visit
  await page.goto(`/doctor/appointments/${activeAptId}`);
  await page.getByRole('button', { name: 'Start visit' }).click();
  await expect(page.getByRole('button', { name: 'Mark completed' })).toBeEnabled();

  // Save medical record (diagnosis + vitals + visit notes) under Write Clinical Record tab
  await page.getByRole('tab', { name: 'Write Clinical Record' }).click();
  await page.getByLabel('Record title').fill('Video Pharyngitis Follow-Up');
  await page.getByLabel('Diagnosis / impression').fill('Mild viral pharyngitis');
  await page.getByLabel('Blood pressure (mmHg)').fill('118/76');
  await page.getByLabel('Heart rate (bpm)').fill('76');
  await page
    .getByLabel('Clinical notes')
    .fill('Throat mild erythema, no exudate. Advised warm saline gargles.');
  await page.getByRole('button', { name: 'Save clinical record' }).click();
  await expect(page.getByText(/Clinical record saved/i).first()).toBeVisible();

  // Create Draft Rx -> Issue v1 -> Create Correction v2 -> Print View
  await page.getByRole('tab', { name: /Prescription/i }).click();
  await page.getByLabel('Diagnosis / impression').fill('Mild viral pharyngitis');
  await page.getByLabel('Medication name').fill('Paracetamol');
  await page.getByLabel('Dosage').fill('500 mg');
  await page.getByLabel('Frequency').fill('PRN twice daily');
  await page.getByLabel('Duration').fill('5 days');
  await page.getByRole('button', { name: 'Create draft prescription' }).click();
  await expect(page.getByText(/Draft v1 saved/i).first()).toBeVisible();

  await page.getByRole('button', { name: 'Issue prescription' }).click();
  await page.getByRole('button', { name: /Confirm & issue Rx/i }).click();
  await expect(page.getByText('Issued v1')).toBeVisible();

  await page.getByRole('button', { name: 'Create correction version' }).click();
  await expect(page.getByRole('heading', { name: /Create correction version \(v2\)/i })).toBeVisible();
  await page.locator('[role="dialog"]').getByLabel('Dosage').fill('650 mg');
  await page.getByRole('button', { name: 'Save & issue correction' }).click();
  await expect(page.getByText('Issued v2')).toBeVisible();

  await page.getByRole('button', { name: 'Print view' }).first().click();
  await page.waitForURL('**/doctor/prescriptions/*');
  await expect(page.getByText('Digital Prescription')).toBeVisible();

  // Return to workbench & complete the visit
  await page.goto(`/doctor/appointments/${activeAptId}`);
  await page.getByRole('button', { name: 'Mark completed' }).click();
  await expect(page.getByText('completed', { exact: true }).first()).toBeVisible();
});
