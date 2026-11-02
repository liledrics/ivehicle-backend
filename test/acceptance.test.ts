// Kịch bản chấp nhận nghiệp vụ (docs/rescue-acceptance.md): mỗi kịch bản đi từ đầu tới cuối qua HTTP,
// đăng nhập bằng OTP/mật khẩu thật thay vì ký token tắt.
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { prisma } from '../src/db.js';
import { DEV_OTP } from '../src/routes/auth.js';
import { sweep } from '../src/sweeper.js';
import { PASSWORD, makeCapability, makeStaff, makeVehicle, resetDb, testApp } from './helpers.js';

const app = await testApp();
afterAll(() => app.close());
beforeEach(resetDb);

type Who = { authorization: string };
const api = (method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, who: Who, payload?: object, extra: Record<string, string> = {}) =>
  app.inject({ method, url, headers: { ...who, ...extra }, payload });
const ok = async (res: ReturnType<typeof api>, code = 200) => {
  const r = await res;
  expect(r.statusCode, `${r.statusCode} ${r.body}`).toBe(code);
  return r.json();
};
const later = (s: number) => new Date(Date.now() + s * 1000);

async function customerLogin(phone = '+84901112223') {
  const r = await app.inject({ method: 'POST', url: '/auth/customer/verify', payload: { phone, code: DEV_OTP } });
  return { authorization: `Bearer ${r.json().token}` } as Who;
}
async function staffLogin(email: string) {
  const r = await app.inject({ method: 'POST', url: '/auth/staff/login', payload: { email, password: PASSWORD } });
  return { authorization: `Bearer ${r.json().token}` } as Who;
}

// Một điều phối, một đội cứu hộ có vị trí và năng lực; khách đăng nhập bằng OTP.
async function world(kind: 'motorbike' | 'car') {
  const dispatcher = await makeStaff('dispatcher');
  const vehicle = await makeVehicle();
  await makeCapability(vehicle.id, kind);
  await prisma.rescue_vehicle.update({ where: { id: vehicle.id }, data: { last_lat: 10.78, last_lng: 106.7 } });
  const tech = await makeStaff('technician', { vehicle_id: vehicle.id });
  return {
    dispatcher, vehicle, tech,
    c: await customerLogin(), d: await staffLogin(dispatcher.email), t: await staffLogin(tech.email),
  };
}
const statuses = async (jobId: string) => (await prisma.job_event.findMany({ where: { job_id: jobId }, orderBy: { id: 'asc' } })).map((e) => e.to_status);

