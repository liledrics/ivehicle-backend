import type { Job } from './types';

export type ActionId =
  | 'confirm_offer' | 'decline_offer' | 'accept' | 'reject' | 'en_route' | 'arrived' | 'assessing'
  | 'quote' | 'result' | 'payment';
export type Action = { id: ActionId; label: string; tone: 'primary' | 'secondary' | 'danger' };

// Việc kỹ thuật viên làm được ở từng trạng thái (khớp bảng chuyển của backend, src/jobStatus.ts).
// in_progress và transporting chỉ vào được khi khách đã duyệt báo giá, nên app không có nút "bắt đầu làm".
export function actionsFor(job: Pick<Job, 'status' | 'payment_status' | 'amount_due' | 'amount_paid'>): Action[] {
  const unpaid = job.amount_due != null && job.amount_due > 0 && job.amount_paid < job.amount_due;
  switch (job.status) {
    case 'confirming_team':
      return [{ id: 'confirm_offer', label: 'Nhận ca', tone: 'primary' }, { id: 'decline_offer', label: 'Từ chối', tone: 'danger' }];
    case 'assigned':
      return [{ id: 'accept', label: 'Nhận ca', tone: 'primary' }, { id: 'reject', label: 'Từ chối', tone: 'danger' }];
    case 'accepted': return [{ id: 'en_route', label: 'Bắt đầu di chuyển', tone: 'primary' }];
    case 'en_route': return [{ id: 'arrived', label: 'Đã tới nơi', tone: 'primary' }];
    case 'arrived': return [{ id: 'assessing', label: 'Bắt đầu kiểm tra xe', tone: 'primary' }];
    case 'assessing': return [{ id: 'quote', label: 'Gửi báo giá', tone: 'primary' }];
    case 'awaiting_service_consent': return [{ id: 'quote', label: 'Gửi báo giá mới', tone: 'secondary' }];
    case 'in_progress':
      return [{ id: 'result', label: 'Báo kết quả', tone: 'primary' }, { id: 'quote', label: 'Báo giá phát sinh / vận chuyển', tone: 'secondary' }];
    case 'transporting': return [{ id: 'result', label: 'Báo đã bàn giao xe', tone: 'primary' }];
    case 'awaiting_acceptance':
      return [
        ...(unpaid ? [{ id: 'payment' as const, label: 'Ghi nhận thu tiền', tone: 'primary' as const }] : []),
        { id: 'quote', label: 'Báo giá xử lý lại', tone: 'secondary' },
      ];
    case 'completed':
      return unpaid ? [{ id: 'payment', label: 'Ghi nhận thu tiền', tone: 'primary' }] : [];
    default: return [];
  }
}

// Ca đang làm (xe bận): trùng danh sách trạng thái giữ xe của backend (chỉ mục rescue_job_one_active_per_vehicle).
export const ACTIVE_STATUSES = new Set([
  'confirming_team', 'assigned', 'accepted', 'en_route', 'arrived', 'assessing', 'awaiting_service_consent', 'in_progress', 'transporting',
]);

// App chỉ hỏi quyền vị trí và gửi vị trí xe sau khi kỹ thuật viên đã nhận ca, không phải lúc mới nhận lời mời.
export const SHARE_LOCATION_STATUSES = new Set([...ACTIVE_STATUSES].filter((s) => s !== 'confirming_team' && s !== 'assigned'));
