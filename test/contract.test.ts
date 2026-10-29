import { afterAll, expect, test } from 'vitest';
import { testApp } from './helpers.js';

const app = await testApp();
afterAll(() => app.close());

const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
const spec = app.swagger() as { paths: Record<string, Record<string, unknown>> };
const documented = Object.entries(spec.paths)
  .flatMap(([path, ops]) => Object.keys(ops).filter((m) => METHODS.includes(m)).map((m) => `${m.toUpperCase()} ${path.replace(/\{(\w+)\}/g, ':$1')}`))
  .sort();
const implemented = app.routeList
  .filter((r) => r.method !== 'HEAD' && !r.url.startsWith('/docs'))
  .map((r) => `${r.method} ${r.url}`)
  .sort();

test('mọi đường dẫn trong openapi.yaml đều có route', () => {
  expect(documented.length).toBeGreaterThan(30);
  expect(documented.filter((d) => !implemented.includes(d))).toEqual([]);
});

test('mọi route đều có trong openapi.yaml', () => {
  expect(implemented.filter((r) => !documented.includes(r))).toEqual([]);
});

test('Swagger UI phục vụ tại /docs', async () => {
  const res = await app.inject({ method: 'GET', url: '/docs/' });
  expect(res.statusCode).toBe(200);
  expect(res.headers['content-type']).toMatch(/html/);
  const json = await app.inject({ method: 'GET', url: '/docs/json' });
  expect(json.json().info.title).toBe('iVehicle API');
});