describe('kịch bản chấp nhận', () => {
  test('1. xe máy thủng lốp: gọi cứu hộ → đội nhận → báo giá → sửa tại chỗ → nghiệm thu → thu tiền', async () => {
    const w = await world('motorbike');
    const part = await prisma.part.create({ data: { sku: 'TIRE-PATCH', name: 'Miếng vá' } });
    await prisma.stock_movement.create({ data: { type: 'receive', part_id: part.id, to_location_id: w.vehicle.location_id, qty: 5 } });

    const job = await ok(api('POST', '/jobs', w.c, { lat: 10.776, lng: 106.7, vehicle_kind: 'motorbike', symptom: 'flat_tire' }, { 'idempotency-key': 'req-1' }), 201);
    expect(job).toMatchObject({ status: 'new', owner_dispatcher_id: w.dispatcher.id, location_verified: true });
    expect(job.code).toMatch(/^RQ-\d{4,}$/);

    const [best] = (await ok(api('GET', `/jobs/${job.id}/suggestions`, w.d))).items;
    expect(best.vehicle.id).toBe(w.vehicle.id);
    const offer = await ok(api('POST', `/jobs/${job.id}/offers`, w.d, { inspection_fee: 100000 }), 201);
    // Khách thấy đề xuất thật: đội, ETA, phí, hạn xác nhận; chưa thấy "đã có đội".
    expect(await ok(api('GET', `/jobs/${job.id}/offer`, w.c))).toMatchObject({ eta_minutes: best.eta_minutes, inspection_fee: 100000, vehicle: { id: w.vehicle.id } });
    expect((await ok(api('GET', `/jobs/${job.id}`, w.c))).status).toBe('awaiting_dispatch_consent');

    expect((await ok(api('POST', `/offers/${offer.id}/consent`, w.c))).status).toBe('confirming_team');
    expect((await ok(api('GET', `/jobs/${job.id}`, w.c))).status).toBe('confirming_team'); // chưa nhân viên nhận
    expect((await ok(api('POST', `/offers/${offer.id}/confirm`, w.t))).status).toBe('accepted');
    await ok(api('PUT', `/vehicles/${w.vehicle.id}/location`, w.t, { lat: 10.777, lng: 106.7 }));
    for (const s of ['en_route', 'arrived', 'assessing']) await ok(api('POST', `/jobs/${job.id}/status`, w.t, { status: s }));

    const quote = await ok(api('POST', `/jobs/${job.id}/quotes`, w.t, {
      kind: 'service', lines: [{ label: 'Công vá', kind: 'labor', amount: 60000 }, { label: 'Miếng vá', kind: 'part', amount: 20000, part_id: part.id }],
    }), 201);
    expect((await ok(api('GET', `/jobs/${job.id}/quotes`, w.c))).items[0]).toMatchObject({ status: 'proposed', total_amount: 80000 });
    expect((await ok(api('POST', `/quotes/${quote.id}/approve`, w.c))).status).toBe('in_progress');
    await ok(api('POST', `/jobs/${job.id}/parts`, w.t, { part_id: part.id, qty: 1 }), 201);

    expect((await ok(api('POST', `/jobs/${job.id}/result`, w.t, { outcome: 'fixed_onsite' }))).status).toBe('awaiting_acceptance');
    expect((await ok(api('POST', `/jobs/${job.id}/acceptance`, w.c, { decision: 'accept' }))).status).toBe('completed');
    await ok(api('POST', `/jobs/${job.id}/payments`, w.t, { amount: 80000, method: 'cash', external_ref: 'RC-0001' }), 201);

    const detail = await ok(api('GET', `/jobs/${job.id}`, w.c));
    expect(detail).toMatchObject({ status: 'completed', outcome: 'fixed_onsite', payment_status: 'paid', amount_due: 80000, amount_paid: 80000 });
    expect(detail.parts).toHaveLength(1);
    expect(await statuses(job.id)).toEqual([
      'new', 'awaiting_dispatch_consent', 'confirming_team', 'accepted', 'en_route', 'arrived', 'assessing',
      'awaiting_service_consent', 'in_progress', 'awaiting_acceptance', 'completed',
    ]);
    expect((await ok(api('GET', '/reports/kpis', w.d))).avg_response_minutes).not.toBeNull();
  });

  test('2. ô tô chết máy: sửa tại chỗ không được → khách duyệt vận chuyển → bàn giao → tiền không cộng trùng', async () => {
    const w = await world('car');
    const job = await ok(api('POST', '/jobs', w.c, { lat: 10.776, lng: 106.7, vehicle_kind: 'car', symptom: 'stalled', vehicle_make: 'Toyota', vehicle_model: 'Vios' }), 201);
    const offer = await ok(api('POST', `/jobs/${job.id}/offers`, w.d, {}), 201);
    await ok(api('POST', `/offers/${offer.id}/consent`, w.c));
    await ok(api('POST', `/offers/${offer.id}/confirm`, w.t));
    for (const s of ['en_route', 'arrived', 'assessing']) await ok(api('POST', `/jobs/${job.id}/status`, w.t, { status: s }));

    const try1 = await ok(api('POST', `/jobs/${job.id}/quotes`, w.t, { kind: 'service', lines: [{ label: 'Kích bình, kiểm tra', kind: 'labor', amount: 100000 }] }), 201);
    await ok(api('POST', `/quotes/${try1.id}/approve`, w.c));
    // Kích bình không nổ: dừng, báo giá vận chuyển có khoản đã tính và khoản miễn.
    const tow = await ok(api('POST', `/jobs/${job.id}/quotes`, w.t, {
      kind: 'transport', destination: 'Garage Minh Phát, 12 Lê Văn Việt, Thủ Đức',
      lines: [
        { label: 'Công kiểm tra đã làm', kind: 'prior', amount: 100000 },
        { label: 'Miễn công kiểm tra khi kéo xe', kind: 'waived', amount: -100000 },
        { label: 'Kéo xe 8 km', kind: 'transport', amount: 320000 },
      ],
    }), 201);
    expect(tow.total_amount).toBe(320000);
    expect((await ok(api('GET', `/jobs/${job.id}`, w.c))).status).toBe('awaiting_service_consent'); // chưa kéo khi chưa duyệt
    expect((await ok(api('POST', `/quotes/${tow.id}/approve`, w.c))).status).toBe('transporting');
    expect((await api('POST', `/jobs/${job.id}/cancel`, w.c)).statusCode).toBe(409); // không huỷ tức thì khi đang kéo

    const res = await ok(api('POST', `/jobs/${job.id}/result`, w.t, { outcome: 'towed', note: 'Bàn giao anh Minh lúc 15:10, xe chưa sửa' }));
    expect(res).toMatchObject({ status: 'awaiting_acceptance', outcome: 'towed', amount_due: 320000 });
    await ok(api('POST', `/jobs/${job.id}/acceptance`, w.c, { decision: 'accept' }));
    await ok(api('POST', `/jobs/${job.id}/payments`, w.d, { amount: 320000, method: 'transfer', external_ref: 'BANK-77' }), 201);
    expect(await ok(api('GET', `/jobs/${job.id}`, w.c))).toMatchObject({ status: 'completed', outcome: 'towed', payment_status: 'paid', amount_paid: 320000, code: job.code });
    expect((await ok(api('GET', '/reports/kpis', w.d))).onsite_resolution_rate).toBe(0); // vận chuyển không tính là sửa tại chỗ
  });

  test('3. nguy cơ tức thời, không GPS: điều phối thấy cờ ngay và tiếp quản, hệ thống không tự điều đội', async () => {
    const w = await world('car');
    const job = await ok(api('POST', '/jobs', w.c, { address: 'Cầu Sài Gòn, làn trong, hướng vào trung tâm', vehicle_kind: 'car', symptom: 'accident', urgency: 'immediate' }), 201);
    expect(job).toMatchObject({ lat: null, location_verified: false, urgency: 'immediate', owner_dispatcher_id: w.dispatcher.id });
    const flags = (await ok(api('GET', '/flags', w.d))).items;
    expect(flags).toMatchObject([{ job_id: job.id, kind: 'immediate', owner_staff_id: w.dispatcher.id }]);

    await sweep(later(10));
    expect((await prisma.rescue_job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe('new'); // chưa ai tự điều đội
    // Điều phối gọi khách, xác minh vị trí, rồi mới chọn đội và có ETA thật.
    const verified = await ok(api('PATCH', `/jobs/${job.id}/location`, w.d, { lat: 10.7915, lng: 106.7006 }));
    expect(verified).toMatchObject({ location_verified: true });
    const offer = await ok(api('POST', `/jobs/${job.id}/offers`, w.d, {}), 201);
    expect(offer.eta_minutes).toBeGreaterThan(0);
    await ok(api('POST', `/offers/${offer.id}/consent`, w.d)); // khách đồng ý qua điện thoại, điều phối ghi thay
    expect((await ok(api('POST', `/offers/${offer.id}/confirm`, w.t))).status).toBe('accepted');
    expect(await prisma.audit_log.count({ where: { action: 'offer.consent_on_behalf' } })).toBe(1);
    await ok(api('POST', `/flags/${flags[0].id}/close`, w.d));
    expect((await ok(api('GET', '/flags', w.d))).items).toEqual([]);
  });

  test('4. không có đội: khách biết tình hình và có người phụ trách đến khi ca kết thúc có lý do', async () => {
    const dispatcher = await makeStaff('dispatcher');
    const d = await staffLogin(dispatcher.email);
    const c = await customerLogin();
    const job = await ok(api('POST', '/jobs', c, { lat: 10.7, lng: 106.7, vehicle_kind: 'car', symptom: 'no_start' }), 201);
    expect((await ok(api('GET', `/jobs/${job.id}/suggestions`, d))).items).toEqual([]);
    expect((await api('POST', `/jobs/${job.id}/offers`, d, {})).statusCode).toBe(409);

    await sweep(later(61));
    expect((await ok(api('GET', '/flags', d))).items).toMatchObject([{ job_id: job.id, kind: 'no_team', owner_staff_id: dispatcher.id }]);
    // Khách chỉ thấy trạng thái thật: chưa có xe, chưa có đội, đã có người phụ trách.
    expect(await ok(api('GET', `/jobs/${job.id}`, c))).toMatchObject({ status: 'new', assigned_vehicle_id: null, owner_dispatcher_id: dispatcher.id });

    const ended = await ok(api('POST', `/jobs/${job.id}/unfulfilled`, d, { note: 'Ngoài giờ và chưa có đội trực khu vực này' }));
    expect(ended).toMatchObject({ status: 'unfulfilled', outcome: 'unfulfilled' });
    const detail = await ok(api('GET', `/jobs/${job.id}`, c));
    expect(detail.events.at(-1)).toMatchObject({ to_status: 'unfulfilled', note: 'Ngoài giờ và chưa có đội trực khu vực này' });
    await sweep(later(70));
    expect((await ok(api('GET', '/flags', d))).items).toEqual([]); // cờ tự đóng khi ca kết thúc

    // Khách dừng chờ: tự huỷ, ghi nhận outcome.
    const j2 = await ok(api('POST', '/jobs', c, { lat: 10.7, lng: 106.7, vehicle_kind: 'car' }), 201);
    expect(await ok(api('POST', `/jobs/${j2.id}/cancel`, c, { note: 'Tự xử lý được' }))).toMatchObject({ status: 'cancelled', outcome: 'cancelled' });
  });

  test('5. khách từ chối nghiệm thu: ca chưa hoàn tất, có người xử lý tiếp, xử lý lại rồi mới đóng', async () => {
    const w = await world('motorbike');
    const job = await ok(api('POST', '/jobs', w.c, { lat: 10.776, lng: 106.7, vehicle_kind: 'motorbike', symptom: 'flat_tire' }), 201);
    const offer = await ok(api('POST', `/jobs/${job.id}/offers`, w.d, {}), 201);
    await ok(api('POST', `/offers/${offer.id}/consent`, w.c));
    await ok(api('POST', `/offers/${offer.id}/confirm`, w.t));
    await startToWork(w, job.id, 100000);
    await ok(api('POST', `/jobs/${job.id}/result`, w.t, { outcome: 'temp_support', note: 'Vá tạm, nên thay lốp trong tuần' }));

    const refused = await ok(api('POST', `/jobs/${job.id}/acceptance`, w.c, { decision: 'need_help', note: 'Lốp vẫn xì hơi' }));
    expect(refused.status).toBe('awaiting_acceptance'); // chưa hoàn tất
    expect((await ok(api('GET', '/flags', w.d))).items).toMatchObject([{ job_id: job.id, kind: 'dispute', owner_staff_id: w.dispatcher.id }]);
    expect(await prisma.audit_log.count({ where: { action: 'acceptance.need_help', entity_id: job.id } })).toBe(1);

    // Xử lý lại: báo giá mới ghi lại khoản đã tính (bản mới thay bản cũ), khách duyệt, làm lại, nghiệm thu.
    const redo = await ok(api('POST', `/jobs/${job.id}/quotes`, w.t, {
      kind: 'service', lines: [{ label: 'Công vá lần 1 (đã tính)', kind: 'prior', amount: 100000 }, { label: 'Xử lý lại, miễn phí', kind: 'labor', amount: 0 }],
    }), 201);
    await ok(api('POST', `/quotes/${redo.id}/approve`, w.c));
    await ok(api('POST', `/jobs/${job.id}/result`, w.t, { outcome: 'fixed_onsite' }));
    expect(await ok(api('GET', `/jobs/${job.id}`, w.c))).toMatchObject({ status: 'awaiting_acceptance', amount_due: 100000 });
    await ok(api('POST', `/jobs/${job.id}/acceptance`, w.c, { decision: 'accept' }));
    await ok(api('POST', `/flags/${(await ok(api('GET', '/flags', w.d))).items[0].id}/close`, w.d));
    expect(await prisma.job_event.count({ where: { job_id: job.id, to_status: 'completed' } })).toBe(1);
    expect((await ok(api('GET', '/flags', w.d))).items).toEqual([]);
  });
});

describe('người phụ trách ca', () => {
  test('chia cho điều phối đang ít việc nhất; ca tạo khi chưa có điều phối được bộ quét gán sau', async () => {
    const c = await customerLogin();
    const first = await ok(api('POST', '/jobs', c, { lat: 10, lng: 106, vehicle_kind: 'car' }), 201);
    expect(first.owner_dispatcher_id).toBeNull();

    const d1 = await makeStaff('dispatcher');
    const d2 = await makeStaff('dispatcher');
    await sweep();
    const owned = async (id: string) => prisma.rescue_job.count({ where: { owner_dispatcher_id: id } });
    expect((await owned(d1.id)) + (await owned(d2.id))).toBe(1);

    for (let i = 0; i < 3; i++) await ok(api('POST', '/jobs', c, { lat: 10, lng: 106, vehicle_kind: 'car' }), 201);
    expect([await owned(d1.id), await owned(d2.id)].sort()).toEqual([2, 2]);
  });
});

// Từ hiện trường đã tới: kiểm tra → báo giá sửa tại chỗ → khách duyệt.
async function startToWork(w: Awaited<ReturnType<typeof world>>, jobId: string, amount: number) {
  for (const s of ['en_route', 'arrived', 'assessing']) await ok(api('POST', `/jobs/${jobId}/status`, w.t, { status: s }));
  const q = await ok(api('POST', `/jobs/${jobId}/quotes`, w.t, { kind: 'service', lines: [{ label: 'Công vá', kind: 'labor', amount }] }), 201);
  await ok(api('POST', `/quotes/${q.id}/approve`, w.c));
}
