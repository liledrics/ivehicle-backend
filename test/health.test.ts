import { afterAll, expect, test } from 'vitest';
import { testApp } from './helpers.js';

const app = await testApp();
afterAll(() => app.close());

test('GET /health trả 200', async () => {
  const res = await app.inject({ method: 'GET', url: '/health' });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ status: 'ok' });
});
