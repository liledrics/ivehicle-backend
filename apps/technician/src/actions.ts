import type { Job, JobStatus } from './types';

export type ActionId =
  | 'accept' | 'decline' | 'navigate' | 'arrive' | 'verify' | 'photo_before' | 'diagnose' | 'quote' | 'unresolved'
  | 'parts' | 'return_part' | 'photo_after' | 'photo_check' | 'extra_quote' | 'result' | 'payment';
export type Action = { id: ActionId; label: string; tone: 'primary' | 'secondary' | 'danger' };
type JobView = Pick<Job, 'status' | 'diagnosis' | 'photos' | 'parts' | 'paymentStatus' | 'latitude' | 'vehicleCheck'>;

const has = (job: JobView, stage: 'before' | 'after') => job.photos.some((p) => p.stage === stage);

// Việc kỹ thuật viên làm được ở từng bước, khớp bảng chuyển trạng thái của backend (src/rescueFlow.ts).
// Nút chính luôn là bước kế tiếp còn thiếu: xác nhận xe → ảnh hiện trạng → chẩn đoán → báo giá; ảnh sau xử lý → bàn giao.
export function actionsFor(job: JobView): Action[] {
  const nav: Action[] = job.latitude != null ? [{ id: 'navigate', label: 'Dẫn đường', tone: 'secondary' }] : [];
  switch (job.status) {
    case 'assigned': return [{ id: 'accept', label: 'Nhận ca và xuất phát', tone: 'primary' }, { id: 'decline', label: 'Từ chối', tone: 'danger' }];
    case 'en_route': return [{ id: 'arrive', label: 'Đã đến', tone: 'primary' }, ...nav];
    case 'on_site': {
      const next: Action[] = !job.vehicleCheck ? [{ id: 'verify', label: 'Xác nhận xe', tone: 'primary' }]
        : !has(job, 'before') ? [{ id: 'photo_before', label: 'Chụp ảnh hiện trạng', tone: 'primary' }]
        : !job.diagnosis ? [{ id: 'diagnose', label: 'Ghi chẩn đoán', tone: 'primary' }]
        : job.diagnosis.resolution === 'out_of_scope' ? [{ id: 'unresolved', label: 'Báo không xử lý được', tone: 'primary' }]
        : [{ id: 'quote', label: 'Lập báo giá', tone: 'primary' }];
      const rest: Action[] = [
        ...(has(job, 'before') && !next.some((a) => a.id === 'photo_before') ? [{ id: 'photo_before', label: 'Chụp thêm ảnh hiện trạng', tone: 'secondary' } as Action] : []),
        ...(job.vehicleCheck ? [{ id: 'verify', label: 'Xác nhận lại xe', tone: 'secondary' } as Action] : []),
        ...(job.diagnosis ? [{ id: 'diagnose', label: 'Sửa chẩn đoán', tone: 'secondary' } as Action] : []),
        ...(next[0]!.id === 'unresolved' ? [] : [{ id: 'unresolved', label: 'Không xử lý được', tone: 'danger' } as Action]),
      ];
      return [...next, ...rest];
    }
    case 'in_progress': return [
      has(job, 'after') ? { id: 'result', label: 'Bàn giao cho khách', tone: 'primary' } : { id: 'photo_after', label: 'Chụp ảnh sau xử lý', tone: 'primary' },
      { id: 'parts', label: 'Ghi phụ tùng đã dùng', tone: 'secondary' },
      ...(job.parts.length ? [{ id: 'return_part', label: 'Hoàn phụ tùng về xe', tone: 'secondary' } as Action] : []),
      ...(has(job, 'after') ? [{ id: 'photo_after', label: 'Chụp thêm ảnh sau xử lý', tone: 'secondary' } as Action] : []),
      { id: 'extra_quote', label: 'Báo giá bổ sung', tone: 'secondary' },
    ];
    case 'awaiting_acceptance': case 'completed':
      return job.paymentStatus === 'paid' ? [] : [{ id: 'payment', label: 'Ghi đã thu tiền', tone: job.status === 'completed' ? 'primary' : 'secondary' }];
    default: return [];
  }
}

