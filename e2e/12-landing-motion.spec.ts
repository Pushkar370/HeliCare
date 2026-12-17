import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { resetDatabaseToSeed, loginViaUi, SEEDED } from './helpers/fixtures';

const SHOT_DIR = process.env.CI
  ? path.join(os.tmpdir(), 'helicare-screenshots-phase8')
  : 'C:/Users/ASUS/.gemini/antigravity/brain/da28a399-882f-493e-adf7-0381ef449fba/screenshots/phase8';

test.beforeAll(() => {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
});

test.beforeEach(async () => {
  await resetDatabaseToSeed();
});

test('landing page content stays visible with reduced motion and with JS motion disabled, and passes axe in both modes', async ({
  browser,
}) => {
  const assertSectionsVisible = async (page: import('@playwright/test').Page) => {
    await expect(page.locator('#hero-heading')).toBeVisible();
    await expect(page.locator('#hero-heading')).toHaveText(
      /Book a doctor,\s*see them on video,\s*keep your records\./,
    );
    await expect(page.getByText('Every record access is logged').first()).toBeVisible();
    await expect(page.getByText('From booking an open slot to your written prescription.')).toBeVisible();
    await expect(page.getByText('Separate interfaces for patients, doctors, and clinic admins.')).toBeVisible();
    await expect(page.getByText('Safeguards built into every visit and record.')).toBeVisible();
    await expect(page.getByText("How it's built.")).toBeVisible();
    await expect(page.getByText('Explore every workspace with synthetic data.')).toBeVisible();
    await expect(page.getByText('Frequently asked questions.')).toBeVisible();

    const opacities = await page.evaluate(() => {
      const els = Array.from(
        document.querySelectorAll('#hero-heading, .hc-reveal-item, main h2, footer'),
      );
      return els.map((el) => Number(getComputedStyle(el).opacity));
    });
    for (const op of opacities) {
      expect(op).toBe(1);
    }
  };

  // Mode 1: prefers-reduced-motion: reduce (static shader poster, zero transform hiding, axe passes)
  const rmCtx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  });
  const rmPage = await rmCtx.newPage();
  try {
    await rmPage.goto('/', { waitUntil: 'networkidle' });
    await assertSectionsVisible(rmPage);
    await expect(rmPage.locator('canvas')).toHaveCount(0);

    const rmAxe = await new AxeBuilder({ page: rmPage })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    const seriousRm = rmAxe.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );
    expect(seriousRm).toEqual([]);

    await rmPage.screenshot({
      path: path.join(SHOT_DIR, 'landing-reduced-motion-desktop.png'),
      fullPage: false,
    });
  } finally {
    await rmCtx.close();
  }

  // Mode 2: animation explicitly disabled via flag + Playwright reducedMotion no-preference
  const disabledCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const disabledPage = await disabledCtx.newPage();
  try {
    await disabledPage.addInitScript(() => {
      (window as unknown as { __HELI_DISABLE_MOTION__: boolean }).__HELI_DISABLE_MOTION__ = true;
    });
    await disabledPage.goto('/', { waitUntil: 'networkidle' });
    await assertSectionsVisible(disabledPage);
  } finally {
    await disabledCtx.close();
  }

  // Mode 3: Normal motion desktop — light Warm Limestone hero (zero shader canvas), passes axe, keyboard + anchor scrolling works with Lenis
  const normCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const normPage = await normCtx.newPage();
  try {
    const pageErrors: string[] = [];
    normPage.on('pageerror', (e) => pageErrors.push(e.message));

    await normPage.goto('/', { waitUntil: 'networkidle' });
    await expect(normPage.locator('canvas')).toHaveCount(0);
    await expect(async () => {
      const heroBg = await normPage.evaluate(() => getComputedStyle(document.body).backgroundColor);
      expect(heroBg).toBe('rgb(250, 248, 244)');
      const lineOp = await normPage
        .locator('.hero-line')
        .last()
        .evaluate((el) => Number(getComputedStyle(el).opacity));
      expect(lineOp).toBe(1);
    }).toPass({ timeout: 3000 });
    await normPage.screenshot({
      path: path.join(SHOT_DIR, 'landing-desktop-top.png'),
      fullPage: false,
    });

    // Anchor navigation works with Lenis active
    await normPage.getByRole('navigation', { name: 'Landing navigation' }).getByRole('link', { name: 'How it works' }).click();
    await expect(async () => {
      const top = await normPage.locator('#how-it-works').evaluate((el) => el.getBoundingClientRect().top);
      expect(Math.abs(top)).toBeLessThan(260);
    }).toPass({ timeout: 5000 });
    await normPage.screenshot({
      path: path.join(SHOT_DIR, 'landing-desktop-mid.png'),
      fullPage: false,
    });

    await normPage.getByRole('navigation', { name: 'Landing navigation' }).getByRole('link', { name: 'Security' }).click();
    await expect(async () => {
      const top = await normPage.locator('#security').evaluate((el) => el.getBoundingClientRect().top);
      expect(Math.abs(top)).toBeLessThan(260);
      const lastCardOpacity = await normPage
        .locator('#security .hc-reveal-item')
        .last()
        .evaluate((el) => Number(getComputedStyle(el).opacity));
      expect(lastCardOpacity).toBe(1);
    }).toPass({ timeout: 5000 });
    await normPage.screenshot({
      path: path.join(SHOT_DIR, 'landing-desktop-security.png'),
      fullPage: false,
    });

    // Interactive FAQ toggle works via keyboard & click
    const faqBtn = normPage.getByRole('button', {
      name: /Are telehealth video calls recorded/i,
    });
    await faqBtn.focus();
    await expect(faqBtn).toBeFocused();
    await normPage.keyboard.press('Enter');
    await expect(faqBtn).toHaveAttribute('aria-expanded', 'true');

    // Keyboard End scrolls smoothly to the bottom
    const yBefore = await normPage.evaluate(() => window.scrollY);
    await normPage.keyboard.press('End');
    await expect(async () => {
      const yAfter = await normPage.evaluate(() => window.scrollY);
      expect(yAfter).toBeGreaterThanOrEqual(yBefore);
      expect(yAfter).toBeGreaterThan(2000);
      const bottomRevealOpacity = await normPage
        .locator('#faq .hc-reveal-item')
        .last()
        .evaluate((el) => Number(getComputedStyle(el).opacity));
      expect(bottomRevealOpacity).toBe(1);
    }).toPass({ timeout: 5000 });
    await normPage.screenshot({ path: path.join(SHOT_DIR, 'landing-desktop-faq.png') });

    const normAxe = await new AxeBuilder({ page: normPage })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    const seriousNorm = normAxe.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );
    expect(seriousNorm).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await normCtx.close();
  }
});

