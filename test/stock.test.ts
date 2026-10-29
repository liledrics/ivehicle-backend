import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { prisma } from '../src/db.js';
import { bearer, centralLocation, makeCustomer, makeJob, makeStaff, makeVehicle, resetDb, testApp } from './helpers.js';

const app = await testApp();
afterAll(() => app.close());
beforeEach(resetDb);

const post = (url: string, headers: Record<string, string>, payload?: object) => app.inject({ method: 'POST', url, headers, payload });
const level = async (part_id: string, location_id: string) =>
  (await prisma.stock_level.findUnique({ where: { part_id_location_id: { part_id, location_id } } }))?.qty ?? 0;
const receive = (part_id: string, to_location_id: string, qty: number) =>
  prisma.stock_movement.create({ data: { type: 'receive', part_id, to_location_id, qty } });

async function setup(vehicleStock = 5, centralStock = 20) {
  const central = await centralLocation();
  const vehicle = await makeVehicle();
  const tech = await makeStaff('technician', { vehicle_id: vehicle.id });
  const wh = await makeStaff('warehouse');
  const part = await prisma.part.create({ data: { sku: 'BAT-12V', name: 'Ắc quy 12V', reorder_point: 2 } });
  if (centralStock) await receive(part.id, central.id, centralStock);
  if (vehicleStock) await receive(part.id, vehicle.location_id, vehicleStock);
  const job = await makeJob((await makeCustomer()).id, { assigned_vehicle_id: vehicle.id, vehicle_make: 'Toyota', vehicle_model: 'Vios' });
  await prisma.rescue_job.update({ where: { id: job.id }, data: { status: 'in_progress' } });
  return { central, vehicle, tech, wh, part, job, h: { t: bearer(app, tech), w: bearer(app, wh) } };
}

describe('ghi phụ tùng cho việc', () => {
  test('trừ kho xe, hiện trong chi tiết việc', async () => {
    const { vehicle, part, job, h } = await setup();
    const res = await post(`/jobs/${job.id}/parts`, h.t, { part_id: part.id, qty: 2 });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ movement: { type: 'issue_to_job', qty: 2, from_location_id: vehicle.location_id }, warnings: [] });
    expect(await level(part.id, vehicle.location_id)).toBe(3);
    const detail = (await app.inject({ method: 'GET', url: `/jobs/${job.id}`, headers: h.t })).json();
    expect(detail.parts).toHaveLength(1);
  });

  test('không đủ tồn kho trả 409 và không đổi tồn', async () => {
    const { vehicle, part, job, h } = await setup(1);
    const res = await post(`/jobs/${job.id}/parts`, h.t, { part_id: part.id, qty: 2 });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('insufficient_stock');
    expect(await level(part.id, vehicle.location_id)).toBe(1);
  });

  test('phụ tùng chưa từng có ở xe trả 409', async () => {
    const { part, job, h } = await setup(0);
    expect((await post(`/jobs/${job.id}/parts`, h.t, { part_id: part.id, qty: 1 })).json().error.code).toBe('insufficient_stock');
  });

  test('hai yêu cầu cùng lúc cho món chỉ còn 1: đúng một thành công', async () => {
    const { vehicle, part, job, h } = await setup(1);
    const results = await Promise.all([1, 2].map(() => post(`/jobs/${job.id}/parts`, h.t, { part_id: part.id, qty: 1 })));
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(await level(part.id, vehicle.location_id)).toBe(0);
    expect(await prisma.stock_movement.count({ where: { type: 'issue_to_job' } })).toBe(1);
  });

  test('không khớp dòng xe: vẫn ghi, kèm cảnh báo', async () => {
    const { part, job, h } = await setup();
    await prisma.part_compatibility.create({ data: { part_id: part.id, vehicle_make: 'Honda', vehicle_model: 'City' } });
    const res = await post(`/jobs/${job.id}/parts`, h.t, { part_id: part.id, qty: 1 });
    expect(res.statusCode).toBe(201);
    expect(res.json().warnings).toHaveLength(1);
    await prisma.part_compatibility.create({ data: { part_id: part.id, vehicle_make: 'toyota', vehicle_model: 'VIOS' } });
    expect((await post(`/jobs/${job.id}/parts`, h.t, { part_id: part.id, qty: 1 })).json().warnings).toEqual([]);
  });

  test('việc chưa tới hiện trường trả 409; việc của xe khác trả 404', async () => {
    const { part, job, h } = await setup();
    await prisma.rescue_job.update({ where: { id: job.id }, data: { status: 'accepted' } });
    expect((await post(`/jobs/${job.id}/parts`, h.t, { part_id: part.id, qty: 1 })).statusCode).toBe(409);
    const other = await makeStaff('technician', { vehicle_id: (await makeVehicle()).id });
    expect((await post(`/jobs/${job.id}/parts`, bearer(app, other), { part_id: part.id, qty: 1 })).statusCode).toBe(404);
  });
});