// Ca còn việc cho kỹ thuật viên (kể cả ca đã nghiệm thu nhưng chưa thu đủ tiền).
export const OPEN_STATUSES = new Set<JobStatus>(['assigned', 'en_route', 'on_site', 'quote_review', 'quote_sent', 'in_progress', 'awaiting_acceptance']);
export const needsMe = (job: Pick<Job, 'status' | 'paymentStatus'>) => OPEN_STATUSES.has(job.status) || (job.status === 'completed' && job.paymentStatus !== 'paid');
// Chỉ theo dõi vị trí khi đang trên đường tới khách; tới nơi rồi thì tắt (quyền riêng tư, pin).
export const SHARE_LOCATION_STATUSES = new Set<JobStatus>(['en_route']);

// Số lượng phụ tùng hợp lệ theo API (nguyên, 1–100) và không vượt `max` (tồn trên xe hoặc số đã dùng).
export function validateQuantity(raw: string, max: number, what = 'Trên xe chỉ còn'): string | null {
  if (!/^[0-9]+$/.test(raw)) return 'Nhập số lượng là số nguyên';
  const n = Number(raw);
  if (n < 1) return 'Số lượng tối thiểu là 1';
  if (n > 100) return 'Mỗi lần ghi tối đa 100';
  if (n > max) return `${what} ${max}`;
  return null;
}

// Số tiền VND nhập tay: chỉ chữ số, bỏ dấu chấm phân cách.
export const parseVnd = (raw: string) => { const digits = raw.replace(/[.\s,đ]/g, ''); return /^[0-9]+$/.test(digits) ? Number(digits) : NaN; };

/** Giống máy chủ (PATCH /me): 0 hoặc +84, rồi 9–10 chữ số. Bỏ dấu cách, chấm, gạch; null nếu không hợp lệ. */
export function normalizePhone(input: string): string | null {
  const digits = input.replace(/[\s.\-()]/g, '');
  return /^(0|\+84)[0-9]{9,10}$/.test(digits) ? digits : null;
}

// Mã quét được trên phụ tùng là SKU (máy chủ lưu SKU viết hoa); bỏ khoảng trắng và không phân biệt hoa thường.
export const findBySku = <T extends { part: { sku: string } }>(stock: T[], code: string): T | null => {
  const sku = code.trim().toUpperCase();
  return stock.find((s) => s.part.sku.toUpperCase() === sku) ?? null;
};

export type Step = { label: string; state: 'done' | 'current' | 'todo' };
// Tiến trình của thợ trên một ca, suy ra từ trạng thái máy chủ; bước đầu tiên chưa xong là bước đang làm.
export function progressSteps(job: Pick<Job, 'status' | 'photos' | 'diagnosis' | 'paymentStatus' | 'vehicleCheck'>): Step[] {
  const order = ['assigned', 'en_route', 'on_site', 'quote_review', 'quote_sent', 'in_progress', 'awaiting_acceptance', 'completed'];
  const at = order.indexOf(job.status), past = (s: string) => at > order.indexOf(s);
  const done = [
    ['Nhận ca', past('assigned')],
    ['Di chuyển tới khách', past('en_route')],
    ['Xác nhận xe', !!job.vehicleCheck || past('on_site')],
    ['Chụp ảnh hiện trạng', job.photos.some((p) => p.stage === 'before')],
    ['Chẩn đoán', !!job.diagnosis],
    ['Báo giá được duyệt', past('quote_sent')],
    ['Sửa chữa, bàn giao', past('in_progress')],
    ['Khách nghiệm thu', job.status === 'completed'],
    ['Thu tiền', job.paymentStatus === 'paid'],
  ] as const;
  let current = false;
  return done.map(([label, ok]) => {
    if (ok) return { label, state: 'done' };
    const state = current ? 'todo' : 'current';
    current = true;
    return { label, state };
  });
}
