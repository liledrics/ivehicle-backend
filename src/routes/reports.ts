import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../auth.js';
import { prisma } from '../db.js';

// Công thức: docs/KPI.md.
export async function reportRoutes(app: FastifyInstance) {
  app.get('/reports/kpis', { preHandler: requireRole('admin', 'dispatcher') }, async (req) => {
    const q = z.object({
      from: z.iso.datetime({ offset: true }).optional(),
      to: z.iso.datetime({ offset: true }).optional(),
    }).parse(req.query);
    const from = q.from ? new Date(q.from) : null;
    const to = q.to ? new Date(q.to) : null;
    const [row] = await prisma.$queryRaw<{
      total_jobs: number; avg_response_minutes: number | null; onsite_resolution_rate: number | null; parts_fulfillment_rate: number | null;
    }[]>`
      WITH jobs AS (
        SELECT * FROM rescue_job
        WHERE created_at >= coalesce(${from}::timestamptz, '-infinity') AND created_at < coalesce(${to}::timestamptz, 'infinity')
      ), first_assign AS (
        SELECT j.created_at, min(e.created_at) AS assigned_at
        FROM jobs j JOIN job_event e ON e.job_id = j.id AND e.to_status IN ('assigned', 'accepted')
        GROUP BY j.id, j.created_at
      ), requests AS (
        SELECT status FROM replenishment_request
        WHERE created_at >= coalesce(${from}::timestamptz, '-infinity') AND created_at < coalesce(${to}::timestamptz, 'infinity')
      )
      SELECT
        (SELECT count(*) FROM jobs)::int AS total_jobs,
        (SELECT avg(extract(epoch FROM assigned_at - created_at)) / 60 FROM first_assign)::float8 AS avg_response_minutes,
        (SELECT count(*) FILTER (WHERE status = 'completed' AND outcome IS DISTINCT FROM 'towed')::float8
                / nullif(count(*) FILTER (WHERE status IN ('completed', 'towing_needed')), 0) FROM jobs) AS onsite_resolution_rate,
        (SELECT count(*) FILTER (WHERE status = 'approved')::float8
                / nullif(count(*) FILTER (WHERE status IN ('approved', 'rejected')), 0) FROM requests) AS parts_fulfillment_rate`;
    return {
      from: q.from ?? null, to: q.to ?? null, ...row,
      notes: [
        'parts_fulfillment_rate là tỷ lệ đề xuất bổ sung được duyệt, không phải tỷ lệ việc có đủ phụ tùng: hệ thống chưa ghi lại lần thiếu phụ tùng tại hiện trường.',
      ],
    };
  });
}
