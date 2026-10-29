import { defineConfig } from 'vitest/config';

try { process.loadEnvFile('.env'); } catch { /* CI đặt biến môi trường trực tiếp */ }

export default defineConfig({
  test: {
    env: { NODE_ENV: 'test', DATABASE_URL: process.env.TEST_DATABASE_URL ?? '' },
    globalSetup: ['test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 20000,
  },
});