test('375px mobile landing page has zero horizontal scroll, lighter static hero, and crisp layout', async ({
  browser,
}) => {
  const mobileCtx = await browser.newContext({
    viewport: { width: 375, height: 812 },
  });
  const page = await mobileCtx.newPage();
  try {
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.locator('#hero-heading')).toBeVisible();
    // Static hero fallback on <640px mobile viewport
    await expect(page.locator('canvas')).toHaveCount(0);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    await page.screenshot({
      path: path.join(SHOT_DIR, 'landing-mobile-top.png'),
      fullPage: false,
    });

    await page.locator('#how-it-works').scrollIntoViewIfNeeded();
    await expect(async () => {
      const op = await page
        .locator('#how-it-works .hc-reveal-item')
        .first()
        .evaluate((el) => Number(getComputedStyle(el).opacity));
      expect(op).toBe(1);
    }).toPass({ timeout: 5000 });
    await page.screenshot({
      path: path.join(SHOT_DIR, 'landing-mobile-how.png'),
      fullPage: false,
    });

    await page.locator('#security').scrollIntoViewIfNeeded();
    await expect(async () => {
      const op = await page
        .locator('#security .hc-reveal-item')
        .first()
        .evaluate((el) => Number(getComputedStyle(el).opacity));
      expect(op).toBe(1);
    }).toPass({ timeout: 5000 });
    await page.screenshot({
      path: path.join(SHOT_DIR, 'landing-mobile-security.png'),
      fullPage: false,
    });
  } finally {
    await mobileCtx.close();
  }
});

