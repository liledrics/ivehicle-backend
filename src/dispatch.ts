import { Prisma } from '@prisma/client';
import type { rescue_job } from '@prisma/client';
import { SYSTEM, type Actor } from './auth.js';
import { prisma } from './db.js';
import { env } from './env.js';
import { HttpError, conflict, notFound } from './errors.js';
import { LIVE_OFFER, changeStatus } from './jobs.js';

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

// Loại xe ngoài ca trực, đang giữ đề xuất, đang có ca, không có năng lực cho loại xe/động lực của ca,
// và đội đã từ chối hoặc không phản hồi (sau khi khách đồng ý) chính ca này.
export async function suggest(job: rescue_job) {
  if (!job.vehicle_kind) return [];
  const vehicles = await prisma.rescue_vehicle.findMany({
    where: {
      active: true, on_duty: true,
      vehicle_capability: { some: { vehicle_kind: job.vehicle_kind, ...(job.power_type === 'unknown' ? {} : { power_type: job.power_type }) } },
      dispatch_offer: {
        none: {
          OR: [
            { status: { in: LIVE_OFFER } },
            { job_id: job.id, status: 'declined' },
            { job_id: job.id, status: 'expired', consented_by_id: { not: null } },
          ],
        },
      },
      rescue_job: { none: { status: { in: [...ACTIVE] } } },
    },
  });
  return vehicles
    .map((v) => ({ vehicle: { id: v.id, name: v.name, plate: v.plate }, ...etaFor(job, v) }))
    .sort((a, b) => (a.eta_minutes ?? Infinity) - (b.eta_minutes ?? Infinity) || a.vehicle.plate.localeCompare(b.vehicle.plate));
}

export type OfferInput = { vehicle_id?: string; eta_minutes?: number; inspection_fee?: number; undetermined_note?: string };

// Giữ đội cho khách trong OFFER_TTL_SECONDS và đưa việc sang awaiting_dispatch_consent. Bỏ vehicle_id thì lấy gợi ý đầu tiên.
export async function createOffer(p: Actor, job: rescue_job, body: OfferInput = {}) {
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
    await changeStatus(p, job.id, 'awaiting_dispatch_consent', {
      data: job.owner_dispatcher_id || p.role !== 'dispatcher' ? undefined : { owner_dispatcher_id: p.id },
      inTx: async (tx) => {
        created = await tx.dispatch_offer.create({
          data: {
            job_id: job.id, vehicle_id: vehicle_id!, eta_minutes: eta, inspection_fee: body.inspection_fee,
            undetermined_note: body.undetermined_note, created_by: p.kind === 'staff' ? p.id : null,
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
  return created!;
}

// Hệ thống tự đề xuất đội tốt nhất cho khách. Đội bị chiếm giữa chừng thì thử đội kế tiếp; không có đội thì để nguyên (cờ no_team do bộ quét lo).
export async function autoPropose(jobId: string) {
  const job = await prisma.rescue_job.findUnique({ where: { id: jobId } });
  if (!job || (job.status !== 'new' && job.status !== 'matching')) return null;
  for (const c of await suggest(job)) {
    try {
      return await createOffer(SYSTEM, job, { vehicle_id: c.vehicle.id, eta_minutes: c.eta_minutes ?? undefined });
    } catch (err) {
      if (!(err instanceof HttpError && err.status === 409)) throw err;
    }
  }
  return null;
}
