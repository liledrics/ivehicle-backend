import { afterAll, beforeEach, expect, test } from 'vitest';
import type { job_status } from '@prisma/client';
import { prisma } from '../src/db.js';
import { bearer, makeCustomer, makeStaff, makeVehicle, resetDb, testApp } from './helpers.js';

const app = await testApp();
afterAll(() => app.close());
beforeEach(resetDb);

const at = (hhmm: string, day = '2026-10-01') => new Date(`${day}T${hhmm}:00+07:00`);

async function job(created: string, status: job_status, assigns: string[], day?: string) {
  const c = await makeCustomer();
  const j = await prisma.rescue_job.create({ data: { customer_id: c.id, lat: 10, lng: 106, description: 'x', status, created_at: at(created, day) } });
  for (const a of assigns) {
    await prisma.job_event.create({ data: { job_id: j.id, from_status: 'new', to_status: 'assigned', actor_kind: 'system', created_at: at(a, day) } });
  }
}

test('chỉ số khớp đáp án tính tay', async () => {
  // J1: gán sau 10 phút, xong tại chỗ. J2: gán sau 20 phút (từ chối, gán lại lúc 10:40 — không tính), phải kéo xe.
  // J3: chưa gán, huỷ. J4: gán sau 30 phút, xong tại chỗ. J5: ngày khác, nằm ngoài phạm vi.
  await job('10:00', 'completed', ['10:10']);
  await job('10:00', 'towing_needed', ['10:20', '10:40']);
  await job('11:00', 'cancelled', []);
  await job('12:00', 'completed', ['12:30']);
  await job('09:00', 'completed', ['09:01'], '2026-09-30');

  const tech = await makeStaff('technician', { vehicle_id: (await makeVehicle()).id });
  const loc = (await prisma.rescue_vehicle.findUniqueOrThrow({ where: { id: tech.vehicle_id! } })).location_id;
  const part = await prisma.part.create({ data: { sku: 'P1', name: 'P1' } });
  for (const status of ['approved', 'approved', 'approved', 'rejected', 'pending'] as const) {
    await prisma.replenishment_request.create({ data: { part_id: part.id, qty: 1, to_location_id: loc, requested_by: tech.id, status, created_at: at('13:00') } });
  }

  const h = bearer(app, await makeStaff('admin'));
  const url = `/reports/kpis?from=${encodeURIComponent('2026-10-01T00:00:00+07:00')}&to=${encodeURIComponent('2026-10-02T00:00:00+07:00')}`;
  const res = await app.inject({ method: 'GET', url, headers: h });
  expect(res.statusCode).toBe(200);
  const k = res.json();
  expect(k.total_jobs).toBe(4);
  expect(k.avg_response_minutes).toBeCloseTo(20, 6);       // (10 + 20 + 30) / 3
  expect(k.onsite_resolution_rate).toBeCloseTo(2 / 3, 6);  // 2 completed / (2 + 1 towing)
  expect(k.parts_fulfillment_rate).toBeCloseTo(0.75, 6);   // 3 approved / (3 + 1 rejected)
  expect(k.notes.length).toBeGreaterThan(0);

  const all = (await app.inject({ method: 'GET', url: '/reports/kpis', headers: h })).json();
  expect(all.total_jobs).toBe(5);
});

test('không có dữ liệu thì trả null, không chia cho 0', async () => {
  const k = (await app.inject({ method: 'GET', url: '/reports/kpis', headers: bearer(app, await makeStaff('dispatcher')) })).json();
  expect(k).toMatchObject({ total_jobs: 0, avg_response_minutes: null, onsite_resolution_rate: null, parts_fulfillment_rate: null });
});

test('ngày giờ sai định dạng bị 400', async () => {
  const res = await app.inject({ method: 'GET', url: '/reports/kpis?from=hom-qua', headers: bearer(app, await makeStaff('admin')) });
  expect(res.statusCode).toBe(400);
});
