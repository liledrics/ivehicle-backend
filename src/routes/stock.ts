import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { requireRole } from '../auth.js';
import { audit } from '../audit.js';
import { prisma } from '../db.js';
import { HttpError, conflict, forbidden, notFound } from '../errors.js';
import { findVisibleJob } from '../jobs.js';
import { publish } from '../events.js';
import { idParams, noteBody } from './jobs.js';

const qty = z.number().int().min(1).max(100000);
const warehouse = { preHandler: requireRole('warehouse', 'admin') };

// Sau mỗi lần xuất hàng: tồn còn lại không quá ngưỡng đặt hàng thì phát stock.low.
async function checkLow(part_id: string, location_id: string | null) {
  if (!location_id) return;
  const row = await prisma.stock_level.findUnique({ where: { part_id_location_id: { part_id, location_id } }, include: { part: true } });
  if (row && row.qty <= row.part.reorder_point) {
    publish({ type: 'stock.low', stock: { part_id, location_id, qty: row.qty, reorder_point: row.part.reorder_point } });
  }
}

async function vehicleLocation(vehicle_id: string) {
  const v = await prisma.rescue_vehicle.findUnique({ where: { id: vehicle_id } });
  if (!v) throw notFound('Không tìm thấy xe');
  return v.location_id;
}

// Cảnh báo, không chặn: phụ tùng có danh sách tương thích mà dòng xe của khách không nằm trong đó.
async function compatibilityWarnings(part_id: string, make: string | null, model: string | null) {
  const rows = await prisma.part_compatibility.findMany({ where: { part_id } });
  if (rows.length === 0) return [];
  if (!make || !model) return ['Việc chưa ghi hãng/dòng xe, không kiểm tra được tương thích phụ tùng'];
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  return rows.some((r) => same(r.vehicle_make, make) && same(r.vehicle_model, model))
    ? []
    : [`Phụ tùng không có trong danh sách tương thích với ${make} ${model}`];
}

