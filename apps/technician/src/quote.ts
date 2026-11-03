import type { LineKind, Quote, QuoteLine } from './types';

export const sign = (kind: LineKind, amount: number) => (kind === 'waived' ? -Math.abs(amount) : Math.abs(amount));
export const totalOf = (lines: QuoteLine[]) => lines.reduce((s, l) => s + l.amount, 0);

// Báo giá mới thay báo giá cũ, nên khởi đầu từ các dòng của bản đã duyệt (hoặc đang chờ) để không quên khoản đã tính.
export function startingLines(quotes: Quote[]): QuoteLine[] {
  const base = quotes.find((q) => q.status === 'approved') ?? quotes.find((q) => q.status === 'proposed');
  return base ? base.lines.map((l) => ({ label: l.label, kind: l.kind, amount: l.amount })) : [];
}

// Trả lỗi bằng tiếng Việt, hoặc null nếu gửi được. Server vẫn kiểm tra lại.
export function validateQuote(kind: 'service' | 'transport', destination: string, lines: QuoteLine[]): string | null {
  if (lines.length === 0) return 'Cần ít nhất một dòng';
  if (lines.some((l) => !l.label.trim())) return 'Mỗi dòng cần có nội dung';
  if (kind === 'transport' && !destination.trim()) return 'Vận chuyển cần điểm đến';
  if (totalOf(lines) < 0) return 'Tổng tiền không được âm';
  return null;
}
