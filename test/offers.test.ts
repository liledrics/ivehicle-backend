import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { prisma } from '../src/db.js';
import { sweep } from '../src/sweeper.js';
import { bearer, makeCapability, makeCustomer, makeJob, makeStaff, makeVehicle, resetDb, testApp } from './helpers.js';

const app = await testApp();
afterAll(() => app.close());
beforeEach(resetDb);

const call = (method: 'GET' | 'POST', url: string, headers: Record<string, string>, payload?: object) =>
  app.inject({ method, url, headers, payload });
const later = (s: number) => new Date(Date.now() + s * 1000);

async function setup() {
  const customer = await makeCustomer();
  const vehicle = await makeVehicle();
  await makeCapability(vehicle.id, 'car');
  await prisma.rescue_vehicle.update({ where: { id: vehicle.id }, data: { last_lat: 10.78, last_lng: 106.7 } });
  const tech = await makeStaff('technician', { vehicle_id: vehicle.id });
  const dispatcher = await makeStaff('dispatcher');
  const h = { c: bearer(app, customer), t: bearer(app, tech), d: bearer(app, dispatcher) };
  const job = await makeJob(customer.id, { vehicle_kind: 'car' });
  return { customer, vehicle, tech, dispatcher, h, job };
}

async function propose(h: Record<string, Record<string, string>>, jobId: string, payload: object = {}) {
  const res = await call('POST', `/jobs/${jobId}/offers`, h.d!, payload);
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

describe('đề xuất đội', () => {
  test('trọn luồng: gợi ý → đề xuất → khách đồng ý → đội nhận; KPI thời gian phản hồi có giá trị', async () => {
    const { h, job, vehicle, dispatcher } = await setup();
    const sug = (await call('GET', `/jobs/${job.id}/suggestions`, h.d)).json().items;
    expect(sug).toHaveLength(1);
    expect(sug[0].vehicle.id).toBe(vehicle.id);
    expect(sug[0].eta_minutes).toBeGreaterThan(0);

    const offer = await propose(h, job.id, { inspection_fee: 150000 });
    expect(offer).toMatchObject({ status: 'proposed', inspection_fee: 150000, vehicle: { id: vehicle.id } });
    expect(offer.eta_minutes).toBe(sug[0].eta_minutes);
    expect(await prisma.rescue_job.findUnique({ where: { id: job.id } })).toMatchObject({ status: 'awaiting_dispatch_consent', owner_dispatcher_id: dispatcher.id });
    expect((await call('GET', `/jobs/${job.id}/offer`, h.c)).json().id).toBe(offer.id);

    // Trước khi khách đồng ý, kỹ thuật viên chưa thấy ca nên không nhận được.
    expect((await call('POST', `/offers/${offer.id}/confirm`, h.t)).statusCode).toBe(404);
    expect((await call('POST', `/offers/${offer.id}/consent`, h.c)).json()).toMatchObject({ status: 'confirming_team', assigned_vehicle_id: vehicle.id });
    expect((await call('GET', `/jobs/${job.id}/offer`, h.t)).json().team_expires_at).not.toBeNull();
    expect((await call('POST', `/offers/${offer.id}/confirm`, h.t)).json().status).toBe('accepted');

    const events = await prisma.job_event.findMany({ where: { job_id: job.id }, orderBy: { id: 'asc' } });
    expect(events.map((e) => e.to_status)).toEqual(['awaiting_dispatch_consent', 'confirming_team', 'accepted']);
    expect(await prisma.dispatch_offer.findUnique({ where: { id: offer.id } })).toMatchObject({ status: 'team_confirmed', consent_channel: 'app' });
    expect((await call('GET', '/reports/kpis', h.d)).json().avg_response_minutes).not.toBeNull();
  });

  test('lọc năng lực: xe điện, loại xe, ngoài ca trực, đang có ca; không có đội trả 409', async () => {
    const { h, customer, vehicle } = await setup();
    const ev = await makeJob(customer.id, { vehicle_kind: 'car', power_type: 'electric' });
    expect((await call('GET', `/jobs/${ev.id}/suggestions`, h.d)).json().items).toEqual([]);
    expect((await call('POST', `/jobs/${ev.id}/offers`, h.d, {})).statusCode).toBe(409);

    const bike = await makeJob(customer.id, { vehicle_kind: 'motorbike' });
    expect((await call('GET', `/jobs/${bike.id}/suggestions`, h.d)).json().items).toEqual([]);

    const car = await makeJob(customer.id, { vehicle_kind: 'car' });
    await prisma.rescue_vehicle.update({ where: { id: vehicle.id }, data: { on_duty: false } });
    expect((await call('GET', `/jobs/${car.id}/suggestions`, h.d)).json().items).toEqual([]);
    await prisma.rescue_vehicle.update({ where: { id: vehicle.id }, data: { on_duty: true } });
    expect((await call('GET', `/jobs/${car.id}/suggestions`, h.d)).json().items).toHaveLength(1);

    await prisma.rescue_job.update({ where: { id: car.id }, data: { status: 'en_route', assigned_vehicle_id: vehicle.id } });
    const other = await makeJob(customer.id, { vehicle_kind: 'car' });
    expect((await call('GET', `/jobs/${other.id}/suggestions`, h.d)).json().items).toEqual([]);
  });

  test('đề xuất hết 90 giây: thả đội, việc về matching, khách đồng ý muộn bị 409, cờ no_team mở rồi đóng', async () => {
    const { h, job, vehicle } = await setup();
    const offer = await propose(h, job.id);
    await sweep(later(30));
    expect((await prisma.rescue_job.findUnique({ where: { id: job.id } }))?.status).toBe('awaiting_dispatch_consent');

    await sweep(later(91));
    expect(await prisma.rescue_job.findUnique({ where: { id: job.id } })).toMatchObject({ status: 'matching', assigned_vehicle_id: null });
    expect((await prisma.dispatch_offer.findUnique({ where: { id: offer.id } }))?.status).toBe('expired');
    const ev = await prisma.job_event.findFirst({ where: { job_id: job.id, to_status: 'matching' } });
    expect(ev).toMatchObject({ actor_kind: 'system', actor_id: null });
    expect((await call('POST', `/offers/${offer.id}/consent`, h.c)).statusCode).toBe(409);

    // Đội được thả: đề xuất mới cho cùng xe thành công; việc matching 61 giây thì bị cờ.
    await sweep(later(200));
    const flags = (await call('GET', '/flags', h.d)).json().items;
    expect(flags).toMatchObject([{ job_id: job.id, kind: 'no_team' }]);
    await propose(h, job.id, { vehicle_id: vehicle.id });
    await sweep(later(30));
    expect((await call('GET', '/flags', h.d)).json().items).toEqual([]);
  });

  test('đội không phản hồi 30 giây: lời mời hết hạn, bỏ gán xe, kỹ thuật viên không nhận được nữa', async () => {
    const { h, job, vehicle } = await setup();
    const offer = await propose(h, job.id);
    await call('POST', `/offers/${offer.id}/consent`, h.c);
    await sweep(later(10));
    expect((await prisma.rescue_job.findUnique({ where: { id: job.id } }))?.status).toBe('confirming_team');

    await sweep(later(31));
    expect(await prisma.rescue_job.findUnique({ where: { id: job.id } })).toMatchObject({ status: 'matching', assigned_vehicle_id: null });
    expect((await call('POST', `/offers/${offer.id}/confirm`, h.t)).statusCode).not.toBe(200);
    expect(await prisma.job_event.count({ where: { job_id: job.id, to_status: 'accepted' } })).toBe(0);
    // Đội đã không phản hồi chính ca này: không gợi ý lại; xe vẫn rảnh cho ca khác.
    expect((await call('GET', `/jobs/${job.id}/suggestions`, h.d)).json().items).toEqual([]);
    const next = await makeJob((await makeCustomer()).id, { vehicle_kind: 'car' });
    expect((await call('GET', `/jobs/${next.id}/suggestions`, h.d)).json().items[0].vehicle.id).toBe(vehicle.id);
  });

  test('kỹ thuật viên từ chối: việc về matching, đội được thả; xe khác không thấy đề xuất', async () => {
    const { h, job } = await setup();
    const otherTech = await makeStaff('technician', { vehicle_id: (await makeVehicle()).id });
    const offer = await propose(h, job.id);
    await call('POST', `/offers/${offer.id}/consent`, h.c);
    expect((await call('POST', `/offers/${offer.id}/decline`, bearer(app, otherTech))).statusCode).toBe(404);
    const res = await call('POST', `/offers/${offer.id}/decline`, h.t, { note: 'Xe hỏng' });
    expect(res.json()).toMatchObject({ status: 'matching', assigned_vehicle_id: null });
    expect((await prisma.dispatch_offer.findUnique({ where: { id: offer.id } }))?.status).toBe('declined');
  });

  test('hai việc cùng giữ một xe: đúng một đề xuất thành công', async () => {
    const { h, customer, vehicle, job } = await setup();
    const job2 = await makeJob(customer.id, { vehicle_kind: 'car' });
    const [a, b] = await Promise.all([
      call('POST', `/jobs/${job.id}/offers`, h.d, { vehicle_id: vehicle.id }),
      call('POST', `/jobs/${job2.id}/offers`, h.d, { vehicle_id: vehicle.id }),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409]);
    // Việc thua cuộc không bị kẹt ở awaiting_dispatch_consent.
    const loser = a.statusCode === 409 ? job : job2;
    expect((await prisma.rescue_job.findUnique({ where: { id: loser.id } }))?.status).toBe('new');
    expect(await prisma.job_event.count({ where: { job_id: loser.id } })).toBe(0);
  });

  test('hai lần khách đồng ý cùng lúc: chỉ một lần thành công', async () => {
    const { h, job } = await setup();
    const offer = await propose(h, job.id);
    const [a, b] = await Promise.all([call('POST', `/offers/${offer.id}/consent`, h.c), call('POST', `/offers/${offer.id}/consent`, h.c)]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    expect(await prisma.job_event.count({ where: { job_id: job.id, to_status: 'confirming_team' } })).toBe(1);
  });

  test('đổi đội sau khi đã nhận: về matching, giữ created_at, đội mới phải có đồng ý mới', async () => {
    const { h, job, vehicle } = await setup();
    const v2 = await makeVehicle();
    await makeCapability(v2.id, 'car');
    const tech2 = await makeStaff('technician', { vehicle_id: v2.id });
    const o1 = await propose(h, job.id, { vehicle_id: vehicle.id });
    await call('POST', `/offers/${o1.id}/consent`, h.c);
    await call('POST', `/offers/${o1.id}/confirm`, h.t);
    const created = (await prisma.rescue_job.findUnique({ where: { id: job.id } }))!.created_at;

    const re = await call('POST', `/jobs/${job.id}/reassign`, h.d, { note: 'Xe sự cố' });
    expect(re.json()).toMatchObject({ status: 'matching', assigned_vehicle_id: null });
    expect((await prisma.rescue_job.findUnique({ where: { id: job.id } }))!.created_at).toEqual(created);
    expect((await call('GET', `/jobs/${job.id}`, h.t)).statusCode).toBe(404);

    const o2 = await propose(h, job.id, { vehicle_id: v2.id });
    expect((await prisma.rescue_job.findUnique({ where: { id: job.id } }))?.status).toBe('awaiting_dispatch_consent');
    await call('POST', `/offers/${o2.id}/consent`, h.c);
    expect((await call('POST', `/offers/${o2.id}/confirm`, bearer(app, tech2))).json().status).toBe('accepted');
    expect((await call('POST', `/jobs/${job.id}/reassign`, h.d)).statusCode).toBe(200);
    expect((await call('POST', `/jobs/${job.id}/reassign`, h.d)).statusCode).toBe(409);
  });

  test('huỷ khi đang chờ khách: đề xuất bị thu hồi, đội được thả', async () => {
    const { h, job } = await setup();
    const offer = await propose(h, job.id);
    expect((await call('POST', `/jobs/${job.id}/cancel`, h.c)).json().status).toBe('cancelled');
    expect((await prisma.dispatch_offer.findUnique({ where: { id: offer.id } }))?.status).toBe('superseded');
    expect((await call('POST', `/offers/${offer.id}/consent`, h.c)).statusCode).toBe(409);
    const fresh = await makeJob((await makeCustomer()).id, { vehicle_kind: 'car' });
    expect((await call('GET', `/jobs/${fresh.id}/suggestions`, h.d)).json().items).toHaveLength(1);
  });

  test('phân quyền: khách khác 404; điều phối đồng ý thay khách có audit_log', async () => {
    const { h, job, dispatcher } = await setup();
    const offer = await propose(h, job.id);
    const stranger = bearer(app, await makeCustomer());
    expect((await call('POST', `/offers/${offer.id}/consent`, stranger)).statusCode).toBe(404);
    expect((await call('GET', `/jobs/${job.id}/offer`, stranger)).statusCode).toBe(404);
    expect((await call('GET', `/jobs/${job.id}/suggestions`, h.c)).statusCode).toBe(403);
    expect((await call('POST', `/jobs/${job.id}/offers`, h.t)).statusCode).toBe(403);

    expect((await call('POST', `/offers/${offer.id}/consent`, h.d)).statusCode).toBe(200);
    expect(await prisma.dispatch_offer.findUnique({ where: { id: offer.id } })).toMatchObject({ consent_channel: 'phone', consented_by_id: dispatcher.id });
    expect(await prisma.audit_log.count({ where: { action: 'offer.consent_on_behalf', entity_id: offer.id } })).toBe(1);
  });

  test('nguy cơ tức thời: mở cờ ngay khi tạo ca, điều phối đóng được', async () => {
    const { h } = await setup();
    const res = await call('POST', '/jobs', h.c, { address: 'Cầu Sài Gòn, làn trong', vehicle_kind: 'car', urgency: 'immediate', symptom: 'accident' });
    expect(res.statusCode).toBe(201);
    const flags = (await call('GET', '/flags', h.d)).json().items;
    expect(flags).toMatchObject([{ job_id: res.json().id, kind: 'immediate' }]);
    expect((await call('POST', `/flags/${flags[0].id}/close`, h.d)).json().closed_at).not.toBeNull();
    expect((await call('POST', `/flags/${flags[0].id}/close`, h.d)).statusCode).toBe(409);
    expect((await call('GET', '/flags', h.d)).json().items).toEqual([]);
  });

  test('quá 2 phút nhận ca mà chưa xuất phát: mở cờ late, đóng khi đi', async () => {
    const { h, job } = await setup();
    const offer = await propose(h, job.id);
    await call('POST', `/offers/${offer.id}/consent`, h.c);
    await call('POST', `/offers/${offer.id}/confirm`, h.t);
    await sweep(later(130));
    expect((await call('GET', '/flags', h.d)).json().items).toMatchObject([{ job_id: job.id, kind: 'late' }]);
    await call('POST', `/jobs/${job.id}/status`, h.t, { status: 'en_route' });
    await sweep(later(135));
    expect((await call('GET', '/flags', h.d)).json().items).toEqual([]);
  });
});

describe('tự đề xuất đội', () => {
  async function twoTeams() {
    const s = await setup();
    const v2 = await makeVehicle();
    await makeCapability(v2.id, 'car');
    await prisma.rescue_vehicle.update({ where: { id: v2.id }, data: { last_lat: 10.9, last_lng: 106.9 } }); // xa hơn xe 1
    const tech2 = await makeStaff('technician', { vehicle_id: v2.id });
    return { ...s, v2, tech2, h2: bearer(app, tech2) };
  }
  const create = (h: Record<string, string>, payload: object = {}) =>
    call('POST', '/jobs', h, { lat: 10.776, lng: 106.7, vehicle_kind: 'car', ...payload });

  test('khách tạo ca: đề xuất đội gần nhất ngay, sự kiện của hệ thống, khách đồng ý như thường', async () => {
    const { h, vehicle } = await twoTeams();
    const res = await create(h.c);
    expect(res.statusCode).toBe(201);
    expect(res.json().status).toBe('awaiting_dispatch_consent');
    const offer = (await call('GET', `/jobs/${res.json().id}/offer`, h.c)).json();
    expect(offer).toMatchObject({ status: 'proposed', vehicle: { id: vehicle.id } });
    expect(offer.eta_minutes).toBeGreaterThan(0);
    const created = await prisma.dispatch_offer.findUniqueOrThrow({ where: { id: offer.id } });
    expect(created.created_by).toBeNull();
    expect(await prisma.job_event.findFirst({ where: { job_id: res.json().id, to_status: 'awaiting_dispatch_consent' } })).toMatchObject({ actor_kind: 'system' });
    expect((await call('POST', `/offers/${offer.id}/consent`, h.c)).json().status).toBe('confirming_team');
  });

  test('không tự đề xuất khi nguy cơ tức thời, hoặc không có đội đủ năng lực', async () => {
    const { h } = await twoTeams();
    expect((await create(h.c, { urgency: 'immediate' })).json().status).toBe('new');
    expect((await create(h.c, { vehicle_kind: 'motorbike' })).json().status).toBe('new');
    expect((await create(h.c, { power_type: 'electric' })).json().status).toBe('new');
  });

  test('đội từ chối: chuyển ngay sang đội kế tiếp; hết đội thì về matching', async () => {
    const { h, v2, h2 } = await twoTeams();
    const job = (await create(h.c)).json();
    const o1 = (await call('GET', `/jobs/${job.id}/offer`, h.c)).json();
    await call('POST', `/offers/${o1.id}/consent`, h.c);
    const afterDecline = await call('POST', `/offers/${o1.id}/decline`, h.t, { note: 'Xe hỏng' });
    expect(afterDecline.statusCode).toBe(200);
    expect(await prisma.rescue_job.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({ status: 'awaiting_dispatch_consent', assigned_vehicle_id: null });
    const o2 = (await call('GET', `/jobs/${job.id}/offer`, h.c)).json();
    expect(o2.vehicle.id).toBe(v2.id);

    await call('POST', `/offers/${o2.id}/consent`, h.c);
    await call('POST', `/offers/${o2.id}/decline`, h2, { note: 'Đang bận' });
    expect((await prisma.rescue_job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe('matching');
    expect(await prisma.dispatch_offer.count({ where: { job_id: job.id } })).toBe(2); // không lặp lại đội đã từ chối
  });

  test('đội không phản hồi 30 giây: sang đội kế tiếp; khách không trả lời 90 giây thì không tự đề xuất lại', async () => {
    const { h, v2 } = await twoTeams();
    const job = (await create(h.c)).json();
    const o1 = (await call('GET', `/jobs/${job.id}/offer`, h.c)).json();
    await call('POST', `/offers/${o1.id}/consent`, h.c);
    await sweep(later(31));
    expect((await call('GET', `/jobs/${job.id}/offer`, h.c)).json().vehicle.id).toBe(v2.id);

    await sweep(later(95)); // khách bỏ đi không trả lời
    expect((await prisma.rescue_job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe('matching');
    expect(await prisma.dispatch_offer.count({ where: { job_id: job.id } })).toBe(2);
  });

  test('hai khách cùng tạo ca khi chỉ có một đội: một ca được đề xuất, ca kia chờ, không lỗi', async () => {
    const { h } = await setup();
    const other = bearer(app, await makeCustomer());
    const [a, b] = await Promise.all([create(h.c), create(other)]);
    expect([a.statusCode, b.statusCode]).toEqual([201, 201]);
    expect([a.json().status, b.json().status].sort()).toEqual(['awaiting_dispatch_consent', 'new']);
  });
});
