import { expect, test } from '@playwright/test';
import {
  loginViaUi,
  resetDatabaseToSeed,
  SEEDED,
} from './helpers/fixtures';

test.beforeEach(async () => {
  await resetDatabaseToSeed();
});

test('two patients racing for the same slot: exactly one succeeds and the second sees a conflict with refreshed slots', async ({
  browser,
}) => {
  const futureDateStr = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();
  const page1 = await ctx1.newPage();
  const page2 = await ctx2.newPage();

  try {
    await loginViaUi(page1, SEEDED.patient1Email, SEEDED.demoPassword);
    await page1.waitForURL('**/patient');

    await loginViaUi(page2, SEEDED.patient2Email, SEEDED.demoPassword);
    await page2.waitForURL('**/patient');

    const bookingUrl = `/patient/doctors/${SEEDED.doc1Id}`;
    await Promise.all([page1.goto(bookingUrl), page2.goto(bookingUrl)]);

    await Promise.all([
      page1.getByLabel('Starting date (IST)').fill(futureDateStr),
      page2.getByLabel('Starting date (IST)').fill(futureDateStr),
    ]);

    const slots1 = page1.locator('[role="group"] button[aria-pressed]');
    const slots2 = page2.locator('[role="group"] button[aria-pressed]');
    await Promise.all([
      slots1.first().waitFor({ state: 'visible' }),
      slots2.first().waitFor({ state: 'visible' }),
    ]);

    const firstSlotLabel = (await slots1.first().innerText()).trim();
    await slots1.first().click();
    await slots2.first().click();

    await page1.getByLabel('Reason for visit').fill('Concurrent race test - Aarav');
    await page2.getByLabel('Reason for visit').fill('Concurrent race test - Nisha');

    // Race both confirmation clicks concurrently
    await Promise.all([
      page1.getByRole('button', { name: 'Confirm appointment booking' }).click(),
      page2.getByRole('button', { name: 'Confirm appointment booking' }).click(),
    ]);

    // Wait until one has navigated to its appointment detail page while the other stays on booking with a conflict message
    await expect(async () => {
      const p1Navigated = /\/patient\/appointments\//.test(page1.url());
      const p2Navigated = /\/patient\/appointments\//.test(page2.url());
      expect(Number(p1Navigated) + Number(p2Navigated)).toBe(1);
    }).toPass({ timeout: 15_000 });

    const loserPage = /\/patient\/appointments\//.test(page1.url()) ? page2 : page1;
    await expect(
      loserPage.getByText(/just booked|taken|not available|refreshed/i).first(),
    ).toBeVisible();

    // Verify refreshed slots no longer list the won slot as available
    await expect(async () => {
      const updatedLabels = await loserPage
        .locator('[role="group"] button[aria-pressed]:not([disabled])')
        .allInnerTexts();
      expect(updatedLabels.map((t) => t.trim())).not.toContain(firstSlotLabel);
    }).toPass({ timeout: 10_000 });
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});
