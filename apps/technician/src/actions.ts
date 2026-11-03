import type { JobStatus } from './types';

export type ActionId = 'accept' | 'on_site' | 'parts' | 'photo' | 'complete';
export type Action = { id: ActionId; label: string; tone: 'primary' | 'secondary' };

// Việc kỹ thuật viên làm được ở từng trạng thái, khớp thứ tự của backend (assigned → en_route → on_site → completed).
// Backend không có thao tác từ chối ca, nên app không có nút đó; ảnh nhận được đến khi ca bị huỷ.
export function actionsFor(status: JobStatus): Action[] {
  switch (status) {
    case 'assigned': return [{ id: 'accept', label: 'Nhận ca và xuất phát', tone: 'primary' }];
    case 'en_route': return [{ id: 'on_site', label: 'Đã tới nơi', tone: 'primary' }, { id: 'photo', label: 'Chụp ảnh hiện trường', tone: 'secondary' }];
    case 'on_site':
      return [
        { id: 'complete', label: 'Hoàn tất cứu hộ', tone: 'primary' },
        { id: 'parts', label: 'Ghi phụ tùng đã dùng', tone: 'secondary' },
        { id: 'photo', label: 'Chụp ảnh hiện trường', tone: 'secondary' },
      ];
    default: return [];
  }
}

// Ca đang làm; app chỉ gửi vị trí xe khi đã nhận ca (backend chỉ cho khách thấy vị trí ở en_route và on_site).
export const ACTIVE_STATUSES = new Set<JobStatus>(['assigned', 'en_route', 'on_site']);
export const SHARE_LOCATION_STATUSES = new Set<JobStatus>(['en_route', 'on_site']);

// Số lượng phụ tùng hợp lệ theo API (nguyên, 1–100) và không vượt tồn trên xe.
export function validateQuantity(raw: string, onHand: number): string | null {
  if (!/^[0-9]+$/.test(raw)) return 'Nhập số lượng là số nguyên';
  const n = Number(raw);
  if (n < 1) return 'Số lượng tối thiểu là 1';
  if (n > 100) return 'Mỗi lần ghi tối đa 100';
  if (n > onHand) return `Trên xe chỉ còn ${onHand}`;
  return null;
}
