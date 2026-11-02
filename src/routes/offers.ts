import type { dispatch_offer, rescue_vehicle } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { requireRole } from '../auth.js';
import { audit } from '../audit.js';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { autoPropose } from '../dispatch.js';
import { conflict, notFound } from '../errors.js';
import { LIVE_OFFER, changeStatus, findVisibleJob } from '../jobs.js';
import { idParams, noteBody } from './jobs.js';

export const offerView = (o: dispatch_offer & { rescue_vehicle: rescue_vehicle }) => ({
  id: o.id, job_id: o.job_id, status: o.status,
  vehicle: { id: o.rescue_vehicle.id, name: o.rescue_vehicle.name, plate: o.rescue_vehicle.plate },
  eta_minutes: o.eta_minutes, inspection_fee: o.inspection_fee, undetermined_note: o.undetermined_note,
  expires_at: o.expires_at, team_expires_at: o.team_expires_at, created_at: o.created_at,
});

const gone = () => conflict('Đề xuất đã hết hạn hoặc đã được xử lý');

// Đề xuất trả 404 nếu việc của nó nằm ngoài phạm vi người gọi (khách khác, kỹ thuật viên xe khác).
async function loadOffer(id: string) {
  const offer = await prisma.dispatch_offer.findUnique({ where: { id } });
  if (!offer) throw notFound('Không tìm thấy đề xuất');
  return offer;
}

export async function offerRoutes(app: FastifyInstance) {
  app.get('/jobs/:id/offer', { preHandler: requireRole('customer', 'technician', 'dispatcher', 'admin') }, async (req) => {
    const { id } = idParams.parse(req.params);
    await findVisibleJob(req.principal, id);
    const offer = await prisma.dispatch_offer.findFirst({ where: { job_id: id, status: { in: LIVE_OFFER } }, include: { rescue_vehicle: true } });
    if (!offer) throw notFound('Việc không có đề xuất còn hiệu lực');
    return offerView(offer);
  });

  app.post('/offers/:id/consent', { preHandler: requireRole('customer', 'dispatcher', 'admin') }, async (req) => {
    const { id } = idParams.parse(req.params);
    const p = req.principal;
    const offer = await loadOffer(id);
    await findVisibleJob(p, offer.job_id);
    const now = new Date();
    const { job } = await changeStatus(p, offer.job_id, 'confirming_team', {
      data: { assigned_vehicle_id: offer.vehicle_id },
      inTx: async (tx) => {
        // Cập nhật có điều kiện: đề xuất hết hạn hoặc vừa bị xử lý thì rollback cả việc.
        const res = await tx.dispatch_offer.updateMany({
          where: { id, status: 'proposed', expires_at: { gt: now } },
          data: {
            status: 'accepted_by_customer', team_expires_at: new Date(now.getTime() + env.TEAM_TTL_SECONDS * 1000),
            consented_by_kind: p.kind, consented_by_id: p.id, consent_channel: p.kind === 'customer' ? 'app' : 'phone',
          },
        });
        if (res.count === 0) throw gone();
        if (p.kind === 'staff') await audit(tx, p, 'offer.consent_on_behalf', 'dispatch_offer', id, { job_id: offer.job_id });
      },
    });
    return job;
  });

  const tech = { preHandler: requireRole('technician') };

  app.post('/offers/:id/confirm', tech, async (req) => {
    const { id } = idParams.parse(req.params);
    const offer = await loadOffer(id);
    if (offer.vehicle_id !== req.principal.vehicle_id) throw notFound('Không tìm thấy đề xuất');
    const now = new Date();
    const { job } = await changeStatus(req.principal, offer.job_id, 'accepted', {
      inTx: async (tx) => {
        const res = await tx.dispatch_offer.updateMany({
          where: { id, status: 'accepted_by_customer', team_expires_at: { gt: now } }, data: { status: 'team_confirmed' },
        });
        if (res.count === 0) throw gone();
      },
    });
    return job;
  });

  app.post('/offers/:id/decline', tech, async (req) => {
    const { id } = idParams.parse(req.params);
    const { note } = noteBody.parse(req.body);
    const offer = await loadOffer(id);
    if (offer.vehicle_id !== req.principal.vehicle_id) throw notFound('Không tìm thấy đề xuất');
    const { job } = await changeStatus(req.principal, offer.job_id, 'matching', {
      note, data: { assigned_vehicle_id: null },
      inTx: async (tx) => {
        const res = await tx.dispatch_offer.updateMany({ where: { id, status: 'accepted_by_customer' }, data: { status: 'declined' } });
        if (res.count === 0) throw gone();
      },
    });
    // Đội từ chối: thử đội kế tiếp ngay, khách không phải chờ điều phối.
    await autoPropose(offer.job_id).catch((e: Error) => req.log.error({ errName: e.name }, 'auto propose failed'));
    return job;
  });
}
