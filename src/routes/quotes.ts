import { Prisma } from '@prisma/client';
import type { quote, quote_line } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../auth.js';
import { audit } from '../audit.js';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { conflict, notFound } from '../errors.js';
import { publish } from '../events.js';
import { changeStatus, findVisibleJob } from '../jobs.js';
import { idParams, noteBody } from './jobs.js';

const line = z.object({
  label: z.string().trim().min(1).max(200),
  kind: z.enum(['labor', 'part', 'transport', 'surcharge', 'tax', 'prior', 'waived']),
  amount: z.number().int().min(-2_000_000_000).max(2_000_000_000),
  part_id: z.uuid().optional(),
}).refine((l) => (l.kind === 'waived' ? l.amount <= 0 : l.amount >= 0), { message: 'waived phải ≤ 0, các loại khác ≥ 0' });

const createBody = z.object({
  kind: z.enum(['service', 'transport']),
  destination: z.string().trim().min(1).max(500).optional(),
  note: z.string().max(2000).optional(),
  lines: z.array(line).min(1).max(50),
}).refine((b) => b.kind !== 'transport' || b.destination, { message: 'Vận chuyển phải có destination', path: ['destination'] })
  .refine((b) => b.lines.reduce((s, l) => s + l.amount, 0) >= 0, { message: 'Tổng tiền không được âm', path: ['lines'] });

const view = (q: quote & { quote_line: quote_line[] }) => ({
  id: q.id, job_id: q.job_id, version: q.version, kind: q.kind, status: q.status, destination: q.destination, note: q.note,
  total_amount: q.total_amount, valid_until: q.valid_until,
  lines: q.quote_line.map((l) => ({ label: l.label, kind: l.kind, amount: l.amount, part_id: l.part_id })),
  decided_at: q.decided_at, decision_channel: q.decision_channel, created_at: q.created_at,
});

const stale = () => conflict('Báo giá đã hết hạn, bị thay bằng bản mới hoặc đã được xử lý');
const decider = requireRole('customer', 'dispatcher', 'admin');

export async function quoteRoutes(app: FastifyInstance) {
  app.get('/jobs/:id/quotes', { preHandler: requireRole('customer', 'technician', 'dispatcher', 'admin') }, async (req) => {
    const { id } = idParams.parse(req.params);
    await findVisibleJob(req.principal, id);
    const items = await prisma.quote.findMany({ where: { job_id: id }, include: { quote_line: { orderBy: { id: 'asc' } } }, orderBy: { version: 'desc' } });
    return { items: items.map(view) };
  });

  app.post('/jobs/:id/quotes', { preHandler: requireRole('technician') }, async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const body = createBody.parse(req.body);
    const p = req.principal;
    const job = await findVisibleJob(p, id);
    // Tổng do server cộng, không tin số khách/kỹ thuật viên gửi lên.
    const total_amount = body.lines.reduce((s, l) => s + l.amount, 0);
    let created: string | undefined;
    const make = async (tx: Prisma.TransactionClient) => {
      await tx.quote.updateMany({ where: { job_id: id, status: 'proposed' }, data: { status: 'superseded' } });
      const last = await tx.quote.aggregate({ where: { job_id: id }, _max: { version: true } });
      const q = await tx.quote.create({
        data: {
          job_id: id, version: (last._max.version ?? 0) + 1, kind: body.kind, destination: body.destination, note: body.note,
          total_amount, valid_until: new Date(Date.now() + env.QUOTE_TTL_MINUTES * 60_000), created_by: p.id,
          quote_line: { create: body.lines },
        },
      });
      created = q.id;
    };
    try {
      if (job.status === 'awaiting_service_consent') await prisma.$transaction(make);
      else if (job.status === 'assessing' || job.status === 'in_progress' || job.status === 'awaiting_acceptance') await changeStatus(p, id, 'awaiting_service_consent', { inTx: make });
      else throw conflict('Chỉ gửi báo giá khi đang kiểm tra, đang xử lý, chờ nghiệm thu hoặc đang chờ khách duyệt');
    } catch (err) {
      // Hai báo giá gửi cùng lúc: một bên trùng version hoặc chỉ mục "một báo giá chờ duyệt".
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw conflict('Có báo giá khác vừa được gửi, hãy tải lại');
      throw err;
    }
    const q = await prisma.quote.findUniqueOrThrow({ where: { id: created }, include: { quote_line: { orderBy: { id: 'asc' } } } });
    publish({ type: 'quote.proposed', quote: q, customer_id: job.customer_id });
    return reply.status(201).send(view(q));
  });

  app.post('/quotes/:id/approve', { preHandler: decider }, async (req) => {
    const { id } = idParams.parse(req.params);
    const p = req.principal;
    const q = await prisma.quote.findUnique({ where: { id } });
    if (!q) throw notFound('Không tìm thấy báo giá');
    await findVisibleJob(p, q.job_id);
    const now = new Date();
    const { job } = await changeStatus(p, q.job_id, q.kind === 'transport' ? 'transporting' : 'in_progress', {
      inTx: async (tx) => {
        // Chỉ duyệt được bản đang chờ và còn hạn; bản cũ đã duyệt trước đó nhường chỗ cho bản này.
        const res = await tx.quote.updateMany({
          where: { id, status: 'proposed', valid_until: { gt: now } },
          data: { status: 'approved', decided_at: now, decided_by_kind: p.kind, decided_by_id: p.id, decision_channel: p.kind === 'customer' ? 'app' : 'phone' },
        });
        if (res.count === 0) throw stale();
        await tx.quote.updateMany({ where: { job_id: q.job_id, status: 'approved', id: { not: id } }, data: { status: 'superseded' } });
        if (p.kind === 'staff') await audit(tx, p, 'quote.approve_on_behalf', 'quote', id, { job_id: q.job_id, version: q.version, total_amount: q.total_amount });
      },
    });
    return job;
  });

  app.post('/quotes/:id/reject', { preHandler: decider }, async (req) => {
    const { id } = idParams.parse(req.params);
    const { note } = noteBody.parse(req.body);
    const p = req.principal;
    const q = await prisma.quote.findUnique({ where: { id } });
    if (!q) throw notFound('Không tìm thấy báo giá');
    const job = await findVisibleJob(p, q.job_id);
    return prisma.$transaction(async (tx) => {
      const res = await tx.quote.updateMany({
        where: { id, status: 'proposed' },
        data: { status: 'rejected', decided_at: new Date(), decided_by_kind: p.kind, decided_by_id: p.id, decision_channel: p.kind === 'customer' ? 'app' : 'phone', reject_note: note },
      });
      if (res.count === 0) throw stale();
      // Việc dừng ở awaiting_service_consent; điều phối nhận cờ để thống nhất bước tiếp theo với khách.
      await tx.job_flag.createMany({ data: [{ job_id: q.job_id, kind: 'dispute', owner_staff_id: job.owner_dispatcher_id }], skipDuplicates: true });
      if (p.kind === 'staff') await audit(tx, p, 'quote.reject_on_behalf', 'quote', id, { job_id: q.job_id, version: q.version });
      return view(await tx.quote.findUniqueOrThrow({ where: { id }, include: { quote_line: { orderBy: { id: 'asc' } } } }));
    });
  });
}
