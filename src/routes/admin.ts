import argon2 from 'argon2';
import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { requireRole, type Principal } from '../auth.js';
import { audit } from '../audit.js';
import { prisma } from '../db.js';
import { conflict, notFound } from '../errors.js';
import { idParams, page } from './jobs.js';

const role = z.enum(['dispatcher', 'technician', 'warehouse', 'admin']);
// Không bao giờ trả password_hash.
const publicStaff = { id: true, email: true, full_name: true, role: true, vehicle_id: true, locked_at: true, created_at: true } as const;
const admin = { preHandler: requireRole('admin') };

export async function adminRoutes(app: FastifyInstance) {
  app.get('/staff', admin, async () => ({
    items: await prisma.staff.findMany({ select: publicStaff, orderBy: { created_at: 'asc' } }),
  }));

  app.post('/staff', admin, async (req, reply) => {
    const b = z.object({
      email: z.email(), full_name: z.string().trim().min(1).max(200), role, password: z.string().min(10).max(200),
    }).parse(req.body);
    const staff = await prisma.$transaction(async (tx) => {
      const s = await tx.staff.create({
        data: { email: b.email, full_name: b.full_name, role: b.role, password_hash: await argon2.hash(b.password) },
        select: publicStaff,
      });
      await audit(tx, req.principal, 'staff.create', 'staff', s.id, { role: s.role });
      return s;
    });
    return reply.status(201).send(staff);
  });

  // Đọc nhân sự trong giao dịch; admin không tự đổi vai trò hay tự khoá mình để tránh mất quyền quản trị.
  async function change(
    p: Principal, id: string, action: string,
    build: (s: { role: string; vehicle_id: string | null; locked_at: Date | null }) => Promise<{ data: Prisma.staffUncheckedUpdateInput; detail: Prisma.InputJsonObject }>,
  ) {
    return prisma.$transaction(async (tx) => {
      const s = await tx.staff.findUnique({ where: { id } });
      if (!s) throw notFound('Không tìm thấy nhân sự');
      if (id === p.id && action !== 'staff.vehicle_assign') throw conflict('Không tự thay đổi tài khoản của mình');
      const { data, detail } = await build(s);
      const updated = await tx.staff.update({ where: { id }, data, select: publicStaff });
      await audit(tx, p, action, 'staff', id, detail);
      return updated;
    });
  }

  app.patch('/staff/:id/role', admin, async (req) => {
    const { id } = idParams.parse(req.params);
    const b = z.object({ role }).parse(req.body);
    return change(req.principal, id, 'staff.role_change', async (s) => ({
      // Chỉ kỹ thuật viên gắn với xe.
      data: { role: b.role, ...(b.role !== 'technician' && { vehicle_id: null }) },
      detail: { from: s.role, to: b.role },
    }));
  });

  app.put('/staff/:id/vehicle', admin, async (req) => {
    const { id } = idParams.parse(req.params);
    const { vehicle_id } = z.object({ vehicle_id: z.uuid().nullable() }).parse(req.body);
    return change(req.principal, id, 'staff.vehicle_assign', async (s) => {
      if (vehicle_id && s.role !== 'technician') throw conflict('Chỉ gán xe cho kỹ thuật viên');
      if (vehicle_id && !(await prisma.rescue_vehicle.findUnique({ where: { id: vehicle_id } }))) throw notFound('Không tìm thấy xe');
      return { data: { vehicle_id }, detail: { from: s.vehicle_id, to: vehicle_id } };
    });
  });

  app.post('/staff/:id/lock', admin, async (req) => {
    const { id } = idParams.parse(req.params);
    return change(req.principal, id, 'staff.lock', async (s) => {
      if (s.locked_at) throw conflict('Tài khoản đã bị khoá');
      return { data: { locked_at: new Date() }, detail: {} };
    });
  });

  app.post('/staff/:id/unlock', admin, async (req) => {
    const { id } = idParams.parse(req.params);
    return change(req.principal, id, 'staff.unlock', async () => ({ data: { locked_at: null }, detail: {} }));
  });

  app.get('/audit-logs', admin, async (req) => {
    const q = z.object({ entity_type: z.string().optional(), entity_id: z.string().optional(), ...page }).parse(req.query);
    const where = { entity_type: q.entity_type, entity_id: q.entity_id };
    const [items, total] = await Promise.all([
      prisma.audit_log.findMany({ where, orderBy: { id: 'desc' }, take: q.limit, skip: q.offset }),
      prisma.audit_log.count({ where }),
    ]);
    return { items, total };
  });
}
