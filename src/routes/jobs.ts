import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { actorOf, requireRole } from '../auth.js';
import { audit } from '../audit.js';
import { prisma } from '../db.js';
import { HttpError } from '../errors.js';
import { changeStatus, findVisibleJob, visibleJobs } from '../jobs.js';
import { storage } from '../storage.js';
import { publish } from '../events.js';

export const idParams = z.object({ id: z.uuid() });
export const noteBody = z.object({ note: z.string().max(2000).optional() }).optional().default({});
export const page = {
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
};
export const jobStatus = z.enum(['new', 'assigned', 'accepted', 'en_route', 'arrived', 'in_progress', 'completed', 'towing_needed', 'cancelled']);

const createBody = z.object({
  customer_id: z.uuid().optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  address: z.string().max(500).optional(),
  description: z.string().trim().min(1).max(2000),
  vehicle_make: z.string().trim().max(100).optional(),
  vehicle_model: z.string().trim().max(100).optional(),
  vehicle_plate: z.string().trim().max(20).optional(),
});

export async function jobRoutes(app: FastifyInstance) {
  app.post('/jobs', { preHandler: requireRole('customer', 'dispatcher', 'admin') }, async (req, reply) => {
    const { customer_id, ...body } = createBody.parse(req.body);
    const p = req.principal;
    const owner = p.kind === 'customer' ? p.id : customer_id;
    if (!owner) throw new HttpError(400, 'validation_error', 'Điều phối tạo việc phải gửi customer_id');
    const job = await prisma.$transaction(async (tx) => {
      const job = await tx.rescue_job.create({ data: { ...body, customer_id: owner } });
      await tx.job_event.create({ data: { job_id: job.id, to_status: 'new', ...actorOf(p) } });
      return job;
    });
    publish({ type: 'job.created', job });
    return reply.status(201).send(job);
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
