import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import type { rescue_job } from '@prisma/client';
import { requireRole } from '../auth.js';
import { audit } from '../audit.js';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { conflict, notFound } from '../errors.js';
import { LIVE_OFFER, changeStatus, findVisibleJob } from '../jobs.js';
import { idParams, noteBody } from './jobs.js';
import { offerView } from './offers.js';

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

const ACTIVE = ['confirming_team', 'assigned', 'accepted', 'en_route', 'arrived', 'assessing', 'awaiting_service_consent', 'in_progress', 'transporting'] as const;

// shortcut: ETA = đường chim bay ÷ tốc độ cấu hình, chưa tính đường đi/giao thông; khi gắn dịch vụ bản đồ thì thay hàm này.
export function etaFor(job: Pick<rescue_job, 'lat' | 'lng'>, v: { last_lat: number | null; last_lng: number | null }) {
  if (job.lat == null || job.lng == null || v.last_lat == null || v.last_lng == null) return { distance_km: null, eta_minutes: null };
  const distance_km = haversineKm(job.lat, job.lng, v.last_lat, v.last_lng);
  return { distance_km, eta_minutes: Math.ceil((distance_km / env.ETA_SPEED_KMH) * 60) };
}

// Loại xe ngoài ca trực, đang giữ đề xuất, đang có ca, hoặc không có năng lực cho loại xe/động lực của ca.
export async function suggest(job: rescue_job) {
  if (!job.vehicle_kind) return [];
  const vehicles = await prisma.rescue_vehicle.findMany({
    where: {
      active: true, on_duty: true,
      vehicle_capability: { some: { vehicle_kind: job.vehicle_kind, ...(job.power_type === 'unknown' ? {} : { power_type: job.power_type }) } },
      dispatch_offer: { none: { status: { in: LIVE_OFFER } } },
      rescue_job: { none: { status: { in: [...ACTIVE] } } },
    },
  });
  return vehicles
    .map((v) => ({ vehicle: { id: v.id, name: v.name, plate: v.plate }, ...etaFor(job, v) }))
    .sort((a, b) => (a.eta_minutes ?? Infinity) - (b.eta_minutes ?? Infinity) || a.vehicle.plate.localeCompare(b.vehicle.plate));
}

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
    const p = req.principal;
    const job = await findVisibleJob(p, id);
    let vehicle_id = body.vehicle_id;
    let eta = body.eta_minutes;
    if (vehicle_id) {
      const v = await prisma.rescue_vehicle.findFirst({ where: { id: vehicle_id, active: true } });
      if (!v) throw notFound('Không tìm thấy xe đang hoạt động');
      eta ??= etaFor(job, v).eta_minutes ?? undefined;
    } else {
      const best = (await suggest(job))[0];
      if (!best) throw conflict('Không có đội phù hợp');
      vehicle_id = best.vehicle.id;
      eta ??= best.eta_minutes ?? undefined;
    }
    let created: { id: string } | undefined;
    try {
      await changeStatus(p, id, 'awaiting_dispatch_consent', {
        data: job.owner_dispatcher_id || p.role !== 'dispatcher' ? undefined : { owner_dispatcher_id: p.id },
        inTx: async (tx) => {
          created = await tx.dispatch_offer.create({
            data: {
              job_id: id, vehicle_id: vehicle_id!, eta_minutes: eta, inspection_fee: body.inspection_fee,
              undetermined_note: body.undetermined_note, created_by: p.id,
              expires_at: new Date(Date.now() + env.OFFER_TTL_SECONDS * 1000),
            },
          });
        },
      });
    } catch (err) {
      // Chỉ mục duy nhất: đội đang giữ cho đề xuất khác hoặc đang có ca.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw conflict('Đội đang được giữ cho đề xuất khác');
      throw err;
    }
    const offer = await prisma.dispatch_offer.findUniqueOrThrow({ where: { id: created!.id }, include: { rescue_vehicle: true } });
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
