import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { actorOf, requireRole } from '../auth.js';
import { prisma, type Tx } from '../db.js';
import { HttpError, forbidden } from '../errors.js';
import { changeStatus, findVisibleJob } from '../jobs.js';
import { storage } from '../storage.js';
import { publish } from '../events.js';
import { idParams, noteBody } from './jobs.js';

const tech = { preHandler: requireRole('technician') };

export async function fieldRoutes(app: FastifyInstance) {
  app.post('/jobs/:id/accept', tech, async (req) => {
    const { id } = idParams.parse(req.params);
    // Nhận ca khi đang confirming_team cũng là xác nhận đề xuất.
    const inTx = (tx: Tx) => tx.dispatch_offer.updateMany({ where: { job_id: id, status: 'accepted_by_customer' }, data: { status: 'team_confirmed' } });
    return (await changeStatus(req.principal, id, 'accepted', { inTx })).job;
  });

  app.post('/jobs/:id/reject', tech, async (req) => {
    const { id } = idParams.parse(req.params);
    const { note } = noteBody.parse(req.body);
    return (await changeStatus(req.principal, id, 'new', { note, data: { assigned_vehicle_id: null } })).job;
  });

  app.post('/jobs/:id/status', tech, async (req) => {
    const { id } = idParams.parse(req.params);
    const body = z.object({
      status: z.enum(['en_route', 'arrived', 'assessing', 'towing_needed']),
      note: z.string().max(2000).optional(),
    }).parse(req.body);
    return (await changeStatus(req.principal, id, body.status, { note: body.note })).job;
  });

  app.post('/jobs/:id/result', tech, async (req) => {
    const { id } = idParams.parse(req.params);
    const body = z.object({
      outcome: z.enum(['fixed_onsite', 'temp_support', 'towed']),
      note: z.string().trim().min(1).max(2000).optional(),
    }).refine((b) => b.outcome === 'fixed_onsite' || b.note, { message: 'Hỗ trợ tạm thời và vận chuyển phải ghi note (giới hạn còn lại, nơi giao, người nhận)', path: ['note'] })
      .parse(req.body);
    const job = await findVisibleJob(req.principal, id);
    // Kết quả phải khớp nhánh đã được khách duyệt: vận chuyển → towed, sửa tại chỗ → fixed_onsite/temp_support.
    if (job.status === 'transporting' && body.outcome !== 'towed') throw new HttpError(400, 'validation_error', 'Đang vận chuyển: kết quả phải là towed');
    if (job.status === 'in_progress' && body.outcome === 'towed') throw new HttpError(400, 'validation_error', 'Chưa duyệt vận chuyển: không báo towed');
    await changeStatus(req.principal, id, 'awaiting_acceptance', {
      note: body.note, data: { outcome: body.outcome, result_note: body.note },
      inTx: async (tx) => {
        const quote = await tx.quote.findFirst({ where: { job_id: id, status: 'approved' }, orderBy: { version: 'desc' } });
        const due = quote?.total_amount ?? 0;
        await tx.rescue_job.update({ where: { id }, data: { amount_due: due, payment_status: due > 0 ? 'pending' : 'not_due' } });
      },
    });
    return prisma.rescue_job.findUniqueOrThrow({ where: { id } });
  });

  app.put('/vehicles/:id/location', tech, async (req) => {
    const { id } = idParams.parse(req.params);
    const body = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).parse(req.body);
    if (req.principal.vehicle_id !== id) throw forbidden('Chỉ cập nhật được vị trí xe của mình');
    const vehicle = await prisma.rescue_vehicle.update({
      where: { id },
      data: { last_lat: body.lat, last_lng: body.lng, last_seen_at: new Date() },
    });
    // Khách có việc đang được xe này phục vụ cũng nhận vị trí xe.
    const active = await prisma.rescue_job.findMany({
      where: { assigned_vehicle_id: id, status: { in: ['accepted', 'en_route', 'arrived', 'assessing', 'awaiting_service_consent', 'in_progress', 'transporting'] } },
      select: { customer_id: true },
    });
    const { last_lat, last_lng, last_seen_at } = vehicle;
    publish({ type: 'vehicle.location_updated', vehicle: { id, last_lat, last_lng, last_seen_at }, customer_ids: active.map((j) => j.customer_id) });
    return vehicle;
  });

  app.post('/jobs/:id/photos', { preHandler: requireRole('customer', 'technician') }, async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const { content_type } = z.object({ content_type: z.enum(['image/jpeg', 'image/png', 'image/heic']) }).parse(req.body);
    await findVisibleJob(req.principal, id);
    const photo_id = crypto.randomUUID();
    const key = `jobs/${id}/${photo_id}.${content_type.split('/')[1]}`;
    await prisma.job_photo.create({ data: { id: photo_id, job_id: id, storage_key: key, ...actorOf(req.principal) } });
    const { url, expires_at } = storage.uploadUrl(key, content_type);
    return reply.status(201).send({ photo_id, upload_url: url, expires_at });
  });
}
