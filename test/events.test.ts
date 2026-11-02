import { afterAll, beforeEach, expect, test } from 'vitest';
import { prisma } from '../src/db.js';
import type { PushProvider, Recipient } from '../src/push.js';
import { bearer, makeCustomer, makeStaff, makeVehicle, resetDb, startService, testApp } from './helpers.js';

const pushed: { to: Recipient; title: string }[] = [];
const push: PushProvider = { send: async (to, msg) => { pushed.push({ to, title: msg.title }); } };
const app = await testApp({ push });
await app.listen({ port: 0, host: '127.0.0.1' });
const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
const streams: AbortController[] = [];
afterAll(async () => { streams.forEach((c) => c.abort()); await app.close(); });
beforeEach(async () => { await resetDb(); pushed.length = 0; });

async function listen(headers: Record<string, string>) {
  const ctrl = new AbortController();
  streams.push(ctrl);
  const res = await fetch(`${base}/events`, { headers, signal: ctrl.signal });
  expect(res.status).toBe(200);
  const got: { type: string; data: { id?: string; status?: string } }[] = [];
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  void (async () => {
    let buf = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        buf += value;
        for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
          const chunk = buf.slice(0, i);
          const type = /^event: (.+)$/m.exec(chunk)?.[1];
          const data = /^data: (.+)$/m.exec(chunk)?.[1];
          if (type && data) got.push({ type, data: JSON.parse(data) });
        }
      }
    } catch { /* đóng luồng */ }
  })();
  return got;
}

async function until(cond: () => boolean) {
  for (let i = 0; i < 100 && !cond(); i++) await new Promise((r) => setTimeout(r, 20));
  expect(cond()).toBe(true);
  await new Promise((r) => setTimeout(r, 50)); // cho các luồng khác kịp nhận nếu có
}
const types = (got: { type: string }[]) => got.map((e) => e.type);
const post = (url: string, headers: Record<string, string>, payload?: object) => app.inject({ method: 'POST', url, headers, payload });

test('/events không token bị 401', async () => {
  expect((await app.inject({ method: 'GET', url: '/events' })).statusCode).toBe(401);
});

test('mỗi người chỉ nhận sự kiện mình được thấy; thông báo đẩy tới đúng người', async () => {
  const [a, b] = [await makeCustomer(), await makeCustomer()];
  const vehicle = await makeVehicle();
  const tech = await makeStaff('technician', { vehicle_id: vehicle.id });
  const otherTech = await makeStaff('technician', { vehicle_id: (await makeVehicle()).id });
  const disp = await makeStaff('dispatcher');
  const wh = await makeStaff('warehouse');
  const h = { a: bearer(app, a), t: bearer(app, tech), d: bearer(app, disp), w: bearer(app, wh) };
  const ev = {
    a: await listen(h.a), b: await listen(bearer(app, b)), t: await listen(h.t),
    o: await listen(bearer(app, otherTech)), d: await listen(h.d), w: await listen(h.w),
  };

  const job = (await post('/jobs', h.a, { lat: 10.77, lng: 106.7, vehicle_kind: 'car', description: 'Hết điện' })).json();
  await until(() => ev.d.length === 1 && ev.a.length === 1);
  expect(types(ev.a)).toEqual(['job.created']);
  expect(ev.d[0]!.data.id).toBe(job.id);

  await post(`/jobs/${job.id}/assign`, h.d, { vehicle_id: vehicle.id });
  await post(`/jobs/${job.id}/accept`, h.t);
  await until(() => ev.d.length === 3);
  expect(types(ev.t)).toEqual(['job.assigned', 'job.status_changed']);
  expect(ev.t[1]!.data.status).toBe('accepted');

  await app.inject({ method: 'PUT', url: `/vehicles/${vehicle.id}/location`, headers: h.t, payload: { lat: 10.78, lng: 106.71 } });
  await until(() => ev.d.length === 4 && ev.a.length === 4);
  expect(types(ev.a)).toEqual(['job.created', 'job.assigned', 'job.status_changed', 'vehicle.location_updated']);

  const part = await prisma.part.create({ data: { sku: 'P', name: 'P', reorder_point: 1 } });
  await prisma.stock_movement.create({ data: { type: 'receive', part_id: part.id, to_location_id: vehicle.location_id, qty: 2 } });
  await post(`/jobs/${job.id}/status`, h.t, { status: 'en_route' });
  await post(`/jobs/${job.id}/status`, h.t, { status: 'arrived' });
  await startService(app, job.id, { t: h.t, c: h.a });
  await post(`/jobs/${job.id}/parts`, h.t, { part_id: part.id, qty: 1 });
  await until(() => ev.w.length === 1);
  expect(ev.w[0]).toMatchObject({ type: 'stock.low', data: { part_id: part.id, qty: 1, reorder_point: 1 } });

  expect(ev.b).toEqual([]);
  expect(ev.o).toEqual([]);
  expect(types(ev.w)).toEqual(['stock.low']);
  expect(types(ev.d)).not.toContain('stock.low');
  expect(types(ev.t)).toEqual(['job.assigned', 'job.status_changed', 'vehicle.location_updated', ...Array(5).fill('job.status_changed')]);

  expect(pushed).toContainEqual({ to: { kind: 'staff', id: tech.id }, title: 'Việc mới được gán' });
  expect(pushed.filter((p) => p.to.id === a.id).map((p) => p.title))
    .toEqual([
      'Kỹ thuật viên đã nhận việc', 'Xe cứu hộ đang tới', 'Xe cứu hộ đã tới nơi', 'Đang kiểm tra xe',
      'Chờ bạn duyệt phương án', 'Có báo giá mới', 'Đang xử lý',
    ]);
  expect(pushed.some((p) => p.to.id === b.id || p.to.id === otherTech.id)).toBe(false);
});
