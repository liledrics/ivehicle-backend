import type { FastifyBaseLogger } from 'fastify';
import { SYSTEM } from './auth.js';
import { prisma } from './db.js';
import { HttpError } from './errors.js';
import { autoPropose } from './dispatch.js';
import { changeStatus, pickDispatcher } from './jobs.js';

const NO_TEAM_AFTER_S = 60;
const LATE_START_AFTER_S = 120;

// Một lượt quét: đề xuất/lời mời hết hạn thì thả đội và đưa việc về matching; mở hoặc đóng cờ quá hạn.
// Mỗi bước đổi trạng thái chạy qua changeStatus nên idempotent: chạy lặp hay chạy cùng lúc với khách/kỹ thuật viên chỉ một bên thắng.
export async function sweep(now = new Date()) {
  const expire = async (offer: { id: string; job_id: string }, from: 'proposed' | 'accepted_by_customer', note: string) => {
    try {
      await changeStatus(SYSTEM, offer.job_id, 'matching', {
        note, data: { assigned_vehicle_id: null },
        inTx: async (tx) => {
          const res = await tx.dispatch_offer.updateMany({ where: { id: offer.id, status: from }, data: { status: 'expired' } });
          if (res.count === 0) throw new HttpError(409, 'conflict', 'Đề xuất vừa được xử lý');
        },
      });
    } catch (err) {
      if (!(err instanceof HttpError)) throw err; // bị người dùng xử lý trước: bỏ qua
      return;
    }
    // Đội không phản hồi sau khi khách đã đồng ý: thử đội kế tiếp. Khách không trả lời thì không tự đề xuất lại.
    if (from === 'accepted_by_customer') await autoPropose(offer.job_id);
  };
  // Ca chưa có người phụ trách (lúc tạo chưa có điều phối nào) thì gán ngay khi có.
  const unowned = await prisma.rescue_job.findMany({
    where: { owner_dispatcher_id: null, status: { notIn: ['completed', 'towing_needed', 'cancelled', 'unfulfilled'] } }, select: { id: true },
  });
  for (const j of unowned) {
    const owner = await pickDispatcher(prisma);
    if (owner) await prisma.rescue_job.updateMany({ where: { id: j.id, owner_dispatcher_id: null }, data: { owner_dispatcher_id: owner } });
  }

  const lapsedForCustomer = await prisma.dispatch_offer.findMany({ where: { status: 'proposed', expires_at: { lte: now } } });
  for (const o of lapsedForCustomer) await expire(o, 'proposed', 'Đề xuất hết hạn');
  const lapsedForTeam = await prisma.dispatch_offer.findMany({ where: { status: 'accepted_by_customer', team_expires_at: { lte: now } } });
  for (const o of lapsedForTeam) await expire(o, 'accepted_by_customer', 'Đội không phản hồi');

  const ago = (s: number) => new Date(now.getTime() - s * 1000);
  const open = (kind: 'no_team' | 'late', jobs: { id: string; owner_dispatcher_id: string | null }[]) =>
    prisma.job_flag.createMany({
      data: jobs.map((j) => ({ job_id: j.id, kind, owner_staff_id: j.owner_dispatcher_id })), skipDuplicates: true,
    });
  const pick = { id: true, owner_dispatcher_id: true } as const;
  await open('no_team', await prisma.rescue_job.findMany({
    where: { OR: [{ status: 'new', created_at: { lte: ago(NO_TEAM_AFTER_S) } }, { status: 'matching', updated_at: { lte: ago(NO_TEAM_AFTER_S) } }] },
    select: pick,
  }));
  await open('late', await prisma.rescue_job.findMany({
    where: { status: { in: ['assigned', 'accepted'] }, updated_at: { lte: ago(LATE_START_AFTER_S) } }, select: pick,
  }));
  const close = (kind: 'no_team' | 'late', still: ('new' | 'matching' | 'assigned' | 'accepted')[]) =>
    prisma.job_flag.updateMany({ where: { kind, closed_at: null, rescue_job: { status: { notIn: still } } }, data: { closed_at: now } });
  await close('no_team', ['new', 'matching']);
  await close('late', ['assigned', 'accepted']);
}

// shortcut: quét theo chu kỳ trong tiến trình, đúng khi chạy một instance; nhiều instance thì sweep vẫn an toàn (đổi trạng thái có điều kiện) nhưng lãng phí, chuyển sang pg-boss/cron khi cần.
export function startSweeper(log: FastifyBaseLogger, everyMs = 5000) {
  const timer = setInterval(() => { sweep().catch((err: Error) => log.error({ errName: err.name }, 'sweep failed')); }, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
