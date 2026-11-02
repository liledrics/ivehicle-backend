import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { prisma } from '../src/db.js';
import { bearer, makeCustomer, makeJob, makeStaff, makeVehicle, resetDb, testApp } from './helpers.js';

const app = await testApp();
afterAll(() => app.close());
beforeEach(resetDb);

const call = (method: 'GET' | 'POST', url: string, headers: Record<string, string>, payload?: object) =>
  app.inject({ method, url, headers, payload });

// Việc đã tới hiện trường, sẵn sàng kiểm tra.
async function setup() {
  const customer = await makeCustomer();
  const vehicle = await makeVehicle();
  const tech = await makeStaff('technician', { vehicle_id: vehicle.id });
  const dispatcher = await makeStaff('dispatcher');
  const h = { c: bearer(app, customer), t: bearer(app, tech), d: bearer(app, dispatcher) };
  const job = await makeJob(customer.id, { assigned_vehicle_id: vehicle.id, vehicle_kind: 'car' });
  await prisma.rescue_job.update({ where: { id: job.id }, data: { status: 'arrived', owner_dispatcher_id: dispatcher.id } });
  return { customer, vehicle, tech, dispatcher, h, job };
}

const status = async (id: string) => (await prisma.rescue_job.findUniqueOrThrow({ where: { id } })).status;
const service = (extra: object[] = []) => ({
  kind: 'service', lines: [{ label: 'Công vá lốp', kind: 'labor', amount: 80000 }, { label: 'Vá', kind: 'part', amount: 20000 }, ...extra],
});
async function assess(h: Record<string, Record<string, string>>, id: string) {
  expect((await call('POST', `/jobs/${id}/status`, h.t!, { status: 'assessing' })).statusCode).toBe(200);
}

