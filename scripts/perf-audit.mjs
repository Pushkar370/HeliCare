import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { chromium } from '@playwright/test';

const gzip = promisify(zlib.gzip);
const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'frontend', 'dist');
const ASSETS_DIR = path.join(DIST_DIR, 'assets');

const MIME_BY_EXT = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
};

async function startStaticServer(port) {
  const server = http.createServer(async (req, res) => {
    const reqPath = (req.url ?? '/').split('?')[0];
    const relPath = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    let fullPath = path.resolve(DIST_DIR, relPath);
    if (!fullPath.startsWith(DIST_DIR)) {
      res.writeHead(403).end();
      return;
    }

    let data;
    try {
      const stat = await fs.stat(fullPath);
      if (stat.isDirectory()) throw new Error('dir');
      data = await fs.readFile(fullPath);
    } catch {
      fullPath = path.join(DIST_DIR, 'index.html');
      data = await fs.readFile(fullPath);
    }

    const ext = path.extname(fullPath);
    const headers = {
      'Content-Type': MIME_BY_EXT[ext] ?? 'application/octet-stream',
      ...(relPath.startsWith('assets/')
        ? { 'Cache-Control': 'public, max-age=31536000, immutable' }
        : { 'Cache-Control': 'no-cache' }),
    };

    const acceptGzip = String(req.headers['accept-encoding'] ?? '').includes('gzip');
    if (acceptGzip && ['.html', '.js', '.css', '.svg', '.json'].includes(ext)) {
      const gz = await gzip(data);
      res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip' });
      res.end(gz);
      return;
    }
    res.writeHead(200, headers);
    res.end(data);
  });

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return server;
}

async function analyzeBundles() {
  const entries = await fs.readdir(ASSETS_DIR);
  const files = [];
  for (const name of entries) {
    if (!name.endsWith('.js') && !name.endsWith('.css')) continue;
    const raw = await fs.readFile(path.join(ASSETS_DIR, name));
    const gz = await gzip(raw);
    files.push({
      file: name,
      rawKb: Number((raw.length / 1024).toFixed(2)),
      gzipKb: Number((gz.length / 1024).toFixed(2)),
    });
  }
  files.sort((a, b) => b.rawKb - a.rawKb);
  return files;
}

async function measureLandingVitals(baseUrl) {
  const browser = await chromium.launch({
    channel: process.env.CI ? undefined : 'msedge',
    headless: true,
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();

  await page.addInitScript(() => {
    window.__perfMetrics = { lcp: 0, fcp: 0, cls: 0, tbtMs: 0 };
    const lcpObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__perfMetrics.lcp = Math.max(window.__perfMetrics.lcp, entry.startTime);
      }
    });
    lcpObs.observe({ type: 'largest-contentful-paint', buffered: true });
    window.__lcpObs = lcpObs;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === 'first-contentful-paint') {
          window.__perfMetrics.fcp = entry.startTime;
        }
      }
    }).observe({ type: 'paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) {
          window.__perfMetrics.cls += entry.value;
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration > 50) {
          window.__perfMetrics.tbtMs += entry.duration - 50;
        }
      }
    }).observe({ type: 'longtask', buffered: true });
  });

  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
    latency: 150,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);

  const result = await page.evaluate(() => {
    const paintEntries = performance.getEntriesByType('paint');
    const fcpEntry = paintEntries.find((e) => e.name === 'first-contentful-paint');
    const extraLcp = window.__lcpObs?.takeRecords?.() ?? [];
    for (const entry of extraLcp) {
      window.__perfMetrics.lcp = Math.max(window.__perfMetrics.lcp, entry.startTime);
    }
    const fcpVal = window.__perfMetrics.fcp || fcpEntry?.startTime || 0;
    const nav = performance.getEntriesByType('navigation')[0];
    const scripts = performance
      .getEntriesByType('resource')
      .filter((r) => r.initiatorType === 'script')
      .map((r) => r.name.split('/').pop());
    return {
      ...window.__perfMetrics,
      fcp: fcpVal,
      lcp: window.__perfMetrics.lcp || fcpVal,
      domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      loadEventMs: nav ? Math.round(nav.loadEventEnd) : null,
      loadedScripts: scripts,
    };
  });

  await browser.close();
  return {
    fcpMs: Math.round(result.fcp),
    lcpMs: Math.round(result.lcp),
    cls: Number(result.cls.toFixed(4)),
    tbtMs: Math.round(result.tbtMs),
    domContentLoadedMs: result.domContentLoadedMs,
    loadEventMs: result.loadEventMs,
    loadedScriptsOnLanding: result.loadedScripts,
  };
}

async function main() {
  const port = 4179;
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = await startStaticServer(port);
  try {
    const bundles = await analyzeBundles();
    const landingVitals = await measureLandingVitals(baseUrl);
    console.log(
      JSON.stringify(
        {
          ok: landingVitals.lcpMs <= 2500 && landingVitals.cls <= 0.05 && landingVitals.tbtMs <= 200,
          budgets: { lcpMaxMs: 2500, clsMax: 0.05, tbtMaxMs: 200 },
          landingMobileProfile: landingVitals,
          topBundles: bundles.slice(0, 12),
        },
        null,
        2,
      ),
    );
  } finally {
    server.close();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Perf audit failed:', err);
    process.exit(1);
  });
