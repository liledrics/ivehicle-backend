import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { actorOf, requireRole } from '../auth.js';
import { audit } from '../audit.js';
import { prisma } from '../db.js';
import { HttpError, conflict } from '../errors.js';
import { changeStatus, findVisibleJob, visibleJobs } from '../jobs.js';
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
    // Điều phối tạo thì tự là người phụ trách ca. Ca do khách tạo được gán người phụ trách ở giai đoạn điều đội.
    const data = {
      ...body, customer_id: owner, location_verified: body.lat !== undefined,
      owner_dispatcher_id: p.role === 'dispatcher' ? p.id : null,
    };
    try {
      const job = await prisma.$transaction(async (tx) => {
        const job = await tx.rescue_job.create({ data });
        await tx.job_event.create({ data: { job_id: job.id, to_status: 'new', ...actorOf(p) } });
        // Nguy cơ tức thời: điều phối phải tiếp quản trước luồng điều đội thông thường.
        if (job.urgency === 'immediate') await tx.job_flag.create({ data: { job_id: job.id, kind: 'immediate', owner_staff_id: job.owner_dispatcher_id } });
        // Khoá trùng làm giao dịch này rollback, nên không sinh việc thứ hai.
        if (key) await tx.idempotency_key.create({ data: { actor_id: p.id, key, request_hash, job_id: job.id } });
        return job;
      });
      publish({ type: 'job.created', job });
      return reply.status(201).send(job);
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
    if (['completed', 'towing_needed', 'cancelled'].includes(before.status)) throw conflict('Việc đã kết thúc, không đổi được vị trí');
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
    const [events, parts, photos] = await Promise.all([
      prisma.job_event.findMany({ where: { job_id: id }, orderBy: { id: 'asc' } }),
      prisma.stock_movement.findMany({ where: { job_id: id, type: 'issue_to_job' }, orderBy: { id: 'asc' } }),
      prisma.job_photo.findMany({ where: { job_id: id }, orderBy: { created_at: 'asc' } }),
    ]);
    return {
      ...job, events, parts,
      photos: photos.map((ph) => ({ id: ph.id, url: storage.downloadUrl(ph.storage_key), created_at: ph.created_at })),
    };
  });

  app.post('/jobs/:id/cancel', { preHandler: requireRole('customer', 'dispatcher', 'admin') }, async (req) => {
    const { id } = idParams.parse(req.params);
    const { note } = noteBody.parse(req.body);
    const { job } = await changeStatus(req.principal, id, 'cancelled', {
      note,
      inTx: (tx, j) => audit(tx, req.principal, 'job.cancel', 'rescue_job', j.id, { note: note ?? null }),
    });
    return job;
  });
}
