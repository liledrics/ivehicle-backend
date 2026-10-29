import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { prisma } from '../src/db.js';
import { DEV_OTP } from '../src/routes/auth.js';
import { PASSWORD, bearer, makeCustomer, makeJob, makeStaff, makeVehicle, resetDb, testApp } from './helpers.js';

const app = await testApp();
afterAll(() => app.close());
beforeEach(resetDb);

describe('xác thực', () => {
  test('không token bị 401', async () => {
    for (const url of ['/me', `/jobs/${crypto.randomUUID()}`]) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(401);
      expect(res.json().error.code).toBe('unauthorized');
    }
  });

  test('token sai chữ ký bị 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/me', headers: { authorization: 'Bearer abc.def.ghi' } });
    expect(res.statusCode).toBe(401);
  });

  test('staff đăng nhập đúng và sai mật khẩu', async () => {
    const s = await makeStaff('dispatcher');
    const ok = await app.inject({ method: 'POST', url: '/auth/staff/login', payload: { email: s.email.toUpperCase(), password: PASSWORD } });
    expect(ok.statusCode).toBe(200);
    const me = await app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${ok.json().token}` } });
    expect(me.json()).toMatchObject({ kind: 'staff', id: s.id, role: 'dispatcher' });

    const bad = await app.inject({ method: 'POST', url: '/auth/staff/login', payload: { email: s.email, password: 'wrong' } });
    expect(bad.statusCode).toBe(401);
    const none = await app.inject({ method: 'POST', url: '/auth/staff/login', payload: { email: 'no@ivehicle.test', password: 'x' } });
    expect(none.statusCode).toBe(401);
  });

  test('tài khoản bị khoá: không đăng nhập được và token cũ hết hiệu lực', async () => {
    const s = await makeStaff('dispatcher');
    const headers = bearer(app, s);
    await prisma.staff.update({ where: { id: s.id }, data: { locked_at: new Date() } });
    expect((await app.inject({ method: 'GET', url: '/me', headers })).statusCode).toBe(401);
    const login = await app.inject({ method: 'POST', url: '/auth/staff/login', payload: { email: s.email, password: PASSWORD } });
    expect(login.statusCode).toBe(401);
  });

  test('khách đăng nhập bằng OTP giả lập', async () => {
    const phone = '+84901234567';
    expect((await app.inject({ method: 'POST', url: '/auth/customer/otp', payload: { phone } })).statusCode).toBe(204);
    const wrong = await app.inject({ method: 'POST', url: '/auth/customer/verify', payload: { phone, code: '123456' } });
    expect(wrong.statusCode).toBe(401);
    const ok = await app.inject({ method: 'POST', url: '/auth/customer/verify', payload: { phone, code: DEV_OTP } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().principal).toMatchObject({ kind: 'customer', role: 'customer' });
    const again = await app.inject({ method: 'POST', url: '/auth/customer/verify', payload: { phone, code: DEV_OTP } });
    expect(again.json().principal.id).toBe(ok.json().principal.id);
  });

  test('số điện thoại sai định dạng bị 400', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/customer/otp', payload: { phone: 'abc' } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('validation_error');
  });
});

describe('phân quyền', () => {
  test('sai vai trò bị 403', async () => {
    const w = await makeStaff('warehouse');
    const res = await app.inject({ method: 'GET', url: `/jobs/${crypto.randomUUID()}`, headers: bearer(app, w) });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('forbidden');
  });

  test('khách không xem được việc của người khác (404)', async () => {
    const [a, b] = [await makeCustomer(), await makeCustomer()];
    const job = await makeJob(a.id);
    expect((await app.inject({ method: 'GET', url: `/jobs/${job.id}`, headers: bearer(app, a) })).statusCode).toBe(200);
    const other = await app.inject({ method: 'GET', url: `/jobs/${job.id}`, headers: bearer(app, b) });
    expect(other.statusCode).toBe(404);
  });

  test('kỹ thuật viên chỉ thấy việc gán cho xe của mình', async () => {
    const [v1, v2] = [await makeVehicle(), await makeVehicle()];
    const [t1, t2, tNone] = [await makeStaff('technician', { vehicle_id: v1.id }), await makeStaff('technician', { vehicle_id: v2.id }), await makeStaff('technician')];
    const job = await makeJob((await makeCustomer()).id, { assigned_vehicle_id: v1.id });
    expect((await app.inject({ method: 'GET', url: `/jobs/${job.id}`, headers: bearer(app, t1) })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/jobs/${job.id}`, headers: bearer(app, t2) })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/jobs/${job.id}`, headers: bearer(app, tNone) })).statusCode).toBe(404);
  });
});
