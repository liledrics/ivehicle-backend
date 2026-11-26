import type { DiagnosisCategory, JobStatus, Problem, QuoteLineKind, Resolution } from './types';

export const STATUS_LABEL: Record<JobStatus, string> = {
  requested: 'Chờ điều phối', assigned: 'Được giao, chờ bạn nhận', en_route: 'Đang trên đường', on_site: 'Đã tới nơi',
  quote_review: 'Báo giá chờ điều phối duyệt', quote_sent: 'Chờ khách duyệt giá', in_progress: 'Đang xử lý',
  awaiting_acceptance: 'Chờ khách nghiệm thu', completed: 'Hoàn tất', unresolved: 'Không xử lý được', cancelled: 'Đã huỷ',
};

export const PROBLEM_LABEL: Record<Problem, string> = {
  wontStart: 'Xe không nổ máy', battery: 'Ắc quy yếu hoặc hết', flatTire: 'Xẹp/thủng lốp', outOfFuel: 'Hết xăng',
  evDepleted: 'Xe điện hết pin', accident: 'Va chạm, tai nạn', towing: 'Cần kéo xe', locked: 'Khoá xe, mất chìa', other: 'Sự cố khác',
};

export const CATEGORY_LABEL: Record<DiagnosisCategory, string> = {
  battery: 'Ắc quy', tire: 'Lốp', fuel: 'Hết nhiên liệu', engine: 'Động cơ', electrical: 'Điện', lockout: 'Khoá xe', accident: 'Tai nạn', other: 'Khác',
};
export const RESOLUTION_LABEL: Record<Resolution, string> = { repair: 'Sửa tại chỗ', tow: 'Kéo xe', garage: 'Chuyển xưởng', out_of_scope: 'Ngoài phạm vi' };
export const LINE_LABEL: Record<QuoteLineKind, string> = { labor: 'Tiền công', part: 'Phụ tùng', travel: 'Phí di chuyển', towing: 'Phí kéo xe' };

// Một câu chỉ việc tiếp theo ở mỗi bước (đặt ngay dưới tiêu đề ca).
export const HINT: Partial<Record<JobStatus, string>> = {
  requested: 'Ca chưa được giao cho ai.',
  assigned: 'Điều phối đã giao ca cho bạn. Nhận ca khi sẵn sàng xuất phát, hoặc từ chối kèm lý do (quá 5 phút ca tự trả về điều phối).',
  en_route: 'Khách đang thấy vị trí và giờ tới dự kiến của bạn. Bấm "Đã đến" khi cách xe khách dưới 100 m.',
  on_site: 'Xác minh xe, chụp ảnh hiện trạng, ghi chẩn đoán rồi lập báo giá. Chưa được làm việc tính phí khi khách chưa duyệt.',
  quote_review: 'Điều phối đang xem báo giá. Chờ trước khi làm.',
  quote_sent: 'Khách đang xem báo giá trên app. Chờ khách đồng ý rồi mới làm.',
  in_progress: 'Khách đã duyệt. Ghi phụ tùng khi dùng; phát sinh thêm phải gửi báo giá bổ sung. Xong thì chụp ảnh sau xử lý và bàn giao.',
  awaiting_acceptance: 'Khách đang kiểm tra để nghiệm thu. Có thể ghi tiền đã thu.',
  completed: 'Khách đã nghiệm thu.',
};

export const vnd = (n: number) => `${n.toLocaleString('vi-VN')} đ`;
