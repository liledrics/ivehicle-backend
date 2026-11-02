import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { prisma } from '../src/db.js';
import { haversineKm } from '../src/routes/dispatch.js';
import { bearer, finishJob, makeCustomer, makeStaff, makeVehicle, resetDb, startService, testApp } from './helpers.js';

const app = await testApp();
afterAll(() => app.close());
beforeEach(resetDb);

async function setup() {
  const customer = await makeCustomer();
  const vehicle = await makeVehicle();
  const dispatcher = await makeStaff('dispatcher');
  const tech = await makeStaff('technician', { vehicle_id: vehicle.id });
  const h = { c: bearer(app, customer), d: bearer(app, dispatcher), t: bearer(app, tech) };
  const created = await app.inject({
    method: 'POST', url: '/jobs', headers: h.c,
    payload: { lat: 10.776, lng: 106.700, vehicle_kind: 'car', description: 'Thủng lốp', vehicle_make: 'Toyota', vehicle_model: 'Vios' },
  });
  expect(created.statusCode).toBe(201);
  return { customer, vehicle, dispatcher, tech, h, job: created.json() };
}

const post = (url: string, headers: Record<string, string>, payload?: object) =>
  app.inject({ method: 'POST', url, headers, payload });

describe('luồng việc cứu hộ', () => {
  test('trọn luồng new → completed, mỗi bước một job_event', async () => {
    const { vehicle, h, job, customer } = await setup();
    expect(job).toMatchObject({ status: 'new', customer_id: customer.id });

    const steps: [string, Record<string, string>, object | undefined, string][] = [
      [`/jobs/${job.id}/assign`, h.d, { vehicle_id: vehicle.id }, 'assigned'],
      [`/jobs/${job.id}/accept`, h.t, undefined, 'accepted'],
      [`/jobs/${job.id}/status`, h.t, { status: 'en_route' }, 'en_route'],
      [`/jobs/${job.id}/status`, h.t, { status: 'arrived' }, 'arrived'],
    ];
    for (const [url, headers, payload, status] of steps) {
      const res = await post(url, headers, payload);
      expect(res.statusCode, url).toBe(200);
      expect(res.json().status).toBe(status);
    }
    await startService(app, job.id, h, 'Bắt đầu kiểm tra');
    expect((await finishJob(app, job.id, h)).json().status).toBe('completed');

    const detail = (await app.inject({ method: 'GET', url: `/jobs/${job.id}`, headers: h.c })).json();
    expect(detail.events.map((e: { to_status: string }) => e.to_status))
      .toEqual(['new', 'assigned', 'accepted', 'en_route', 'arrived', 'assessing', 'awaiting_service_consent', 'in_progress', 'awaiting_acceptance', 'completed']);
    expect(detail.events[1]).toMatchObject({ from_status: 'new', vehicle_id: vehicle.id, actor_kind: 'staff' });
    expect(detail.events[5].note).toBe('Bắt đầu kiểm tra');
  });

  test('từ chối: assigned → new, bỏ gán xe, kỹ thuật viên mất quyền xem', async () => {
    const { vehicle, h, job } = await setup();
    await post(`/jobs/${job.id}/assign`, h.d, { vehicle_id: vehicle.id });
    const res = await post(`/jobs/${job.id}/reject`, h.t, { note: 'Xe đang bận' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'new', assigned_vehicle_id: null });
    const ev = await prisma.job_event.findFirst({ where: { job_id: job.id, to_status: 'new', from_status: 'assigned' } });
    expect(ev?.vehicle_id).toBe(vehicle.id);
    expect((await app.inject({ method: 'GET', url: `/jobs/${job.id}`, headers: h.t })).statusCode).toBe(404);
  });

  test('huỷ: khách huỷ được việc của mình, có audit_log; huỷ lại bị 409', async () => {
    const { h, job } = await setup();
    const res = await post(`/jobs/${job.id}/cancel`, h.c, { note: 'Tự sửa được' });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('cancelled');
    expect(await prisma.audit_log.count({ where: { action: 'job.cancel', entity_id: job.id } })).toBe(1);
    const again = await post(`/jobs/${job.id}/cancel`, h.c);
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('invalid_transition');
  });

  test('sai trạng thái trả 409 và không ghi job_event', async () => {
    const { vehicle, h, job } = await setup();
    await post(`/jobs/${job.id}/assign`, h.d, { vehicle_id: vehicle.id });
    const res = await post(`/jobs/${job.id}/result`, h.t, { outcome: 'fixed_onsite' });
    expect(res.statusCode).toBe(409);
    expect(await prisma.job_event.count({ where: { job_id: job.id } })).toBe(2);
  });

  test('không huỷ được khi đã trên đường', async () => {
    const { vehicle, h, job } = await setup();
    await post(`/jobs/${job.id}/assign`, h.d, { vehicle_id: vehicle.id });
    await post(`/jobs/${job.id}/accept`, h.t);
    await post(`/jobs/${job.id}/status`, h.t, { status: 'en_route' });
    expect((await post(`/jobs/${job.id}/cancel`, h.d)).statusCode).toBe(409);
  });

  test('hai lần gán cùng lúc: đúng một lần thành công', async () => {
    const { vehicle, h, job } = await setup();
    const v2 = await makeVehicle();
    const [a, b] = await Promise.all([
      post(`/jobs/${job.id}/assign`, h.d, { vehicle_id: vehicle.id }),
      post(`/jobs/${job.id}/assign`, h.d, { vehicle_id: v2.id }),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    expect(await prisma.job_event.count({ where: { job_id: job.id, to_status: 'assigned' } })).toBe(1);
  });

  test('danh sách: lọc theo trạng thái, khách chỉ thấy việc của mình', async () => {
    const { h, job } = await setup();
    const other = await makeCustomer();
    await post('/jobs', bearer(app, other), { lat: 10, lng: 106, vehicle_kind: 'car', description: 'x' });
    const mine = (await app.inject({ method: 'GET', url: '/jobs', headers: h.c })).json();
    expect(mine.total).toBe(1);
    expect(mine.items[0].id).toBe(job.id);
    const all = (await app.inject({ method: 'GET', url: '/jobs?status=new', headers: h.d })).json();
    expect(all.total).toBe(2);
    const none = (await app.inject({ method: 'GET', url: '/jobs?status=completed', headers: h.d })).json();
    expect(none.total).toBe(0);
  });

  test('điều phối tạo việc phải gửi customer_id', async () => {
    const { h, customer } = await setup();
    expect((await post('/jobs', h.d, { lat: 10, lng: 106, vehicle_kind: 'car', description: 'x' })).statusCode).toBe(400);
    const ok = await post('/jobs', h.d, { lat: 10, lng: 106, vehicle_kind: 'car', description: 'x', customer_id: customer.id });
    expect(ok.statusCode).toBe(201);
  });
});

describe('tiếp nhận (R1)', () => {
  const create = (headers: Record<string, string>, payload: object, extra: Record<string, string> = {}) =>
    app.inject({ method: 'POST', url: '/jobs', headers: { ...headers, ...extra }, payload });

  test('khách không GPS, không rõ lỗi, không ảnh/hồ sơ xe vẫn tạo được ca có mã RQ', async () => {
    const { h, dispatcher } = await setup();
    const res = await create(h.c, { address: 'Gần cây xăng Petrolimex, Nguyễn Văn Linh', vehicle_kind: 'motorbike' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      status: 'new', lat: null, lng: null, location_verified: false, symptom: 'unknown', urgency: 'normal',
      power_type: 'unknown', description: null, owner_dispatcher_id: dispatcher.id,
    });
    expect(res.json().code).toMatch(/^RQ-\d{4,}$/);
  });

  test('thiếu vị trí, hoặc chỉ một nửa toạ độ, bị 400', async () => {
    const { h } = await setup();
    expect((await create(h.c, { vehicle_kind: 'car' })).statusCode).toBe(400);
    expect((await create(h.c, { lat: 10, vehicle_kind: 'car' })).statusCode).toBe(400);
    expect((await create(h.c, { address: 'x' })).statusCode).toBe(400); // thiếu loại xe
  });

  test('điều phối tạo thì là người phụ trách; có GPS thì vị trí đã xác minh', async () => {
    const { h, dispatcher, customer } = await setup();
    const res = await create(h.d, { customer_id: customer.id, lat: 10, lng: 106, vehicle_kind: 'car', symptom: 'flat_tire', urgency: 'priority' });
    expect(res.json()).toMatchObject({ owner_dispatcher_id: dispatcher.id, location_verified: true, symptom: 'flat_tire', urgency: 'priority' });
  });

  test('POST /customers: tạo khách theo số điện thoại, gọi lại trả khách cũ; khách không được gọi', async () => {
    const { h } = await setup();
    const a = await app.inject({ method: 'POST', url: '/customers', headers: h.d, payload: { phone: '+84901234567', full_name: 'An' } });
    const b = await app.inject({ method: 'POST', url: '/customers', headers: h.d, payload: { phone: '+84901234567' } });
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    expect(b.json().id).toBe(a.json().id);
    expect((await app.inject({ method: 'POST', url: '/customers', headers: h.c, payload: { phone: '+84901234568' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/customers', headers: h.d, payload: { phone: 'abc' } })).statusCode).toBe(400);
  });

  test('Idempotency-Key: gửi lại (kể cả đồng thời) chỉ tạo một ca; khác nội dung bị 409', async () => {
    const { h } = await setup();
    const body = { lat: 10, lng: 106, vehicle_kind: 'car' };
    const before = await prisma.rescue_job.count();
    const [a, b] = await Promise.all([create(h.c, body, { 'idempotency-key': 'k1' }), create(h.c, body, { 'idempotency-key': 'k1' })]);
    expect([a.statusCode, b.statusCode]).toEqual([201, 201]);
    expect(b.json().id).toBe(a.json().id);
    expect(await prisma.rescue_job.count()).toBe(before + 1);
    expect(await prisma.job_event.count({ where: { job_id: a.json().id } })).toBe(1);
    const diff = await create(h.c, { ...body, vehicle_kind: 'motorbike' }, { 'idempotency-key': 'k1' });
    expect(diff.statusCode).toBe(409);
  });

  test('PATCH location: khách đổi sang điểm an toàn; chỉ địa chỉ thì xoá toạ độ cũ; việc kết thúc bị 409', async () => {
    const { h, job } = await setup();
    const moved = await app.inject({ method: 'PATCH', url: `/jobs/${job.id}/location`, headers: h.c, payload: { lat: 10.8, lng: 106.71 } });
    expect(moved.json()).toMatchObject({ lat: 10.8, lng: 106.71, location_verified: true });
    const addr = await app.inject({ method: 'PATCH', url: `/jobs/${job.id}/location`, headers: h.c, payload: { address: 'Trạm xăng gần cầu' } });
    expect(addr.json()).toMatchObject({ lat: null, lng: null, address: 'Trạm xăng gần cầu', location_verified: false });
    expect((await app.inject({ method: 'PATCH', url: `/jobs/${job.id}/location`, headers: h.c, payload: { lat: 10 } })).statusCode).toBe(400);
    const other = bearer(app, await makeCustomer());
    expect((await app.inject({ method: 'PATCH', url: `/jobs/${job.id}/location`, headers: other, payload: { address: 'x' } })).statusCode).toBe(404);
    await post(`/jobs/${job.id}/cancel`, h.c);
    expect((await app.inject({ method: 'PATCH', url: `/jobs/${job.id}/location`, headers: h.c, payload: { address: 'y' } })).statusCode).toBe(409);
  });

  test('/vehicles?near_job với ca chưa có toạ độ: không lỗi, distance_km null', async () => {
    const { h, vehicle } = await setup();
    const j = (await create(h.c, { address: 'Hẻm 12', vehicle_kind: 'car' })).json();
    const res = await app.inject({ method: 'GET', url: `/vehicles?near_job=${j.id}`, headers: h.d });
    expect(res.statusCode).toBe(200);
    expect(res.json().items.find((v: { id: string }) => v.id === vehicle.id).distance_km).toBeNull();
  });
});

describe('xe cứu hộ', () => {
  test('cập nhật vị trí chỉ cho xe của mình; near_job sắp xếp gần nhất trước', async () => {
    const { vehicle, h, job } = await setup();
    const far = await makeVehicle();
    const farTech = await makeStaff('technician', { vehicle_id: far.id });
    expect((await app.inject({ method: 'PUT', url: `/vehicles/${far.id}/location`, headers: h.t, payload: { lat: 1, lng: 1 } })).statusCode).toBe(403);
    await app.inject({ method: 'PUT', url: `/vehicles/${vehicle.id}/location`, headers: h.t, payload: { lat: 10.78, lng: 106.70 } });
    await app.inject({ method: 'PUT', url: `/vehicles/${far.id}/location`, headers: bearer(app, farTech), payload: { lat: 21.03, lng: 105.85 } });
    await makeVehicle(); // chưa có vị trí, nằm cuối

    const res = await app.inject({ method: 'GET', url: `/vehicles?near_job=${job.id}`, headers: h.d });
    const items = res.json().items;
    expect(items.map((v: { id: string }) => v.id).slice(0, 2)).toEqual([vehicle.id, far.id]);
    expect(items[0].distance_km).toBeLessThan(1);
    expect(items[1].distance_km).toBeGreaterThan(1000);
    expect(items[2].distance_km).toBeNull();
  });

  test('haversine: TP.HCM – Hà Nội khoảng 1140 km', () => {
    expect(haversineKm(10.7769, 106.7009, 21.0285, 105.8542)).toBeCloseTo(1140, -1);
  });
});

test('ảnh: trả URL tải lên, chi tiết việc có URL tải về', async () => {
  const { h, job } = await setup();
  const res = await post(`/jobs/${job.id}/photos`, h.c, { content_type: 'image/jpeg' });
  expect(res.statusCode).toBe(201);
  expect(res.json().upload_url).toMatch(/^https:\/\/storage\.invalid\/put\/jobs\//);
  const detail = (await app.inject({ method: 'GET', url: `/jobs/${job.id}`, headers: h.c })).json();
  expect(detail.photos).toHaveLength(1);
});
