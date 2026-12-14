import { expect, test } from '@playwright/test';
import {
  insertAppointment,
  loginViaUi,
  resetDatabaseToSeed,
  SEEDED,
} from './helpers/fixtures';

test.beforeEach(async () => {
  await resetDatabaseToSeed();
});

test('allows reschedule and cancel outside the 2-hour cutoff, and blocks both inside 2 hours', async ({
  page,
}) => {
  // 1. Appointment > 48h away -> can reschedule and cancel
  const modifiableAptId = await insertAppointment({
    startOffsetMinutes: 48 * 60,
    status: 'confirmed',
    reason: 'Modifiable follow-up check',
  });

  // 2. Appointment 45 min away -> inside 2-hour cutoff -> buttons disabled
  const lockedAptId = await insertAppointment({
    startOffsetMinutes: 45,
    status: 'confirmed',
    reason: 'Locked near-term check',
  });

  await loginViaUi(page, SEEDED.patient1Email, SEEDED.demoPassword);
  await page.waitForURL('**/patient');

  // Verify near-term cutoff enforcement on UI
  await page.goto(`/patient/appointments/${lockedAptId}`);
  await expect(page.getByText('Locked near-term check')).toBeVisible();
  await expect(page.getByText(/2 hours/i).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reschedule' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Cancel visit' })).toBeDisabled();

  // Verify modifiable appointment can be rescheduled, then cancelled
  await page.goto(`/patient/appointments/${modifiableAptId}`);
  const futureDateStr = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  await page.getByRole('button', { name: 'Reschedule' }).click();
  await expect(page.getByRole('heading', { name: 'Reschedule appointment' })).toBeVisible();
  await page.locator('[role="dialog"]').getByLabel('Starting date (IST)').fill(futureDateStr);

  const modalSlots = page.locator('[role="dialog"] [role="group"] button[aria-pressed]');
  await modalSlots.first().waitFor({ state: 'visible' });
  await modalSlots.first().click();
  await page.getByRole('button', { name: 'Confirm new time' }).click();
  await expect(page.getByText('Appointment rescheduled').first()).toBeVisible();

  await page.getByRole('button', { name: 'Cancel visit' }).click();
  await expect(page.getByText('Cancel this appointment?')).toBeVisible();
  await page
    .getByLabel('Reason for cancellation (optional)')
    .fill('Rescheduling policy verified');
  await page.getByRole('button', { name: 'Confirm cancellation' }).click();
  await expect(page.getByText('Rescheduling policy verified')).toBeVisible();
});
