import { defineConfig } from 'vitest/config';

try { process.loadEnvFile('.env'); } catch { /* CI đặt biến môi trường trực tiếp */ }

export default defineConfig({
  test: {
    env: { NODE_ENV: 'test', DATABASE_URL: process.env.TEST_DATABASE_URL ?? '' },
    exclude: ['**/node_modules/**', 'apps/**'], // app có bộ test riêng: cd apps/technician && npm test
    globalSetup: ['test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 20000,
  },
});
