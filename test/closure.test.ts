import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { prisma } from '../src/db.js';
import { bearer, finishJob, makeCapability, makeCustomer, makeJob, makeStaff, makeVehicle, resetDb, startService, testApp } from './helpers.js';

const app = await testApp();
afterAll(() => app.close());
beforeEach(resetDb);

const call = (method: 'GET' | 'POST', url: string, headers: Record<string, string>, payload?: object) =>
  app.inject({ method, url, headers, payload });

async function setup() {
  const customer = await makeCustomer();
  const vehicle = await makeVehicle();
  await makeCapability(vehicle.id, 'car');
  const tech = await makeStaff('technician', { vehicle_id: vehicle.id });
  const dispatcher = await makeStaff('dispatcher');
  const h = { c: bearer(app, customer), t: bearer(app, tech), d: bearer(app, dispatcher) };
  const job = await makeJob(customer.id, { assigned_vehicle_id: vehicle.id, vehicle_kind: 'car' });
  await prisma.rescue_job.update({ where: { id: job.id }, data: { status: 'arrived', owner_dispatcher_id: dispatcher.id } });
  return { customer, vehicle, tech, dispatcher, h, job };
}
const get = (id: string) => prisma.rescue_job.findUniqueOrThrow({ where: { id } });

describe('nghiệm thu', () => {
  test('kỹ thuật viên báo kết quả chưa phải hoàn tất: chỉ completed sau khi khách đồng ý', async () => {
    const { h, job, customer } = await setup();
    await startService(app, job.id, h);
    const res = await call('POST', `/jobs/${job.id}/result`, h.t, { outcome: 'fixed_onsite' });
    expect(res.json()).toMatchObject({ status: 'awaiting_acceptance', outcome: 'fixed_onsite', amount_due: 100000, payment_status: 'pending' });
    expect((await call('POST', `/jobs/${job.id}/acceptance`, bearer(app, await makeCustomer()), { decision: 'accept' })).statusCode).toBe(404);
    expect((await call('POST', `/jobs/${job.id}/acceptance`, h.t, { decision: 'accept' })).statusCode).toBe(403);

    const done = await call('POST', `/jobs/${job.id}/acceptance`, h.c, { decision: 'accept' });
    expect(done.json()).toMatchObject({ status: 'completed', accepted_by_kind: undefined });
    expect(await get(job.id)).toMatchObject({ status: 'completed', accepted_by_id: customer.id, accepted_by_kind: 'customer' });
    expect((await call('POST', `/jobs/${job.id}/acceptance`, h.c, { decision: 'accept' })).statusCode).toBe(409); // một nghiệm thu
    expect(await prisma.job_event.count({ where: { job_id: job.id, to_status: 'completed' } })).toBe(1);
  });

  test('khách chưa đồng ý kết quả: chưa hoàn tất, điều phối nhận cờ, xử lý lại bằng báo giá mới', async () => {
    const { h, job, dispatcher } = await setup();
    await startService(app, job.id, h);
    await call('POST', `/jobs/${job.id}/result`, h.t, { outcome: 'fixed_onsite' });
    const res = await call('POST', `/jobs/${job.id}/acceptance`, h.c, { decision: 'need_help', note: 'Lốp vẫn xẹp' });
    expect(res.json().status).toBe('awaiting_acceptance');
    expect((await call('GET', '/flags', h.d)).json().items).toMatchObject([{ job_id: job.id, kind: 'dispute', owner_staff_id: dispatcher.id }]);
    expect(await prisma.audit_log.count({ where: { action: 'acceptance.need_help', entity_id: job.id } })).toBe(1);

    // Xử lý lại: báo giá mới (miễn phí) → khách duyệt → làm → nghiệm thu.
    const q = await call('POST', `/jobs/${job.id}/quotes`, h.t, { kind: 'service', lines: [{ label: 'Xử lý lại', kind: 'labor', amount: 0 }] });
    expect(q.statusCode).toBe(201);
    expect(await get(job.id)).toMatchObject({ status: 'awaiting_service_consent' });
    await call('POST', `/quotes/${q.json().id}/approve`, h.c);
    expect((await finishJob(app, job.id, h)).json().status).toBe('completed');
  });

  test('vận chuyển: kết quả phải là towed và có ghi chú bàn giao; sửa tại chỗ không được báo towed', async () => {
    const { h, job } = await setup();
    await call('POST', `/jobs/${job.id}/status`, h.t, { status: 'assessing' });
    const q = await call('POST', `/jobs/${job.id}/quotes`, h.t, { kind: 'transport', destination: 'Garage A', lines: [{ label: 'Kéo xe', kind: 'transport', amount: 250000 }] });
    await call('POST', `/quotes/${q.json().id}/approve`, h.c);
    expect((await call('POST', `/jobs/${job.id}/result`, h.t, { outcome: 'towed' })).statusCode).toBe(400); // thiếu note
    const res = await call('POST', `/jobs/${job.id}/result`, h.t, { outcome: 'towed', note: 'Giao anh Minh lúc 15:10' });
    expect(res.json()).toMatchObject({ status: 'awaiting_acceptance', outcome: 'towed', amount_due: 250000 });
    expect((await call('POST', `/jobs/${job.id}/acceptance`, h.c, { decision: 'accept' })).json().status).toBe('completed');

    const s2 = await setup();
    await startService(app, s2.job.id, s2.h);
    expect((await call('POST', `/jobs/${s2.job.id}/result`, s2.h.t, { outcome: 'towed', note: 'x' })).statusCode).toBe(400);
    expect((await call('POST', `/jobs/${s2.job.id}/result`, s2.h.t, { outcome: 'temp_support' })).statusCode).toBe(400);
    expect((await call('POST', `/jobs/${s2.job.id}/result`, s2.h.t, { outcome: 'temp_support', note: 'Chỉ bơm tạm, cần thay lốp' })).statusCode).toBe(200);
  });

  test('điều phối nghiệm thu thay khách phải có căn cứ và có audit_log', async () => {
    const { h, job, dispatcher } = await setup();
    await startService(app, job.id, h);
    await call('POST', `/jobs/${job.id}/result`, h.t, { outcome: 'fixed_onsite' });
    expect((await call('POST', `/jobs/${job.id}/acceptance`, h.d, { decision: 'accept' })).statusCode).toBe(400);
    expect((await call('POST', `/jobs/${job.id}/acceptance`, h.d, { decision: 'accept', note: 'Khách xác nhận qua điện thoại 15:20' })).json().status).toBe('completed');
    expect(await get(job.id)).toMatchObject({ accepted_by_kind: 'staff', accepted_by_id: dispatcher.id });
    expect(await prisma.audit_log.count({ where: { action: 'acceptance.accept_on_behalf', entity_id: job.id } })).toBe(1);
  });
});

