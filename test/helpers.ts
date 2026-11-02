import { prisma } from '../src/db.js';
import { buildApp } from '../src/app.js';

export async function testApp(deps: Parameters<typeof buildApp>[1] = {}) {
  const app = await buildApp({ logger: false }, deps);
  await app.ready();
  return app;
}

export async function resetDb() {
  await prisma.$executeRawUnsafe(`TRUNCATE audit_log, replenishment_request, stock_movement, job_photo, job_event,
    rescue_job, stock_level, part_compatibility, part, staff, rescue_vehicle, stock_location, customer
    RESTART IDENTITY CASCADE`);
}

import argon2 from 'argon2';
import type { FastifyInstance } from 'fastify';
import type { staff_role } from '@prisma/client';

let n = 0;
const uniq = () => `${Date.now().toString(36)}${(n++).toString(36)}`;

export async function makeVehicle() {
  const u = uniq();
  const loc = await prisma.stock_location.create({ data: { name: `Xe ${u}`, kind: 'vehicle' } });
  return prisma.rescue_vehicle.create({ data: { plate: `51A-${u}`, name: `Xe ${u}`, location_id: loc.id } });
}

export async function centralLocation() {
  return (await prisma.stock_location.findFirst({ where: { kind: 'central' } }))
    ?? prisma.stock_location.create({ data: { name: 'Kho trung tâm', kind: 'central' } });
}

export const PASSWORD = 'correct-horse-battery';
export async function makeStaff(role: staff_role, data: { vehicle_id?: string; locked_at?: Date } = {}) {
  return prisma.staff.create({
    data: { email: `${role}-${uniq()}@ivehicle.test`, full_name: role, role, password_hash: await argon2.hash(PASSWORD), ...data },
  });
}

export async function makeCustomer() {
  return prisma.customer.create({ data: { phone: `+849${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}` } });
}

// arrived → assessing → báo giá sửa tại chỗ → khách duyệt → in_progress.
export async function startService(app: FastifyInstance, jobId: string, h: { t: Record<string, string>; c: Record<string, string> }, note?: string) {
  await app.inject({ method: 'POST', url: `/jobs/${jobId}/status`, headers: h.t, payload: { status: 'assessing', note } });
  const q = await app.inject({
    method: 'POST', url: `/jobs/${jobId}/quotes`, headers: h.t,
    payload: { kind: 'service', lines: [{ label: 'Vá lốp', kind: 'labor', amount: 100000 }] },
  });
  await app.inject({ method: 'POST', url: `/quotes/${q.json().id}/approve`, headers: h.c });
  return q.json();
}

// Kỹ thuật viên báo kết quả tại chỗ, khách nghiệm thu → completed.
export async function finishJob(app: FastifyInstance, jobId: string, h: { t: Record<string, string>; c: Record<string, string> }) {
  await app.inject({ method: 'POST', url: `/jobs/${jobId}/result`, headers: h.t, payload: { outcome: 'fixed_onsite' } });
  return app.inject({ method: 'POST', url: `/jobs/${jobId}/acceptance`, headers: h.c, payload: { decision: 'accept' } });
}

export async function makeCapability(vehicle_id: string, vehicle_kind: 'motorbike' | 'car', power_type: 'petrol' | 'diesel' | 'electric' | 'unknown' = 'petrol') {
  await prisma.vehicle_capability.create({ data: { vehicle_id, vehicle_kind, power_type } });
}

export async function makeJob(
  customer_id: string,
  data: { assigned_vehicle_id?: string; vehicle_make?: string; vehicle_model?: string; vehicle_kind?: 'motorbike' | 'car'; power_type?: 'petrol' | 'electric' } = {},
) {
  return prisma.rescue_job.create({ data: { customer_id, lat: 10.77, lng: 106.7, description: 'Xe chết máy', ...data } });
}

export function bearer(app: FastifyInstance, who: { id: string; role?: string }) {
  const kind = who.role ? 'staff' : 'customer';
  return { authorization: `Bearer ${app.jwt.sign({ sub: who.id, kind })}` };
}
