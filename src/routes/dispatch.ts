import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../auth.js';
import { audit } from '../audit.js';
import { prisma } from '../db.js';
import { createOffer, suggest } from '../dispatch.js';
import { conflict, notFound } from '../errors.js';
import { haversineKm } from '../dispatch.js';
export { haversineKm };
import { LIVE_OFFER, changeStatus, findVisibleJob } from '../jobs.js';
import { idParams, noteBody } from './jobs.js';
import { offerView } from './offers.js';

const offerBody = z.object({
  vehicle_id: z.uuid().optional(),
  eta_minutes: z.number().int().min(0).optional(),
  inspection_fee: z.number().int().min(0).optional(),
  undetermined_note: z.string().trim().max(500).optional(),
}).optional().default({});

const dispatcher = { preHandler: requireRole('dispatcher', 'admin') };

export async function dispatchRoutes(app: FastifyInstance) {
  app.get('/jobs/:id/suggestions', dispatcher, async (req) => {
    const { id } = idParams.parse(req.params);
    return { items: await suggest(await findVisibleJob(req.principal, id)) };
  });

  app.post('/jobs/:id/offers', dispatcher, async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const body = offerBody.parse(req.body);
    const created = await createOffer(req.principal, await findVisibleJob(req.principal, id), body);
    const offer = await prisma.dispatch_offer.findUniqueOrThrow({ where: { id: created.id }, include: { rescue_vehicle: true } });
    return reply.status(201).send(offerView(offer));
  });

  app.post('/jobs/:id/reassign', dispatcher, async (req) => {
    const { id } = idParams.parse(req.params);
    const { note } = noteBody.parse(req.body);
    const { job } = await changeStatus(req.principal, id, 'matching', {
      note, data: { assigned_vehicle_id: null },
      inTx: (tx) => tx.dispatch_offer.updateMany({ where: { job_id: id, status: { in: LIVE_OFFER } }, data: { status: 'superseded' } }),
    });
    return job;
  });

  const reason = z.object({ note: z.string().trim().min(1).max(2000) });

  app.post('/jobs/:id/unfulfilled', dispatcher, async (req) => {
    const { id } = idParams.parse(req.params);
    const { note } = reason.parse(req.body);
    const { job } = await changeStatus(req.principal, id, 'unfulfilled', {
      note, data: { outcome: 'unfulfilled' },
      inTx: (tx, j) => audit(tx, req.principal, 'job.unfulfilled', 'rescue_job', j.id, { note }),
    });
    return job;
  });

  app.post('/jobs/:id/payment-issue', dispatcher, async (req) => {
    const { id } = idParams.parse(req.params);
    const { note } = reason.parse(req.body);
    const job = await findVisibleJob(req.principal, id);
    if (job.status !== 'awaiting_acceptance' && job.status !== 'completed') throw conflict('Chỉ đối soát tiền khi chờ nghiệm thu hoặc đã hoàn tất');
    return prisma.$transaction(async (tx) => {
      await audit(tx, req.principal, 'payment.reconcile', 'rescue_job', id, { note });
      return tx.rescue_job.update({ where: { id }, data: { payment_status: 'reconciling' } });
    });
  });

  app.get('/flags', dispatcher, async () => ({
    items: await prisma.job_flag.findMany({ where: { closed_at: null }, orderBy: { opened_at: 'asc' } }),
  }));

  app.post('/flags/:id/close', dispatcher, async (req) => {
    const { id } = idParams.parse(req.params);
    const flag = await prisma.job_flag.findUnique({ where: { id } });
    if (!flag) throw notFound('Không tìm thấy cờ');
    if (flag.closed_at) throw conflict('Cờ đã đóng');
    return prisma.job_flag.update({ where: { id }, data: { closed_at: new Date() } });
  });

  app.post('/jobs/:id/assign', { preHandler: requireRole('dispatcher', 'admin') }, async (req) => {
    const { id } = idParams.parse(req.params);
    const { vehicle_id } = z.object({ vehicle_id: z.uuid() }).parse(req.body);
    const vehicle = await prisma.rescue_vehicle.findFirst({ where: { id: vehicle_id, active: true } });
    if (!vehicle) throw notFound('Không tìm thấy xe đang hoạt động');
    const { job } = await changeStatus(req.principal, id, 'assigned', { data: { assigned_vehicle_id: vehicle_id } });
    return job;
  });

  app.get('/vehicles', { preHandler: requireRole('dispatcher', 'admin') }, async (req) => {
    const { near_job } = z.object({ near_job: z.uuid().optional() }).parse(req.query);
    const vehicles = await prisma.rescue_vehicle.findMany({ where: { active: true }, orderBy: { plate: 'asc' } });
    if (!near_job) return { items: vehicles };
    const job = await findVisibleJob(req.principal, near_job);
    // shortcut: tính khoảng cách trong JS trên toàn đội xe; đội xe lớn (hàng nghìn) thì chuyển sang PostGIS.
    const items = vehicles
      .map((v) => ({
        ...v,
        distance_km: job.lat == null || job.lng == null || v.last_lat == null || v.last_lng == null ? null : haversineKm(job.lat, job.lng, v.last_lat, v.last_lng),
      }))
      .sort((a, b) => (a.distance_km ?? Infinity) - (b.distance_km ?? Infinity));
    return { items };
  });
}
