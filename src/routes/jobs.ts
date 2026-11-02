import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { actorOf, requireRole } from '../auth.js';
import { audit } from '../audit.js';
import { prisma } from '../db.js';
import { HttpError, conflict } from '../errors.js';
import { autoPropose } from '../dispatch.js';
import { changeStatus, findVisibleJob, pickDispatcher, visibleJobs } from '../jobs.js';
import { phone as phoneSchema } from './auth.js';
import { storage } from '../storage.js';
import { publish } from '../events.js';

export const idParams = z.object({ id: z.uuid() });
export const noteBody = z.object({ note: z.string().max(2000).optional() }).optional().default({});
export const page = {
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
};
export const jobStatus = z.enum([
  'new', 'matching', 'awaiting_dispatch_consent', 'confirming_team', 'assigned', 'accepted', 'en_route', 'arrived', 'assessing',
  'awaiting_service_consent', 'in_progress', 'transporting', 'completed', 'towing_needed', 'cancelled',
]);

const latlng = {
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  address: z.string().trim().min(1).max(500).optional(),
};
// Cần cả lat và lng, hoặc địa chỉ/điểm mốc. Khách không có GPS vẫn gửi được.
const hasLocation = (b: { lat?: number; lng?: number; address?: string }) =>
  (b.lat === undefined) === (b.lng === undefined) && (b.lat !== undefined || b.address !== undefined);
const locationRule = [hasLocation, { message: 'Cần lat và lng cùng lúc, hoặc address' }] as const;

const createBody = z.object({
  customer_id: z.uuid().optional(),
  ...latlng,
  vehicle_kind: z.enum(['motorbike', 'car']),
  power_type: z.enum(['petrol', 'diesel', 'electric', 'unknown']).optional(),
  symptom: z.enum(['no_start', 'flat_tire', 'stalled', 'cannot_move', 'accident', 'unknown']).optional(),
  urgency: z.enum(['normal', 'priority', 'immediate']).optional(),
  description: z.string().trim().min(1).max(2000).optional(),
  vehicle_make: z.string().trim().max(100).optional(),
  vehicle_model: z.string().trim().max(100).optional(),
  vehicle_plate: z.string().trim().max(20).optional(),
}).refine(...locationRule);

const locationBody = z.object(latlng).refine(...locationRule);