describe('tồn kho, điều chuyển, điều chỉnh', () => {
  test('kỹ thuật viên chỉ thấy kho xe mình', async () => {
    const { central, vehicle, h } = await setup();
    const own = (await app.inject({ method: 'GET', url: '/stock', headers: h.t })).json().items;
    expect(own.map((r: { location_id: string }) => r.location_id)).toEqual([vehicle.location_id]);
    expect((await app.inject({ method: 'GET', url: `/stock?location_id=${central.id}`, headers: h.t })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/stock', headers: h.w })).json().items).toHaveLength(2);
  });

  test('điều chuyển và điều chỉnh', async () => {
    const { central, vehicle, part, h } = await setup();
    const t = await post('/stock/transfers', h.w, { part_id: part.id, qty: 4, from_location_id: central.id, to_location_id: vehicle.location_id });
    expect(t.statusCode).toBe(201);
    expect([await level(part.id, central.id), await level(part.id, vehicle.location_id)]).toEqual([16, 9]);
    expect((await post('/stock/transfers', h.w, { part_id: part.id, qty: 99, from_location_id: central.id, to_location_id: vehicle.location_id })).statusCode).toBe(409);
    expect((await post('/stock/adjustments', h.w, { part_id: part.id, location_id: central.id, delta: -6, note: 'Kiểm kê' })).statusCode).toBe(201);
    expect((await post('/stock/adjustments', h.w, { part_id: part.id, location_id: central.id, delta: 2, note: 'Nhập thêm' })).statusCode).toBe(201);
    expect(await level(part.id, central.id)).toBe(12);
    expect((await post('/stock/adjustments', h.w, { part_id: part.id, location_id: central.id, delta: 0, note: 'x' })).statusCode).toBe(400);
    expect((await post('/stock/transfers', h.t, { part_id: part.id, qty: 1, from_location_id: central.id, to_location_id: vehicle.location_id })).statusCode).toBe(403);
  });
});

describe('đề xuất bổ sung', () => {
  test('duyệt: tạo transfer từ kho trung tâm, ghi audit; duyệt lại bị 409', async () => {
    const { central, vehicle, part, h } = await setup();
    const r = await post('/stock/replenishment-requests', h.t, { part_id: part.id, qty: 3 });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ status: 'pending', to_location_id: vehicle.location_id });
    const ok = await post(`/stock/replenishment-requests/${r.json().id}/approve`, h.w);
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ status: 'approved', movement_id: expect.any(Number) });
    expect([await level(part.id, central.id), await level(part.id, vehicle.location_id)]).toEqual([17, 8]);
    expect(await prisma.audit_log.count({ where: { action: 'replenishment.approve' } })).toBe(1);
    expect((await post(`/stock/replenishment-requests/${r.json().id}/approve`, h.w)).statusCode).toBe(409);
  });

  test('kho trung tâm không đủ: 409, đề xuất vẫn pending', async () => {
    const { central, part, h } = await setup(5, 2);
    const r = (await post('/stock/replenishment-requests', h.t, { part_id: part.id, qty: 3 })).json();
    const res = await post(`/stock/replenishment-requests/${r.id}/approve`, h.w);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('insufficient_stock');
    expect((await prisma.replenishment_request.findUniqueOrThrow({ where: { id: r.id } })).status).toBe('pending');
    expect(await level(part.id, central.id)).toBe(2);
    expect(await prisma.audit_log.count()).toBe(0);
  });

  test('từ chối, và kỹ thuật viên chỉ thấy đề xuất của xe mình', async () => {
    const { part, vehicle, h } = await setup();
    const r = (await post('/stock/replenishment-requests', h.t, { part_id: part.id, qty: 1 })).json();
    await post('/stock/replenishment-requests', h.w, { part_id: part.id, qty: 1, vehicle_id: (await makeVehicle()).id });
    expect((await post(`/stock/replenishment-requests/${r.id}/reject`, h.w, { note: 'Chưa cần' })).json().status).toBe('rejected');
    const mine = (await app.inject({ method: 'GET', url: '/stock/replenishment-requests', headers: h.t })).json().items;
    expect(mine).toHaveLength(1);
    expect(mine[0].to_location_id).toBe(vehicle.location_id);
    expect((await post(`/stock/replenishment-requests/${r.id}/approve`, h.t)).statusCode).toBe(403);
  });
});

