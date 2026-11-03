import type { JobStatus, Problem } from './types';

export const STATUS_LABEL: Record<JobStatus, string> = {
  requested: 'Chờ điều phối', assigned: 'Được giao, chờ bạn nhận', en_route: 'Đang trên đường',
  on_site: 'Đã tới nơi', completed: 'Hoàn tất', cancelled: 'Đã huỷ',
};

export const PROBLEM_LABEL: Record<Problem, string> = {
  wontStart: 'Xe không nổ máy', battery: 'Ắc quy yếu hoặc hết', flatTire: 'Xẹp/thủng lốp', outOfFuel: 'Hết xăng',
  evDepleted: 'Xe điện hết pin', accident: 'Va chạm, tai nạn', towing: 'Cần kéo xe', locked: 'Khoá xe, mất chìa', other: 'Sự cố khác',
};

// Một câu chỉ việc tiếp theo ở mỗi bước (đặt ngay dưới tiêu đề ca).
export const HINT: Partial<Record<JobStatus, string>> = {
  assigned: 'Điều phối đã giao ca cho bạn. Nhận ca khi sẵn sàng xuất phát; cần từ chối thì gọi điều phối.',
  en_route: 'Khách đang thấy vị trí xe của bạn. Bấm "Đã tới nơi" khi gặp đúng khách và đúng xe.',
  on_site: 'Ghi phụ tùng đã dùng và chụp ảnh hiện trường, rồi bấm "Hoàn tất cứu hộ".',
  requested: 'Ca chưa được giao cho ai.',
};

export const vnd = (n: number) => `${n.toLocaleString('vi-VN')} đ`;