describe('ghi nhận tiền', () => {
  async function awaitingAcceptance() {
    const s = await setup();
    await startService(app, s.job.id, s.h);
    await call('POST', `/jobs/${s.job.id}/result`, s.h.t, { outcome: 'fixed_onsite' });
    return s;
  }
  const pay = (headers: Record<string, string>, id: string, payload: object) => call('POST', `/jobs/${id}/payments`, headers, payload);

  test('chưa có kết quả thì chưa ghi nhận tiền', async () => {
    const { h, job } = await setup();
    expect((await pay(h.t, job.id, { amount: 1, method: 'cash', external_ref: 'a' })).statusCode).toBe(409);
  });

  test('thu đủ → paid; gửi lại cùng external_ref (kể cả đồng thời) chỉ một dòng; khác số tiền bị 409', async () => {
    const { h, job } = await awaitingAcceptance();
    const body = { amount: 100000, method: 'cash', external_ref: 'RC-1' };
    const [a, b] = await Promise.all([pay(h.t, job.id, body), pay(h.t, job.id, body)]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 201]);
    expect(b.json().id).toBe(a.json().id);
    expect(await prisma.payment_record.count({ where: { job_id: job.id } })).toBe(1);
    expect(await get(job.id)).toMatchObject({ payment_status: 'paid', amount_paid: 100000 });
    expect((await pay(h.t, job.id, { ...body, amount: 90000 })).statusCode).toBe(409);
    expect((await call('GET', `/jobs/${job.id}`, h.c)).json().payments).toHaveLength(1);
  });

  test('thu thiếu vẫn pending, thu thừa sang đối soát; khách không ghi được', async () => {
    const { h, job } = await awaitingAcceptance();
    await pay(h.t, job.id, { amount: 40000, method: 'cash', external_ref: 'p1' });
    expect(await get(job.id)).toMatchObject({ payment_status: 'pending', amount_paid: 40000 });
    await pay(h.d, job.id, { amount: 70000, method: 'transfer', external_ref: 'p2' });
    expect(await get(job.id)).toMatchObject({ payment_status: 'reconciling', amount_paid: 110000 });
    expect((await pay(h.c, job.id, { amount: 1, method: 'cash', external_ref: 'p3' })).statusCode).toBe(403);
  });

  test('thanh toán lỗi: chuyển đối soát nhưng kết quả cứu hộ vẫn hoàn tất', async () => {
    const { h, job } = await awaitingAcceptance();
    await call('POST', `/jobs/${job.id}/acceptance`, h.c, { decision: 'accept' });
    const res = await call('POST', `/jobs/${job.id}/payment-issue`, h.d, { note: 'Chuyển khoản không khớp' });
    expect(res.json()).toMatchObject({ status: 'completed', payment_status: 'reconciling', outcome: 'fixed_onsite' });
    expect((await call('POST', `/jobs/${job.id}/payment-issue`, h.t, { note: 'x' })).statusCode).toBe(403);
    expect(await prisma.audit_log.count({ where: { action: 'payment.reconcile', entity_id: job.id } })).toBe(1);
  });
});

