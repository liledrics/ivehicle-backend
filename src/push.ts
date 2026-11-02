import type { FastifyBaseLogger } from 'fastify';
import { prisma } from './db.js';
import { subscribe } from './events.js';

export type Recipient = { kind: 'customer' | 'staff'; id: string };
export interface PushProvider {
  send(to: Recipient, msg: { title: string; body: string; data?: Record<string, string> }): Promise<void>;
}

// shortcut: chỉ ghi log mã người nhận và tiêu đề; khi lên thật thay bằng FCM/APNs/Expo và thêm bảng token thiết bị.
export const logPush = (log: FastifyBaseLogger): PushProvider => ({
  async send(to, msg) { log.info({ push: { to: `${to.kind}:${to.id}`, title: msg.title } }, 'push (giả lập)'); },
});

const STATUS_TEXT: Record<string, string> = {
  matching: 'Đang tìm đội khác', awaiting_dispatch_consent: 'Có đề xuất đội cứu hộ', confirming_team: 'Đang xác nhận đội',
  awaiting_acceptance: 'Vui lòng xác nhận kết quả', unfulfilled: 'Chưa thể cung cấp cứu hộ',
  assessing: 'Đang kiểm tra xe', awaiting_service_consent: 'Chờ bạn duyệt phương án', transporting: 'Đang vận chuyển xe',
  accepted: 'Kỹ thuật viên đã nhận việc', en_route: 'Xe cứu hộ đang tới', arrived: 'Xe cứu hộ đã tới nơi',
  in_progress: 'Đang xử lý', completed: 'Đã xử lý xong', towing_needed: 'Cần kéo xe', cancelled: 'Việc đã huỷ',
};

// Nghe bus sự kiện và gửi thông báo đẩy. Không đưa vị trí hay số điện thoại vào nội dung.
export function startNotifier(push: PushProvider, log: FastifyBaseLogger) {
  return subscribe((e) => {
    const send = async () => {
      if (e.type === 'job.assigned' && e.job.assigned_vehicle_id) {
        const techs = await prisma.staff.findMany({ where: { vehicle_id: e.job.assigned_vehicle_id, locked_at: null }, select: { id: true } });
        await Promise.all(techs.map((t) => push.send({ kind: 'staff', id: t.id }, { title: 'Việc mới được gán', body: 'Mở app để xem chi tiết', data: { job_id: e.job.id } })));
      } else if (e.type === 'quote.proposed') {
        await push.send({ kind: 'customer', id: e.customer_id }, { title: 'Có báo giá mới', body: 'Mở app để xem chi tiết', data: { job_id: e.quote.job_id } });
      } else if (e.type === 'job.status_changed' && STATUS_TEXT[e.job.status]) {
        await push.send({ kind: 'customer', id: e.job.customer_id }, { title: STATUS_TEXT[e.job.status]!, body: 'Mở app để xem chi tiết', data: { job_id: e.job.id } });
      }
    };
    send().catch((err: Error) => log.error({ errName: err.name }, 'push failed'));
  });
}