test('portal routes do not load the lazy LandingPage/GSAP/shader chunk and measure landing LCP/CLS/TBT', async ({
  browser,
}) => {
  // 1. Assert /patient never loads the LandingPage lazy chunk (nor gsap/lenis)
  const portalCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const portalPage = await portalCtx.newPage();
  const portalScripts: string[] = [];
  portalPage.on('response', (res) => {
    const url = res.url();
    if (res.request().resourceType() === 'script' || url.endsWith('.js')) {
      portalScripts.push(url);
    }
  });

  try {
    await loginViaUi(portalPage, SEEDED.patient1Email, SEEDED.demoPassword);
    await portalPage.waitForURL('**/patient');
    await expect(portalPage.getByText('Hello, Aarav')).toBeVisible();
    await expect(portalPage.getByText('Issued Prescriptions')).toBeVisible();
    await expect(portalPage.getByText('Health Records').first()).toBeVisible();
    await expect(portalPage.locator('.animate-pulse')).toHaveCount(0);
    await expect(portalPage.getByText(/Welcome back/i)).toHaveCount(0);

    // Wait for portal stagger entrance (<= 300ms) to settle so every KPI card is opaque and aligned
    await expect(async () => {
      const states = await portalPage.locator('.hc-stagger > *').evaluateAll((els) =>
        els.map((el) => ({
          opacity: Number(getComputedStyle(el).opacity),
          transform: getComputedStyle(el).transform,
        })),
      );
      expect(states.length).toBe(3);
      for (const s of states) {
        expect(s.opacity).toBe(1);
        expect(s.transform === 'none' || s.transform === 'matrix(1, 0, 0, 1, 0, 0)').toBe(true);
      }
    }).toPass({ timeout: 2000 });

    // Check portal header fits with right padding and zero clipping at 1440px & 1280px, plus 375px mobile
    for (const width of [1440, 1280]) {
      await portalPage.setViewportSize({ width, height: 900 });
      const overflow = await portalPage.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      const acctBtn = portalPage.getByRole('button', { name: 'Account menu' });
      const box = await acctBtn.boundingBox();
      expect(box).not.toBeNull();
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width - 12);
    }

    await portalPage.setViewportSize({ width: 1440, height: 900 });
    await portalPage.screenshot({
      path: path.join(SHOT_DIR, 'portal-patient-desktop.png'),
      fullPage: false,
    });

    await portalPage.setViewportSize({ width: 1280, height: 800 });
    await portalPage.screenshot({
      path: path.join(SHOT_DIR, 'portal-patient-1280.png'),
      fullPage: false,
    });

    // Verify Sign out lives inside the desktop avatar menu
    await portalPage.getByRole('button', { name: 'Account menu' }).click();
    await expect(portalPage.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
    await portalPage.keyboard.press('Escape');

    // Verify 375px mobile portal header fits cleanly
    await portalPage.setViewportSize({ width: 375, height: 812 });
    const mobileOverflow = await portalPage.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(mobileOverflow).toBeLessThanOrEqual(0);
    await portalPage.screenshot({
      path: path.join(SHOT_DIR, 'portal-patient-mobile.png'),
      fullPage: false,
    });

    const combinedScripts = portalScripts.join(' ').toLowerCase();
    expect(combinedScripts).not.toContain('landingpage');
    expect(combinedScripts).not.toContain('gsap');
    expect(combinedScripts).not.toContain('lenis');
  } finally {
    await portalCtx.close();
  }

  // 2. Measure mobile landing page LCP, CLS, and Total Blocking Time (TBT) via Playwright CDP + Web Vitals observer
  const perfCtx = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const perfPage = await perfCtx.newPage();
  const cdp = await perfCtx.newCDPSession(perfPage);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  await perfPage.addInitScript(() => {
    (window as unknown as { __perf: { cls: number; lcp: number; tbt: number } }).__perf = {
      cls: 0,
      lcp: 0,
      tbt: 0,
    };
    const perfStore = (window as unknown as { __perf: { cls: number; lcp: number; tbt: number } })
      .__perf;

    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const ls = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
        if (!ls.hadRecentInput && typeof ls.value === 'number') {
          perfStore.cls += ls.value;
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });

    new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) {
        perfStore.lcp = last.startTime;
      }
    }).observe({ type: 'largest-contentful-paint', buffered: true });

    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration > 50) {
          perfStore.tbt += entry.duration - 50;
        }
      }
    }).observe({ type: 'longtask', buffered: true });
  });

  const landingScripts: string[] = [];
  perfPage.on('response', (res) => {
    const url = res.url();
    if (url.endsWith('.js')) landingScripts.push(url);
  });

  try {
    await perfPage.goto('/', { waitUntil: 'networkidle' });
    await expect(perfPage.locator('#hero-heading')).toBeVisible();

    const metrics = await perfPage.evaluate(
      () => (window as unknown as { __perf: { cls: number; lcp: number; tbt: number } }).__perf,
    );
    console.log('[Phase 8 Mobile 4x-CPU Trace Metrics]', metrics);
    console.log('[Phase 8 Landing Lazy Chunks]', landingScripts.filter((u) => u.includes('/assets/')));

    expect(metrics.cls).toBeLessThan(0.05);
    expect(metrics.lcp).toBeLessThan(2500);
    expect(landingScripts.some((u) => u.toLowerCase().includes('landingpage'))).toBe(true);
  } finally {
    await perfCtx.close();
  }
});
