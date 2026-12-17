import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import {
  enrollMfaForUser,
  generateTotp,
  insertAppointment,
  loginViaUi,
  resetDatabaseToSeed,
  SEEDED,
} from './helpers/fixtures';

async function expectNoSeriousOrCriticalA11yViolations(
  page: import('@playwright/test').Page,
  label: string,
) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();

  const failing = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );

  if (failing.length > 0) {
    const summary = failing
      .map(
        (v) =>
          `[${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} node(s): ${v.nodes
            .slice(0, 2)
            .map((n) => n.target.join(' '))
            .join(', ')})`,
      )
      .join('\n');
    throw new Error(`Accessibility violations on ${label}:\n${summary}`);
  }
}

test.beforeEach(async () => {
  await resetDatabaseToSeed();
});

test('axe accessibility audit across public, patient, doctor, and admin portals at desktop and 375px', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);

  const checkBothViewports = async (
    targetPage: import('@playwright/test').Page,
    route: string,
    waitText: string | RegExp,
  ) => {
    await targetPage.setViewportSize({ width: 1440, height: 900 });
    await targetPage.goto(route, { waitUntil: 'networkidle' });
    await expect(targetPage.getByText(waitText).first()).toBeVisible();
    await expect(async () => {
      const opacities = await targetPage.evaluate(() =>
        Array.from(document.querySelectorAll('.hero-stagger, .hero-line, .hc-stagger > *')).map((el) =>
          Number(getComputedStyle(el).opacity),
        ),
      );
      for (const op of opacities) {
        expect(op).toBe(1);
      }
    }).toPass({ timeout: 5000 });
    await expectNoSeriousOrCriticalA11yViolations(targetPage, `${route} [desktop 1440px]`);

    await targetPage.setViewportSize({ width: 375, height: 812 });
    await expectNoSeriousOrCriticalA11yViolations(targetPage, `${route} [mobile 375px]`);
    await targetPage.setViewportSize({ width: 1440, height: 900 });
  };

  // 1. Public & Auth Routes
  await checkBothViewports(page, '/', /Heli Care/i);
  await checkBothViewports(page, '/login', /Sign in/i);
  await checkBothViewports(page, '/register', /Create a patient account/i);
  await checkBothViewports(page, '/legal/privacy', /Essential Cookies Only/i);

  // 2. Patient Routes
  await loginViaUi(page, SEEDED.patient1Email, SEEDED.demoPassword);
  await page.waitForURL('**/patient');
  await checkBothViewports(page, '/patient', /Hello, Aarav/i);
  await checkBothViewports(page, '/patient/doctors', /Dr\. Ananya Rao/i);
  await checkBothViewports(page, `/patient/doctors/${SEEDED.doc1Id}`, /Choose an IST appointment slot/i);
  await checkBothViewports(page, '/patient/appointments', /Appointments/i);
  await checkBothViewports(page, '/patient/prescriptions', /Digital Prescriptions/i);
  await checkBothViewports(page, '/patient/records', /Health Records/i);
  await checkBothViewports(page, '/patient/privacy', /Consent & Data Rights/i);
  await checkBothViewports(page, '/patient/notifications', /Notifications/i);

  // 3. Doctor Routes
  const docSecret = await enrollMfaForUser(SEEDED.doc1Email);
  const liveAptId = await insertAppointment({
    startOffsetMinutes: -2,
    status: 'confirmed',
    reason: 'A11y audit consult',
  });
  const docCtx = await browser.newContext();
  const docPage = await docCtx.newPage();
  try {
    await loginViaUi(docPage, SEEDED.doc1Email, SEEDED.demoPassword);
    await docPage.getByLabel('Authenticator or recovery code').fill(await generateTotp(docSecret));
    await docPage.getByRole('button', { name: 'Verify and sign in' }).click();
    await docPage.waitForURL('**/doctor');

    await checkBothViewports(docPage, '/doctor', /Dr\. Ananya Rao/i);
    await checkBothViewports(docPage, `/doctor/appointments/${liveAptId}`, /Patient Summary/i);
    await checkBothViewports(docPage, '/doctor/availability', /Availability/i);
    await checkBothViewports(docPage, '/doctor/profile', /Two-Factor Authentication/i);
  } finally {
    await docCtx.close();
  }

  // 4. Admin Routes
  const adminSecret = await enrollMfaForUser(SEEDED.adminEmail);
  const adminCtx = await browser.newContext();
  const adminPage = await adminCtx.newPage();
  try {
    await loginViaUi(adminPage, SEEDED.adminEmail, SEEDED.demoPassword);
    await adminPage
      .getByLabel('Authenticator or recovery code')
      .fill(await generateTotp(adminSecret));
    await adminPage.getByRole('button', { name: 'Verify and sign in' }).click();
    await adminPage.waitForURL('**/admin');

    await checkBothViewports(adminPage, '/admin', /Operations Analytics/i);
    await checkBothViewports(adminPage, '/admin/doctors', /Doctors Directory/i);
    await checkBothViewports(adminPage, '/admin/appointments', /Appointments Monitor/i);
    await checkBothViewports(adminPage, '/admin/audit', /Audit Log Viewer/i);
    await checkBothViewports(adminPage, '/admin/privacy', /Patient Data Rights Queue/i);
    await checkBothViewports(adminPage, '/admin/security', /Two-Factor Authentication/i);
  } finally {
    await adminCtx.close();
  }
});