export async function jobRoutes(app: FastifyInstance) {
  app.post('/jobs', { preHandler: requireRole('customer', 'dispatcher', 'admin') }, async (req, reply) => {
    const input = createBody.parse(req.body);
    const { customer_id, ...body } = input;
    const p = req.principal;
    const owner = p.kind === 'customer' ? p.id : customer_id;
    if (!owner) throw new HttpError(400, 'validation_error', 'Điều phối tạo việc phải gửi customer_id');
    const key = z.string().min(1).max(100).optional().parse(req.headers['idempotency-key']);
    const request_hash = createHash('sha256').update(JSON.stringify([owner, body])).digest('hex');
    const replay = async () => {
      const prev = await prisma.idempotency_key.findUniqueOrThrow({ where: { actor_id_key: { actor_id: p.id, key: key! } } });
      if (prev.request_hash !== request_hash) throw conflict('Idempotency-Key đã dùng cho nội dung khác');
      return prisma.rescue_job.findUniqueOrThrow({ where: { id: prev.job_id } });
    };
    // Điều phối tạo thì tự là người phụ trách ca; ca khác được chia cho điều phối đang ít việc nhất.
    const data = {
      ...body, customer_id: owner, location_verified: body.lat !== undefined,
      owner_dispatcher_id: p.role === 'dispatcher' ? p.id : null as string | null,
    };
    try {
      const job = await prisma.$transaction(async (tx) => {
        // Mọi ca có người phụ trách ngay khi tiếp nhận; chưa có điều phối nào thì bộ quét gán sau.
        const job = await tx.rescue_job.create({ data: { ...data, owner_dispatcher_id: data.owner_dispatcher_id ?? await pickDispatcher(tx) } });
        await tx.job_event.create({ data: { job_id: job.id, to_status: 'new', ...actorOf(p) } });
        // Nguy cơ tức thời: điều phối phải tiếp quản trước luồng điều đội thông thường.
        if (job.urgency === 'immediate') await tx.job_flag.create({ data: { job_id: job.id, kind: 'immediate', owner_staff_id: job.owner_dispatcher_id } });
        // Khoá trùng làm giao dịch này rollback, nên không sinh việc thứ hai.
        if (key) await tx.idempotency_key.create({ data: { actor_id: p.id, key, request_hash, job_id: job.id } });
        return job;
      });
      publish({ type: 'job.created', job });
      // Nguy cơ tức thời do điều phối tiếp quản, không tự điều đội. Ca khác được đề xuất đội ngay; lỗi tự đề xuất không làm hỏng việc tạo ca.
      if (job.urgency !== 'immediate') await autoPropose(job.id).catch((e: Error) => req.log.error({ errName: e.name }, 'auto propose failed'));
      return reply.status(201).send(await prisma.rescue_job.findUniqueOrThrow({ where: { id: job.id } }));
    } catch (err) {
      if (key && err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return reply.status(201).send(await replay());
      throw err;
    }
  });

  app.post('/customers', { preHandler: requireRole('dispatcher', 'admin') }, async (req) => {
    const body = z.object({ phone: phoneSchema, full_name: z.string().trim().min(1).max(200).optional() }).parse(req.body);
    return prisma.customer.upsert({ where: { phone: body.phone }, create: body, update: {} });
  });

  app.patch('/jobs/:id/location', { preHandler: requireRole('customer', 'dispatcher', 'admin') }, async (req) => {
    const { id } = idParams.parse(req.params);
    const body = locationBody.parse(req.body);
    const before = await findVisibleJob(req.principal, id);
    if (['completed', 'towing_needed', 'cancelled', 'unfulfilled'].includes(before.status)) throw conflict('Việc đã kết thúc, không đổi được vị trí');
    // Chỉ có địa chỉ: toạ độ cũ không còn đúng nên xoá, và chờ điều phối xác minh.
    return prisma.rescue_job.update({
      where: { id },
      data: {
        lat: body.lat ?? null, lng: body.lng ?? null, address: body.address ?? before.address,
        location_verified: body.lat !== undefined, updated_at: new Date(),
      },
    });
  });

  app.get('/jobs', { preHandler: requireRole('customer', 'technician', 'dispatcher', 'admin') }, async (req) => {
    const q = z.object({ status: jobStatus.optional(), ...page }).parse(req.query);
    const where = { AND: [visibleJobs(req.principal), q.status ? { status: q.status } : {}] };
    const [items, total] = await Promise.all([
      prisma.rescue_job.findMany({ where, orderBy: { created_at: 'desc' }, take: q.limit, skip: q.offset }),
      prisma.rescue_job.count({ where }),
    ]);
    return { items, total };
  });

  app.get('/jobs/:id', { preHandler: requireRole('customer', 'technician', 'dispatcher', 'admin') }, async (req) => {
    const { id } = idParams.parse(req.params);
    const job = await findVisibleJob(req.principal, id);
    const [events, parts, photos, payments] = await Promise.all([
      prisma.job_event.findMany({ where: { job_id: id }, orderBy: { id: 'asc' } }),
      prisma.stock_movement.findMany({ where: { job_id: id, type: 'issue_to_job' }, orderBy: { id: 'asc' } }),
      prisma.job_photo.findMany({ where: { job_id: id }, orderBy: { created_at: 'asc' } }),
      prisma.payment_record.findMany({ where: { job_id: id }, orderBy: { created_at: 'asc' }, select: { id: true, job_id: true, amount: true, method: true, external_ref: true, created_at: true } }),
    ]);
    return {
      ...job, events, parts, payments,
      photos: photos.map((ph) => ({ id: ph.id, url: storage.downloadUrl(ph.storage_key), created_at: ph.created_at })),
    };
  });

  app.post('/jobs/:id/acceptance', { preHandler: requireRole('customer', 'dispatcher', 'admin') }, async (req) => {
    const { id } = idParams.parse(req.params);
    const p = req.principal;
    const body = z.object({ decision: z.enum(['accept', 'need_help']), note: z.string().trim().min(1).max(2000).optional() })
      .refine((b) => p.kind === 'customer' || b.note, { message: 'Điều phối ghi thay khách phải có note (căn cứ)', path: ['note'] })
      .parse(req.body);
    if (body.decision === 'accept') {
      const { job } = await changeStatus(p, id, 'completed', {
        note: body.note, data: { accepted_at: new Date(), accepted_by_kind: p.kind, accepted_by_id: p.id },
        inTx: (tx, j) => audit(tx, p, p.kind === 'staff' ? 'acceptance.accept_on_behalf' : 'acceptance.accept', 'rescue_job', j.id, { note: body.note ?? null }),
      });
      return job;
    }
    const job = await findVisibleJob(p, id);
    if (job.status !== 'awaiting_acceptance') throw conflict('Chỉ phản ánh khi việc đang chờ nghiệm thu');
    // Việc giữ nguyên chờ nghiệm thu; điều phối nhận cờ để thống nhất xử lý lại.
    await prisma.$transaction(async (tx) => {
      await tx.job_flag.createMany({ data: [{ job_id: id, kind: 'dispute', owner_staff_id: job.owner_dispatcher_id }], skipDuplicates: true });
      await audit(tx, p, 'acceptance.need_help', 'rescue_job', id, { note: body.note ?? null });
    });
    return job;
  });

  app.post('/jobs/:id/payments', { preHandler: requireRole('technician', 'dispatcher', 'admin') }, async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const body = z.object({ amount: z.number().int().min(1).max(2_000_000_000), method: z.enum(['cash', 'transfer']), external_ref: z.string().trim().min(1).max(100) }).parse(req.body);
    const p = req.principal;
    const job = await findVisibleJob(p, id);
    if (job.status !== 'awaiting_acceptance' && job.status !== 'completed') throw conflict('Chỉ ghi nhận tiền khi chờ nghiệm thu hoặc đã hoàn tất');
    try {
      const rec = await prisma.$transaction(async (tx) => {
        const rec = await tx.payment_record.create({ data: { job_id: id, ...body, recorded_by: p.id } });
        const { _sum } = await tx.payment_record.aggregate({ where: { job_id: id }, _sum: { amount: true } });
        const paid = _sum.amount ?? 0;
        const due = job.amount_due ?? 0;
        // Thu đủ → paid; thu thừa → đối soát; chưa đủ → vẫn pending.
        const payment_status = paid > due ? 'reconciling' : paid === due ? 'paid' : 'pending';
        await tx.rescue_job.update({ where: { id }, data: { amount_paid: paid, payment_status } });
        return rec;
      });
      return reply.status(201).send(rec);
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      const prev = await prisma.payment_record.findUniqueOrThrow({ where: { job_id_external_ref: { job_id: id, external_ref: body.external_ref } } });
      if (prev.amount !== body.amount || prev.method !== body.method) throw conflict('external_ref đã dùng cho giao dịch khác');
      return prev;
    }
  });

  app.post('/jobs/:id/cancel', { preHandler: requireRole('customer', 'dispatcher', 'admin') }, async (req) => {
    const { id } = idParams.parse(req.params);
    const { note } = noteBody.parse(req.body);
    const { job } = await changeStatus(req.principal, id, 'cancelled', {
      note, data: { outcome: 'cancelled' },
      inTx: (tx, j) => audit(tx, req.principal, 'job.cancel', 'rescue_job', j.id, { note: note ?? null }),
    });
    return job;
  });
}
