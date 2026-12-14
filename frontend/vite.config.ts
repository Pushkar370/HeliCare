import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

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
  server: sharedServerConfig,
  preview: sharedServerConfig,
});
