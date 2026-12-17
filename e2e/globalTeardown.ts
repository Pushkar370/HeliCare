import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

export default async function globalTeardown() {
  const state = (globalThis as Record<string, unknown>).__E2E_STATE__ as
    | {
        pg: { process?: { pid?: number } };
        pgDir: string;
        uploadDir: string;
        pool: { end: () => Promise<void> };
        apiServer: { close: (cb: () => void) => void };
        viteProc: { pid?: number; killed: boolean; kill: (sig?: string) => void };
      }
    | undefined;

  if (!state) return;

  if (state.viteProc && !state.viteProc.killed && state.viteProc.pid) {
    try {
      execFileSync('taskkill', ['/pid', String(state.viteProc.pid), '/f', '/t'], {
        stdio: 'ignore',
      });
    } catch {
      state.viteProc.kill('SIGKILL');
    }
  }

  await new Promise<void>((resolve) => state.apiServer.close(() => resolve()));
  await state.pool.end().catch(() => {});

  const pgPid = state.pg?.process?.pid;
  if (pgPid) {
    try {
      execFileSync('taskkill', ['/pid', String(pgPid), '/f', '/t'], { stdio: 'ignore' });
    } catch {
      // ignore if already exited
    }
  }

  try {
    if (state.pgDir) {
      fs.rmSync(state.pgDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    }
    fs.rmSync(state.uploadDir, { recursive: true, force: true });
  } catch {
    // Windows file handle cleanup tolerance
  }
}
