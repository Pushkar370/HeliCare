import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import EmbeddedPostgres from 'embedded-postgres';

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close();
        return reject(new Error('Failed to get free port'));
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

let pgInstance: EmbeddedPostgres | null = null;
let dataDir = '';

export async function setup() {
  if (process.env.CI_POSTGRES_HOST) {
    process.env.TEST_PG_PORT = process.env.CI_POSTGRES_PORT || '5432';
    return;
  }

  const port = await getFreePort();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'helicare-pg-shared-'));
  pgInstance = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: 'postgres',
    password: 'postgres',
    port,
    persistent: true,
    onLog: () => {},
  });

  await pgInstance.initialise();
  await pgInstance.start();
  process.env.TEST_PG_PORT = String(port);
}

export async function teardown() {
  if (pgInstance) {
    const proc = (pgInstance as unknown as { process?: { pid?: number } }).process;
    if (proc?.pid) {
      try {
        execFileSync('taskkill', ['/pid', String(proc.pid), '/f', '/t'], { stdio: 'ignore' });
      } catch {
        try {
          process.kill(proc.pid);
        } catch {
          // ignore
        }
      }
    }
    pgInstance = null;
  }
  if (dataDir) {
    try {
      fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    } catch {
      // ignore temp cleanup lock on Windows
    }
  }
}
