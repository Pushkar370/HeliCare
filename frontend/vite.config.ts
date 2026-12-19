import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function resolveAppCommit(): string {
  const fromEnv =
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.VITE_APP_COMMIT ||
    process.env.RENDER_GIT_COMMIT;
  if (fromEnv && fromEnv.trim()) return fromEnv.trim().slice(0, 7);
  try {
    const gitDir = path.resolve(__dirname, '..', '.git');
    const head = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
    if (head.startsWith('ref:')) {
      const refPath = head.slice(4).trim();
      const sha = fs.readFileSync(path.join(gitDir, refPath), 'utf8').trim();
      return sha.slice(0, 7);
    }
    return head.slice(0, 7);
  } catch {
    return 'dev';
  }
}

const sharedServerConfig = {
  port: 5173,
  headers: {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy':
      'camera=(self "https://*.daily.co"), microphone=(self "https://*.daily.co"), geolocation=(), payment=()',
  },
  proxy: {
    '/api': {
      target: 'http://localhost:4000',
      changeOrigin: true,
    },
    '/health': {
      target: 'http://localhost:4000',
      changeOrigin: true,
    },
  },
};

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_COMMIT__: JSON.stringify(resolveAppCommit()),
  },
  server: sharedServerConfig,
  preview: sharedServerConfig,
});