describe('báo giá và chấp thuận', () => {
  test('không làm việc có phí trước khi khách duyệt: arrived không nhảy thẳng sang in_progress', async () => {
    const { h, job } = await setup();
    expect((await call('POST', `/jobs/${job.id}/status`, h.t, { status: 'in_progress' })).statusCode).toBe(400);
    expect((await call('POST', `/jobs/${job.id}/quotes`, h.t, service())).statusCode).toBe(409); // chưa assessing
    await assess(h, job.id);
    const q = await call('POST', `/jobs/${job.id}/quotes`, h.t, service());
    expect(q.statusCode).toBe(201);
    expect(q.json()).toMatchObject({ version: 1, status: 'proposed', total_amount: 100000 });
    expect(await status(job.id)).toBe('awaiting_service_consent');
    expect((await call('POST', `/jobs/${job.id}/result`, h.t, { outcome: 'fixed_onsite' })).statusCode).toBe(409);
    expect((await call('POST', `/jobs/${job.id}/parts`, h.t, { part_id: crypto.randomUUID(), qty: 1 })).statusCode).toBe(409);
  });

  test('khách duyệt đúng phiên bản: sang in_progress, lưu người duyệt và kênh; duyệt lại bị 409', async () => {
    const { h, job, customer } = await setup();
    await assess(h, job.id);
    const q = (await call('POST', `/jobs/${job.id}/quotes`, h.t, service())).json();
    const res = await call('POST', `/quotes/${q.id}/approve`, h.c);
    expect(res.json().status).toBe('in_progress');
    expect(await prisma.quote.findUnique({ where: { id: q.id } })).toMatchObject({ status: 'approved', decided_by_id: customer.id, decision_channel: 'app' });
    expect((await call('POST', `/quotes/${q.id}/approve`, h.c)).statusCode).toBe(409);
    const list = (await call('GET', `/jobs/${job.id}/quotes`, h.c)).json().items;
    expect(list).toHaveLength(1);
    expect(list[0].lines).toHaveLength(2);
  });

  test('phát sinh: bản mới thay bản chờ duyệt; bản cũ không duyệt được; duyệt bản mới thay bản đã duyệt', async () => {
    const { h, job } = await setup();
    await assess(h, job.id);
    const v1 = (await call('POST', `/jobs/${job.id}/quotes`, h.t, service())).json();
    await call('POST', `/quotes/${v1.id}/approve`, h.c);
    // Phát sinh khi đang làm: việc tạm dừng chờ duyệt.
    const v2 = (await call('POST', `/jobs/${job.id}/quotes`, h.t, service([{ label: 'Thay săm', kind: 'part', amount: 150000 }]))).json();
    expect(v2).toMatchObject({ version: 2, total_amount: 250000 });
    expect(await status(job.id)).toBe('awaiting_service_consent');
    const v3 = (await call('POST', `/jobs/${job.id}/quotes`, h.t, service([{ label: 'Thay săm', kind: 'part', amount: 120000 }]))).json();
    expect((await prisma.quote.findUnique({ where: { id: v2.id } }))?.status).toBe('superseded');
    expect((await call('POST', `/quotes/${v2.id}/approve`, h.c)).statusCode).toBe(409);
    expect((await call('POST', `/quotes/${v3.id}/approve`, h.c)).json().status).toBe('in_progress');
    expect((await prisma.quote.findUnique({ where: { id: v1.id } }))?.status).toBe('superseded');
    expect(await prisma.quote.count({ where: { job_id: job.id, status: 'approved' } })).toBe(1);
  });

  test('khách từ chối phát sinh: không tiếp tục, điều phối nhận cờ dispute, bản đã từ chối không duyệt được', async () => {
    const { h, job, dispatcher } = await setup();
    await assess(h, job.id);
    const v1 = (await call('POST', `/jobs/${job.id}/quotes`, h.t, service())).json();
    await call('POST', `/quotes/${v1.id}/approve`, h.c);
    const v2 = (await call('POST', `/jobs/${job.id}/quotes`, h.t, service([{ label: 'Thay vành', kind: 'part', amount: 900000 }]))).json();

    const rej = await call('POST', `/quotes/${v2.id}/reject`, h.c, { note: 'Đắt quá' });
    expect(rej.json()).toMatchObject({ status: 'rejected' });
    expect(await status(job.id)).toBe('awaiting_service_consent');
    expect((await call('POST', `/quotes/${v2.id}/approve`, h.c)).statusCode).toBe(409);
    expect((await call('POST', `/jobs/${job.id}/result`, h.t, { outcome: 'fixed_onsite' })).statusCode).toBe(409);
    const flags = (await call('GET', '/flags', h.d)).json().items;
    expect(flags).toMatchObject([{ job_id: job.id, kind: 'dispute', owner_staff_id: dispatcher.id }]);
    // Điều phối xử lý tiếp: kỹ thuật viên gửi lại phạm vi đã duyệt thì làm tiếp được.
    const v3 = (await call('POST', `/jobs/${job.id}/quotes`, h.t, service())).json();
    expect((await call('POST', `/quotes/${v3.id}/approve`, h.d)).json().status).toBe('in_progress');
    expect(await prisma.audit_log.count({ where: { action: 'quote.approve_on_behalf', entity_id: v3.id } })).toBe(1);
  });

  test('sửa thất bại rồi vận chuyển: giữ mã ca, báo giá mới có điểm đến, tổng không cộng trùng khoản đã tính', async () => {
    const { h, job } = await setup();
    await assess(h, job.id);
    const v1 = (await call('POST', `/jobs/${job.id}/quotes`, h.t, service())).json();
    await call('POST', `/quotes/${v1.id}/approve`, h.c);

    expect((await call('POST', `/jobs/${job.id}/quotes`, h.t, { kind: 'transport', lines: [{ label: 'Kéo xe', kind: 'transport', amount: 300000 }] })).statusCode).toBe(400);
    const v2 = await call('POST', `/jobs/${job.id}/quotes`, h.t, {
      kind: 'transport', destination: 'Garage Minh Phát, 12 Lê Văn Việt',
      lines: [
        { label: 'Công kiểm tra đã làm', kind: 'prior', amount: 100000 },
        { label: 'Miễn công kiểm tra khi kéo xe', kind: 'waived', amount: -100000 },
        { label: 'Kéo xe 8 km', kind: 'transport', amount: 300000 },
      ],
    });
    expect(v2.statusCode).toBe(201);
    expect(v2.json()).toMatchObject({ version: 2, kind: 'transport', total_amount: 300000 });
    // Chưa duyệt thì chưa vận chuyển.
    expect(await status(job.id)).toBe('awaiting_service_consent');
    expect((await call('POST', `/quotes/${v2.json().id}/approve`, h.c)).json().status).toBe('transporting');
    const detail = (await call('GET', `/jobs/${job.id}`, h.c)).json();
    expect(detail.code).toMatch(/^RQ-/);
    expect(detail.events.map((e: { to_status: string }) => e.to_status).slice(-2)).toEqual(['awaiting_service_consent', 'transporting']);
    // Đang vận chuyển không huỷ tức thì.
    expect((await call('POST', `/jobs/${job.id}/cancel`, h.c)).statusCode).toBe(409);
    expect((await call('POST', `/jobs/${job.id}/result`, h.t, { outcome: 'fixed_onsite' })).statusCode).toBe(400); // đã duyệt vận chuyển
    expect((await call('POST', `/jobs/${job.id}/result`, h.t, { outcome: 'towed', note: 'Giao cho anh Minh tại garage' })).json().status).toBe('awaiting_acceptance');
  });

  test('kiểm tra tổng và dấu của dòng; tổng do server tính', async () => {
    const { h, job } = await setup();
    await assess(h, job.id);
    const bad = (lines: object[]) => call('POST', `/jobs/${job.id}/quotes`, h.t, { kind: 'service', lines });
    expect((await bad([{ label: 'x', kind: 'labor', amount: -1 }])).statusCode).toBe(400);
    expect((await bad([{ label: 'x', kind: 'waived', amount: 5 }])).statusCode).toBe(400);
    expect((await bad([{ label: 'x', kind: 'labor', amount: 10 }, { label: 'y', kind: 'waived', amount: -20 }])).statusCode).toBe(400);
    expect((await bad([])).statusCode).toBe(400);
    const ok = await call('POST', `/jobs/${job.id}/quotes`, h.t, { ...service(), total_amount: 1 });
    expect(ok.json().total_amount).toBe(100000);
  });

  test('báo giá hết hạn không duyệt được', async () => {
    const { h, job } = await setup();
    await assess(h, job.id);
    const q = (await call('POST', `/jobs/${job.id}/quotes`, h.t, service())).json();
    await prisma.quote.update({ where: { id: q.id }, data: { valid_until: new Date(Date.now() - 1000) } });
    expect((await call('POST', `/quotes/${q.id}/approve`, h.c)).statusCode).toBe(409);
    expect(await status(job.id)).toBe('awaiting_service_consent');
  });

  test('hai lần duyệt cùng lúc: chỉ một lần thành công; phân quyền', async () => {
    const { h, job } = await setup();
    await assess(h, job.id);
    const q = (await call('POST', `/jobs/${job.id}/quotes`, h.t, service())).json();
    const stranger = bearer(app, await makeCustomer());
    expect((await call('POST', `/quotes/${q.id}/approve`, stranger)).statusCode).toBe(404);
    expect((await call('POST', `/quotes/${q.id}/approve`, h.t)).statusCode).toBe(403);
    expect((await call('GET', `/jobs/${job.id}/quotes`, stranger)).statusCode).toBe(404);
    expect((await call('POST', `/jobs/${job.id}/quotes`, h.c, service())).statusCode).toBe(403);
    const [a, b] = await Promise.all([call('POST', `/quotes/${q.id}/approve`, h.c), call('POST', `/quotes/${q.id}/approve`, h.c)]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    expect(await prisma.job_event.count({ where: { job_id: job.id, to_status: 'in_progress' } })).toBe(1);
  });

  test('khách huỷ khi đang chờ duyệt: báo giá không còn duyệt được', async () => {
    const { h, job } = await setup();
    await assess(h, job.id);
    const q = (await call('POST', `/jobs/${job.id}/quotes`, h.t, service())).json();
    expect((await call('POST', `/jobs/${job.id}/cancel`, h.c)).json().status).toBe('cancelled');
    expect((await call('POST', `/quotes/${q.id}/approve`, h.c)).statusCode).toBe(409);
  });
});
