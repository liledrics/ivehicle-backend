import type { Prisma, job_status, offer_status, rescue_job } from '@prisma/client';
import { actorOf, type Actor, type Principal } from './auth.js';
import { prisma, type Tx } from './db.js';
import { HttpError, notFound } from './errors.js';
import { assertTransition } from './jobStatus.js';
import { publish } from './events.js';

// Phạm vi việc mỗi người được thấy. Ngoài phạm vi trả 404, không để lộ việc đó có tồn tại.
export function visibleJobs(p: Actor): Prisma.rescue_jobWhereInput {
  if (p.kind === 'system') return {};
  if (p.role === 'customer') return { customer_id: p.id };
  if (p.role === 'technician') return p.vehicle_id ? { assigned_vehicle_id: p.vehicle_id } : { id: { in: [] } };
  return {};
}

export async function findVisibleJob(p: Principal, id: string) {
  const job = await prisma.rescue_job.findFirst({ where: { AND: [{ id }, visibleJobs(p)] } });
  if (!job) throw notFound('Không tìm thấy việc');
  return job;
}

export const LIVE_OFFER: offer_status[] = ['proposed', 'accepted_by_customer'];

// Người phụ trách mỗi ca: điều phối đang có ít ca chưa kết thúc nhất (chưa có lịch trực nên chưa lọc theo ca).
export async function pickDispatcher(tx: Tx): Promise<string | null> {
  const [row] = await tx.$queryRaw<{ id: string }[]>`
    SELECT s.id FROM staff s
    LEFT JOIN rescue_job j ON j.owner_dispatcher_id = s.id AND j.status NOT IN ('completed', 'towing_needed', 'cancelled', 'unfulfilled')
    WHERE s.role = 'dispatcher' AND s.locked_at IS NULL
    GROUP BY s.id ORDER BY count(j.id), s.created_at LIMIT 1`;
  return row?.id ?? null;
}

type JobUpdate = Prisma.rescue_jobUncheckedUpdateManyInput;

// Quy tắc số 3: đổi trạng thái và ghi job_event trong cùng giao dịch.
// updateMany kèm điều kiện status cũ chặn hai người đổi cùng lúc.
export async function changeStatus(
  p: Actor, id: string, to: job_status,
  opts: { note?: string; data?: JobUpdate; inTx?: (tx: Tx, job: rescue_job) => Promise<unknown> } = {},
) {
  const result = await prisma.$transaction(async (tx) => {
    const before = await tx.rescue_job.findFirst({ where: { AND: [{ id }, visibleJobs(p)] } });
    if (!before) throw notFound('Không tìm thấy việc');
    assertTransition(before.status, to);
    const res = await tx.rescue_job.updateMany({
      where: { id, status: before.status },
      data: { status: to, updated_at: new Date(), ...opts.data },
    });
    if (res.count === 0) throw new HttpError(409, 'invalid_transition', 'Việc vừa được người khác cập nhật, hãy tải lại');
    const job = await tx.rescue_job.findUniqueOrThrow({ where: { id } });
    await tx.job_event.create({
      data: {
        job_id: id, from_status: before.status, to_status: to, ...actorOf(p),
        vehicle_id: job.assigned_vehicle_id ?? before.assigned_vehicle_id, note: opts.note,
      },
    });
    // Việc đã huỷ thì đề xuất đang giữ đội phải được thả.
    if (to === 'cancelled' || to === 'unfulfilled') {
      await tx.dispatch_offer.updateMany({ where: { job_id: id, status: { in: LIVE_OFFER } }, data: { status: 'superseded' } });
    }
    await opts.inTx?.(tx, job);
    return { before, job };
  });
  // Phát sau khi commit để người nghe không thấy thay đổi bị rollback.
  publish({ type: to === 'assigned' || to === 'confirming_team' ? 'job.assigned' : 'job.status_changed', job: result.job });
  return result;
}