describe('kết thúc không hoàn tất', () => {
  test('không thể phục vụ: điều phối ghi lý do, outcome unfulfilled, thu hồi đề xuất, việc kết thúc', async () => {
    const { h, customer } = await setup();
    const job = await makeJob(customer.id, { vehicle_kind: 'car' });
    expect((await call('POST', `/jobs/${job.id}/unfulfilled`, h.d, {})).statusCode).toBe(400);
    expect((await call('POST', `/jobs/${job.id}/unfulfilled`, h.c, { note: 'x' })).statusCode).toBe(403);
    const res = await call('POST', `/jobs/${job.id}/unfulfilled`, h.d, { note: 'Ngoài vùng phục vụ' });
    expect(res.json()).toMatchObject({ status: 'unfulfilled', outcome: 'unfulfilled' });
    expect(await prisma.audit_log.count({ where: { action: 'job.unfulfilled', entity_id: job.id } })).toBe(1);
    expect((await call('POST', `/jobs/${job.id}/cancel`, h.c)).statusCode).toBe(409);
    expect((await call('POST', `/jobs/${job.id}/unfulfilled`, h.d, { note: 'x' })).statusCode).toBe(409);
  });

  test('huỷ ghi outcome cancelled', async () => {
    const { h, customer } = await setup();
    const job = await makeJob(customer.id, { vehicle_kind: 'car' });
    expect((await call('POST', `/jobs/${job.id}/cancel`, h.c)).json()).toMatchObject({ status: 'cancelled', outcome: 'cancelled' });
  });

  test('xe còn bận khi đang kiểm tra / chờ duyệt / vận chuyển: không gợi ý, không gán thêm ca', async () => {
    const { h, job, vehicle, customer } = await setup();
    await call('POST', `/jobs/${job.id}/status`, h.t, { status: 'assessing' });
    const other = await makeJob(customer.id, { vehicle_kind: 'car' });
    expect((await call('GET', `/jobs/${other.id}/suggestions`, h.d)).json().items).toEqual([]);
    expect((await call('POST', `/jobs/${other.id}/assign`, h.d, { vehicle_id: vehicle.id })).statusCode).toBe(409);
    await finishAfterAssessing(h, job.id);
    expect((await call('GET', `/jobs/${other.id}/suggestions`, h.d)).json().items).toHaveLength(1);
  });

  async function finishAfterAssessing(h: Record<string, Record<string, string>>, id: string) {
    const q = await call('POST', `/jobs/${id}/quotes`, h.t!, { kind: 'service', lines: [{ label: 'x', kind: 'labor', amount: 0 }] });
    await call('POST', `/quotes/${q.json().id}/approve`, h.c!);
    await finishJob(app, id, { t: h.t!, c: h.c! });
  }
});

test('KPI: ca vận chuyển hoàn tất không tính là xử lý tại chỗ', async () => {
  const { h, job } = await setup();
  await startService(app, job.id, h);
  await finishJob(app, job.id, h);
  const j2 = await makeJob((await prisma.rescue_job.findUniqueOrThrow({ where: { id: job.id } })).customer_id, { assigned_vehicle_id: job.assigned_vehicle_id!, vehicle_kind: 'car' });
  await prisma.rescue_job.update({ where: { id: j2.id }, data: { status: 'arrived' } });
  await call('POST', `/jobs/${j2.id}/status`, h.t, { status: 'assessing' });
  const q = await call('POST', `/jobs/${j2.id}/quotes`, h.t, { kind: 'transport', destination: 'Garage', lines: [{ label: 'Kéo', kind: 'transport', amount: 1 }] });
  await call('POST', `/quotes/${q.json().id}/approve`, h.c);
  await call('POST', `/jobs/${j2.id}/result`, h.t, { outcome: 'towed', note: 'Đã giao' });
  await call('POST', `/jobs/${j2.id}/acceptance`, h.c, { decision: 'accept' });
  expect((await call('GET', '/reports/kpis', h.d)).json().onsite_resolution_rate).toBe(0.5);
});
