import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { prisma } from '../src/db.js';
import { PASSWORD, bearer, makeStaff, makeVehicle, resetDb, testApp } from './helpers.js';

const app = await testApp();
afterAll(() => app.close());
beforeEach(resetDb);

const req = (method: 'POST' | 'PATCH' | 'PUT', url: string, headers: Record<string, string>, payload?: object) =>
  app.inject({ method, url, headers, payload });

describe('quản lý nhân sự', () => {
  test('thêm nhân sự: đăng nhập được, không lộ password_hash, có audit', async () => {
    const h = bearer(app, await makeStaff('admin'));
    const res = await req('POST', '/staff', h, { email: 'new@ivehicle.test', full_name: 'Lan', role: 'dispatcher', password: 'mot-mat-khau-dai' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).not.toHaveProperty('password_hash');
    const login = await app.inject({ method: 'POST', url: '/auth/staff/login', payload: { email: 'new@ivehicle.test', password: 'mot-mat-khau-dai' } });
    expect(login.statusCode).toBe(200);
    const list = (await app.inject({ method: 'GET', url: '/staff', headers: h })).json().items;
    expect(list.every((s: object) => !('password_hash' in s))).toBe(true);
    expect(await prisma.audit_log.count({ where: { action: 'staff.create' } })).toBe(1);
    const dup = await req('POST', '/staff', h, { email: 'NEW@ivehicle.test', full_name: 'Lan', role: 'dispatcher', password: 'mot-mat-khau-dai' });
    expect(dup.statusCode).toBe(409);
  });

  test('đổi vai trò, gán xe, khoá, mở khoá: mỗi thao tác một dòng audit', async () => {
    const admin = await makeStaff('admin');
    const h = bearer(app, admin);
    const s = await makeStaff('dispatcher');
    const v = await makeVehicle();

    expect((await req('PUT', `/staff/${s.id}/vehicle`, h, { vehicle_id: v.id })).statusCode).toBe(409);
    expect((await req('PATCH', `/staff/${s.id}/role`, h, { role: 'technician' })).json().role).toBe('technician');
    expect((await req('PUT', `/staff/${s.id}/vehicle`, h, { vehicle_id: v.id })).json().vehicle_id).toBe(v.id);
    expect((await req('PATCH', `/staff/${s.id}/role`, h, { role: 'warehouse' })).json().vehicle_id).toBeNull();
    expect((await req('POST', `/staff/${s.id}/lock`, h)).json().locked_at).not.toBeNull();
    expect((await req('POST', `/staff/${s.id}/lock`, h)).statusCode).toBe(409);
    const login = await app.inject({ method: 'POST', url: '/auth/staff/login', payload: { email: s.email, password: PASSWORD } });
    expect(login.statusCode).toBe(401);
    expect((await req('POST', `/staff/${s.id}/unlock`, h)).json().locked_at).toBeNull();

    const logs = (await app.inject({ method: 'GET', url: `/audit-logs?entity_type=staff&entity_id=${s.id}`, headers: h })).json();
    expect(logs.items.map((l: { action: string }) => l.action)).toEqual(
      ['staff.unlock', 'staff.lock', 'staff.role_change', 'staff.vehicle_assign', 'staff.role_change']);
    expect(logs.items[2].detail).toEqual({ from: 'technician', to: 'warehouse' });
    expect(logs.items.every((l: { actor_id: string }) => l.actor_id === admin.id)).toBe(true);
  });

  test('admin không tự khoá hay tự đổi vai trò; vai trò khác bị 403', async () => {
    const admin = await makeStaff('admin');
    const h = bearer(app, admin);
    expect((await req('POST', `/staff/${admin.id}/lock`, h)).statusCode).toBe(409);
    expect((await req('PATCH', `/staff/${admin.id}/role`, h, { role: 'dispatcher' })).statusCode).toBe(409);
    const d = bearer(app, await makeStaff('dispatcher'));
    expect((await app.inject({ method: 'GET', url: '/staff', headers: d })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/audit-logs', headers: d })).statusCode).toBe(403);
  });
});
