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

// Một câu chỉ việc tiếp theo ở mỗi bước, để kỹ thuật viên không phải đoán (đặt ngay dưới tiêu đề ca).
export const HINT: Partial<Record<JobStatus, string>> = {
  confirming_team: 'Nhận ca trước khi hết giờ để khách biết có đội đang đến.',
  assigned: 'Điều phối đã gán ca cho xe của bạn. Hãy nhận hoặc từ chối.',
  accepted: 'Khi xuất phát, bấm "Bắt đầu di chuyển" để khách thấy bạn đang đến.',
  en_route: 'Bấm "Đã tới nơi" khi gặp đúng khách và đúng xe.',
  arrived: 'Bắt đầu kiểm tra xe rồi gửi phương án và báo giá cho khách.',
  assessing: 'Kiểm tra xong, gửi báo giá. Chưa làm việc có tính phí khi khách chưa duyệt.',
  awaiting_service_consent: 'Đang chờ khách duyệt báo giá. Không làm phần chưa được duyệt.',
  in_progress: 'Chỉ làm phần khách đã duyệt. Có phát sinh thì gửi báo giá mới trước khi làm.',
  transporting: 'Bàn giao xe đúng điểm đến đã duyệt, rồi báo kết quả.',
  awaiting_acceptance: 'Chờ khách xác nhận kết quả. Bạn có thể ghi nhận thu tiền.',
};

export const mmss = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
