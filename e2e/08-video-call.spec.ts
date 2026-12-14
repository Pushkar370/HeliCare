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

test('video call end-to-end with consent gating, two browser contexts, mute/note/complete, and media error states', async ({
  browser,
}) => {
  const docSecret = await enrollMfaForUser(SEEDED.doc1Email);
  const futureAptId = await insertAppointment({
    startOffsetMinutes: 24 * 60,
    status: 'confirmed',
    reason: 'Future join window check',
  });
  const liveAptId = await insertAppointment({
    startOffsetMinutes: -2,
    status: 'confirmed',
    reason: 'Live E2E fake video call',
  });

  const patientCtx = await browser.newContext({
    permissions: ['camera', 'microphone'],
  });
  const doctorCtx = await browser.newContext({
    permissions: ['camera', 'microphone'],
  });

  const patientPage = await patientCtx.newPage();
  const doctorPage = await doctorCtx.newPage();

  try {
    // 1. Patient signs in -> checks future join window blocked -> grants telehealth video consent on live slot -> Waiting Room
    await loginViaUi(patientPage, SEEDED.patient1Email, SEEDED.demoPassword);
    await patientPage.waitForURL('**/patient');

    await patientPage.goto(`/patient/appointments/${futureAptId}/call`);
    await expect(patientPage.getByText(/Join opens 10 minutes before your slot/i)).toBeVisible();

    await patientPage.goto(`/patient/appointments/${liveAptId}/call`);
    await expect(patientPage.getByRole('heading', { name: 'Pre-call Device Check' })).toBeVisible();
    await expect(patientPage.getByText('This call is not recorded').first()).toBeVisible();
    await patientPage.getByRole('button', { name: 'Grant Telehealth Video Consent' }).click();
    await expect(patientPage.getByText('Video consultation consent recorded')).toBeVisible();

    await expect(patientPage.getByRole('button', { name: 'Microphone ready' })).toBeVisible();
    await patientPage.getByRole('button', { name: 'Test speaker' }).click();
    await patientPage.getByRole('button', { name: 'Enter consultation' }).click();
    await expect(patientPage.getByText(/Waiting for Dr. Ananya Rao to start the visit/i)).toBeVisible();

    // 2. Doctor signs in with MFA -> opens call split-view -> starts visit -> patient joins In-Call
    await loginViaUi(doctorPage, SEEDED.doc1Email, SEEDED.demoPassword);
    await expect(doctorPage.getByRole('heading', { name: 'Two-Factor Verification' })).toBeVisible();
    await doctorPage.getByLabel('Authenticator or recovery code').fill(await generateTotp(docSecret));
    await doctorPage.getByRole('button', { name: 'Verify and sign in' }).click();
    await doctorPage.waitForURL('**/doctor');

    await doctorPage.goto(`/doctor/appointments/${liveAptId}/call`);
    await expect(doctorPage.getByText(/Aarav Patel is waiting in the waiting room/i)).toBeVisible();
    await doctorPage.getByRole('button', { name: 'Start visit' }).first().click();
    await expect(doctorPage.getByRole('button', { name: /End visit & mark completed/i })).toBeVisible();

    // Patient enters call automatically
    await expect(patientPage.getByText(/This call is not recorded or transcribed/i)).toBeVisible();
    await expect(patientPage.getByText('Connected', { exact: true }).first()).toBeVisible();
    await patientPage.getByRole('button', { name: 'Mute', exact: true }).click();
    await expect(patientPage.getByRole('button', { name: 'Unmute', exact: true })).toBeVisible();

    // Verify offline/reconnect state banner cleanly
    await patientCtx.setOffline(true);
    await expect(patientPage.getByText(/Network connection lost/i)).toBeVisible();
    await patientCtx.setOffline(false);

    // Doctor saves clinical note and ends visit
    await doctorPage.getByLabel('Diagnosis / impression').fill('Tension headache');
    await doctorPage.getByLabel('Clinical notes').fill('Assessed live video visit.');
    await doctorPage.getByRole('button', { name: 'Save note' }).click();
    await expect(doctorPage.getByText('Quick clinical note saved')).toBeVisible();

    await doctorPage.getByRole('button', { name: /End visit & mark completed/i }).click();
    await doctorPage.getByRole('button', { name: /Confirm end & complete/i }).click();
    await doctorPage.waitForURL(`**/doctor/appointments/${liveAptId}`);

    await expect(patientPage.getByText('Consultation session ended')).toBeVisible();
  } finally {
    await patientCtx.close();
    await doctorCtx.close();
  }
});

test('video device error states: permission denied, audio-only no-camera, and unsupported browser', async ({
  browser,
}) => {
  const aptId = await insertAppointment({
    startOffsetMinutes: -2,
    status: 'confirmed',
    reason: 'Media error states test',
  });

  const cases: Array<{ initFn: () => void; expectText: string }> = [
    {
      initFn: () => {
        Object.defineProperty(navigator, 'mediaDevices', {
          configurable: true,
          value: {
            getUserMedia: () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')),
          },
        });
      },
      expectText: 'Device access required',
    },
    {
      initFn: () => {
        Object.defineProperty(navigator, 'mediaDevices', {
          configurable: true,
          value: {
            getUserMedia: async (constraints?: MediaStreamConstraints) => {
              if (constraints?.video) {
                throw new DOMException('Camera missing', 'NotFoundError');
              }
              const ac = new AudioContext();
              return ac.createMediaStreamDestination().stream;
            },
          },
        });
      },
      expectText: 'Audio-only mode active',
    },
    {
      initFn: () => {
        Object.defineProperty(navigator, 'mediaDevices', {
          configurable: true,
          value: undefined,
        });
      },
      expectText: 'Browser unsupported for video consultations',
    },
  ];

  for (const c of cases) {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    try {
      await p.addInitScript(c.initFn);
      await loginViaUi(p, SEEDED.patient1Email, SEEDED.demoPassword);
      await p.waitForURL('**/patient');
      await p.goto(`/patient/appointments/${aptId}/call`);
      await expect(p.getByText(c.expectText).first()).toBeVisible();
    } finally {
      await ctx.close();
    }
  }
});
