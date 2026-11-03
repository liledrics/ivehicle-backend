import type { JobStatus } from './types';

export const STATUS_LABEL: Record<JobStatus, string> = {
  new: 'Mới tiếp nhận', matching: 'Đang tìm đội', awaiting_dispatch_consent: 'Chờ khách đồng ý đề xuất',
  confirming_team: 'Chờ bạn nhận ca', assigned: 'Được gán, chờ bạn nhận', accepted: 'Đã nhận ca', en_route: 'Đang trên đường',
  arrived: 'Đã tới nơi', assessing: 'Đang kiểm tra xe', awaiting_service_consent: 'Chờ khách duyệt báo giá',
  in_progress: 'Đang xử lý', transporting: 'Đang vận chuyển xe', awaiting_acceptance: 'Chờ khách nghiệm thu',
  completed: 'Hoàn tất', towing_needed: 'Cần kéo xe', cancelled: 'Đã huỷ', unfulfilled: 'Không phục vụ được',
};

export const SYMPTOM_LABEL: Record<string, string> = {
  no_start: 'Xe không nổ máy', flat_tire: 'Xẹp/thủng lốp', stalled: 'Chết máy', cannot_move: 'Không di chuyển được',
  accident: 'Va chạm/vị trí nguy hiểm', unknown: 'Không rõ lỗi',
};

export const LINE_KIND_LABEL = {
  labor: 'Công', part: 'Vật tư', transport: 'Vận chuyển', surcharge: 'Phụ phí', tax: 'Thuế', prior: 'Đã tính', waived: 'Miễn',
} as const;

export const vnd = (n: number) => `${n.toLocaleString('vi-VN')} đ`;