export async function stockRoutes(app: FastifyInstance) {
  app.post('/jobs/:id/parts', { preHandler: requireRole('technician') }, async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const body = z.object({ part_id: z.uuid(), qty }).parse(req.body);
    const job = await findVisibleJob(req.principal, id);
    if (!['arrived', 'in_progress'].includes(job.status)) throw conflict('Chỉ ghi phụ tùng khi việc đang ở hiện trường');
    const from_location_id = await vehicleLocation(job.assigned_vehicle_id!);
    const warnings = await compatibilityWarnings(body.part_id, job.vehicle_make, job.vehicle_model);
    // Không kiểm tra tồn trước: trigger trừ kho và báo lỗi khi thiếu, nên hai yêu cầu cùng lúc không thể cùng thành công.
    const movement = await prisma.stock_movement.create({
      data: { type: 'issue_to_job', part_id: body.part_id, qty: body.qty, from_location_id, job_id: id, created_by: req.principal.id },
    });
    await checkLow(movement.part_id, movement.from_location_id);
    return reply.status(201).send({ movement, warnings });
  });

  app.get('/stock', { preHandler: requireRole('warehouse', 'admin', 'dispatcher', 'technician') }, async (req) => {
    const q = z.object({ location_id: z.uuid().optional(), part_id: z.uuid().optional() }).parse(req.query);
    const p = req.principal;
    const where: Prisma.stock_levelWhereInput = { part_id: q.part_id, location_id: q.location_id };
    if (p.role === 'technician') {
      if (!p.vehicle_id) return { items: [] };
      const own = await vehicleLocation(p.vehicle_id);
      if (q.location_id && q.location_id !== own) throw forbidden('Chỉ xem được kho của xe mình');
      where.location_id = own;
    }
    const rows = await prisma.stock_level.findMany({
      where, include: { part: true, stock_location: true },
      orderBy: [{ stock_location: { name: 'asc' } }, { part: { sku: 'asc' } }],
    });
    return {
      items: rows.map((r) => ({
        part_id: r.part_id, sku: r.part.sku, part_name: r.part.name,
        location_id: r.location_id, location_name: r.stock_location.name, location_kind: r.stock_location.kind,
        qty: r.qty, reorder_point: r.part.reorder_point,
      })),
    };
  });

  app.post('/stock/transfers', warehouse, async (req, reply) => {
    const b = z.object({
      part_id: z.uuid(), qty, from_location_id: z.uuid(), to_location_id: z.uuid(), note: z.string().max(2000).optional(),
    }).refine((x) => x.from_location_id !== x.to_location_id, 'Hai vị trí phải khác nhau').parse(req.body);
    const movement = await prisma.stock_movement.create({ data: { type: 'transfer', ...b, created_by: req.principal.id } });
    await checkLow(movement.part_id, movement.from_location_id);
    return reply.status(201).send(movement);
  });

  app.post('/stock/adjustments', warehouse, async (req, reply) => {
    const b = z.object({
      part_id: z.uuid(), location_id: z.uuid(),
      delta: z.number().int().min(-100000).max(100000).refine((d) => d !== 0, 'delta khác 0'),
      note: z.string().trim().min(1).max(2000),
    }).parse(req.body);
    const movement = await prisma.stock_movement.create({
      data: {
        type: 'adjust', part_id: b.part_id, qty: Math.abs(b.delta), note: b.note, created_by: req.principal.id,
        ...(b.delta > 0 ? { to_location_id: b.location_id } : { from_location_id: b.location_id }),
      },
    });
    await checkLow(movement.part_id, movement.from_location_id);
    return reply.status(201).send(movement);
  });

  app.post('/stock/replenishment-requests', { preHandler: requireRole('technician', 'warehouse', 'admin') }, async (req, reply) => {
    const b = z.object({ part_id: z.uuid(), qty, vehicle_id: z.uuid().optional(), note: z.string().max(2000).optional() }).parse(req.body);
    const p = req.principal;
    const vehicle_id = p.role === 'technician' ? p.vehicle_id : b.vehicle_id;
    if (!vehicle_id) throw new HttpError(400, 'validation_error', p.role === 'technician' ? 'Bạn chưa được gán xe' : 'Cần vehicle_id');
    if (p.role === 'technician' && b.vehicle_id && b.vehicle_id !== vehicle_id) throw forbidden('Chỉ đề xuất cho xe của mình');
    const request = await prisma.replenishment_request.create({
      data: { part_id: b.part_id, qty: b.qty, note: b.note, to_location_id: await vehicleLocation(vehicle_id), requested_by: p.id },
    });
    return reply.status(201).send(request);
  });

  app.get('/stock/replenishment-requests', { preHandler: requireRole('technician', 'warehouse', 'admin') }, async (req) => {
    const q = z.object({ status: z.enum(['pending', 'approved', 'rejected']).optional() }).parse(req.query);
    const p = req.principal;
    const where: Prisma.replenishment_requestWhereInput = { status: q.status };
    if (p.role === 'technician') {
      if (!p.vehicle_id) return { items: [] };
      where.to_location_id = await vehicleLocation(p.vehicle_id);
    }
    return { items: await prisma.replenishment_request.findMany({ where, orderBy: { created_at: 'desc' } }) };
  });

  // Đặt trạng thái chỉ khi còn pending; hai người duyệt cùng lúc thì một người nhận 409.
  async function decide(tx: Prisma.TransactionClient, id: string, status: 'approved' | 'rejected', decided_by: string) {
    const res = await tx.replenishment_request.updateMany({
      where: { id, status: 'pending' }, data: { status, decided_by, decided_at: new Date() },
    });
    if (res.count === 0) {
      if (!(await tx.replenishment_request.findUnique({ where: { id } }))) throw notFound('Không tìm thấy đề xuất');
      throw conflict('Đề xuất đã được xử lý');
    }
    return tx.replenishment_request.findUniqueOrThrow({ where: { id } });
  }

  app.post('/stock/replenishment-requests/:id/approve', warehouse, async (req) => {
    const { id } = idParams.parse(req.params);
    const central = await prisma.stock_location.findFirst({ where: { kind: 'central' } });
    if (!central) throw conflict('Chưa có kho trung tâm');
    const approved = await prisma.$transaction(async (tx) => {
      const r = await decide(tx, id, 'approved', req.principal.id);
      const movement = await tx.stock_movement.create({
        data: {
          type: 'transfer', part_id: r.part_id, qty: r.qty, from_location_id: central.id, to_location_id: r.to_location_id,
          created_by: req.principal.id, note: `Duyệt đề xuất ${r.id}`,
        },
      });
      await audit(tx, req.principal, 'replenishment.approve', 'replenishment_request', r.id, { movement_id: movement.id });
      return tx.replenishment_request.update({ where: { id }, data: { movement_id: movement.id } });
    });
    await checkLow(approved.part_id, central.id);
    return approved;
  });

  app.post('/stock/replenishment-requests/:id/reject', warehouse, async (req) => {
    const { id } = idParams.parse(req.params);
    const { note } = noteBody.parse(req.body);
    return prisma.$transaction(async (tx) => {
      const r = await decide(tx, id, 'rejected', req.principal.id);
      await audit(tx, req.principal, 'replenishment.reject', 'replenishment_request', r.id, { note: note ?? null });
      return r;
    });
  });
}