test('keyboard-only navigation for modals, time slot picker, and video call controls', async ({
  page,
  browser,
}) => {
  const futureAptId = await insertAppointment({
    startOffsetMinutes: 48 * 60,
    status: 'confirmed',
    reason: 'Keyboard modal & slot test',
  });
  const liveAptId = await insertAppointment({
    startOffsetMinutes: -2,
    status: 'in_progress',
    reason: 'Keyboard call control test',
  });

  await loginViaUi(page, SEEDED.patient1Email, SEEDED.demoPassword);
  await page.waitForURL('**/patient');

  // 1. Slot Picker keyboard-only navigation (Tab -> ArrowRight -> Enter)
  const futureDateStr = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  await page.goto(`/patient/doctors/${SEEDED.doc1Id}`);
  await page.getByLabel('Starting date (IST)').fill(futureDateStr);
  const firstSlot = page.locator('[role="group"] button[aria-pressed]:not([disabled])').first();
  await firstSlot.waitFor({ state: 'visible' });
  await firstSlot.focus();
  await expect(firstSlot).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');

  // Verify second slot became selected via aria-pressed="true" using keyboard only
  const secondSlot = page.locator('[role="group"] button[aria-pressed]:not([disabled])').nth(1);
  if ((await secondSlot.count()) > 0) {
    await expect(secondSlot).toHaveAttribute('aria-pressed', 'true');
  } else {
    await expect(firstSlot).toHaveAttribute('aria-pressed', 'true');
  }

  // 2. Modal keyboard-only open, Escape dismiss, and focus restoration
  await page.goto(`/patient/appointments/${futureAptId}`);
  const cancelBtn = page.getByRole('button', { name: 'Cancel visit' });
  await cancelBtn.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(cancelBtn).toBeFocused();

  // 3. Call Controls keyboard-only mute/camera/leave during live call
  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'] });
  const callPage = await ctx.newPage();
  try {
    await loginViaUi(callPage, SEEDED.patient1Email, SEEDED.demoPassword);
    await callPage.waitForURL('**/patient');
    await callPage.goto(`/patient/appointments/${liveAptId}/call`);
    await callPage.getByRole('button', { name: 'Grant Telehealth Video Consent' }).click();
    await expect(callPage.getByRole('button', { name: 'Microphone ready' })).toBeVisible();
    await callPage.getByRole('button', { name: 'Enter consultation' }).click();

    await expect(callPage.getByText('Connected', { exact: true }).first()).toBeVisible();
    const muteBtn = callPage.getByRole('button', { name: 'Mute', exact: true });
    await expect(muteBtn).toBeEnabled();
    await muteBtn.focus();
    await expect(muteBtn).toBeFocused();
    await callPage.keyboard.press('Enter');
    await expect(callPage.getByRole('button', { name: 'Unmute', exact: true })).toBeVisible();

    await callPage.keyboard.press('Tab');
    await callPage.keyboard.press('Enter');
    await expect(callPage.getByRole('button', { name: 'Camera off', exact: true })).toBeVisible();
  } finally {
    await ctx.close();
  }
});
