import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../auth.js';
import { prisma } from '../db.js';
import { notFound } from '../errors.js';
import { changeStatus, findVisibleJob } from '../jobs.js';
import { idParams } from './jobs.js';

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

export async function dispatchRoutes(app: FastifyInstance) {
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