describe('bất biến của cơ sở dữ liệu', () => {
  test('không ghi thẳng được vào stock_level', async () => {
    const { part, central } = await setup();
    await expect(prisma.$executeRaw`UPDATE stock_level SET qty = 999 WHERE part_id = ${part.id}::uuid`).rejects.toThrow(/only through stock_movement/);
    await expect(prisma.$executeRaw`INSERT INTO stock_level (part_id, location_id, qty) VALUES (${part.id}::uuid, ${central.id}::uuid, 1)`).rejects.toThrow();
    await expect(prisma.$executeRaw`DELETE FROM stock_level`).rejects.toThrow(/only through stock_movement/);
  });

  test('stock_movement chỉ thêm, không sửa, không xoá', async () => {
    await setup();
    await expect(prisma.$executeRaw`UPDATE stock_movement SET qty = 1`).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRaw`DELETE FROM stock_movement`).rejects.toThrow(/append-only/);
  });

  test('đối soát: stock_level luôn bằng tổng giao dịch', async () => {
    const { central, vehicle, part, job, h } = await setup(3, 10);
    const part2 = await prisma.part.create({ data: { sku: 'FUSE-10A', name: 'Cầu chì 10A' } });
    await receive(part2.id, central.id, 7);
    await post(`/jobs/${job.id}/parts`, h.t, { part_id: part.id, qty: 2 });
    await post(`/jobs/${job.id}/parts`, h.t, { part_id: part.id, qty: 5 }); // thiếu, bị từ chối
    await post('/stock/transfers', h.w, { part_id: part2.id, qty: 3, from_location_id: central.id, to_location_id: vehicle.location_id });
    await post('/stock/adjustments', h.w, { part_id: part2.id, location_id: vehicle.location_id, delta: -1, note: 'Hỏng' });
    const r = (await post('/stock/replenishment-requests', h.t, { part_id: part.id, qty: 4 })).json();
    await post(`/stock/replenishment-requests/${r.id}/approve`, h.w);
    await Promise.all([1, 2, 3].map(() => post(`/jobs/${job.id}/parts`, h.t, { part_id: part.id, qty: 2 })));

    const mismatches = await prisma.$queryRaw<unknown[]>`
      WITH ledger AS (
        SELECT part_id, to_location_id AS location_id, qty FROM stock_movement WHERE to_location_id IS NOT NULL
        UNION ALL
        SELECT part_id, from_location_id, -qty FROM stock_movement WHERE from_location_id IS NOT NULL
      ), totals AS (SELECT part_id, location_id, sum(qty)::int AS qty FROM ledger GROUP BY 1, 2)
      SELECT * FROM totals t FULL JOIN stock_level s USING (part_id, location_id)
      WHERE t.qty IS DISTINCT FROM s.qty`;
    expect(mismatches).toEqual([]);
    expect(await prisma.stock_level.count()).toBe(4);
  });
});
