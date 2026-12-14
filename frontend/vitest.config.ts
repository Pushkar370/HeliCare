import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: [
        'src/lib/formatDate.ts',
        'src/lib/api/client.ts',
        'src/app/AuthContext.tsx',
        'src/components/ui/DateTimePickers.tsx',
        'src/components/ui/QueryErrorState.tsx',
        'src/components/ui/EmptyState.tsx',
        'src/components/ui/Modal.tsx',
      ],
      thresholds: {
        lines: 70,
        functions: 70,
        statements: 70,
        branches: 60,
      },
    },
  },
});
