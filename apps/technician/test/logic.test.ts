import { describe, expect, test } from 'vitest';
import { ACTIVE_STATUSES, SHARE_LOCATION_STATUSES, actionsFor } from '../src/actions';
import { startingLines, sign, totalOf, validateQuote } from '../src/quote';
import { HINT, STATUS_LABEL, mmss } from '../src/labels';
import type { JobStatus, Quote } from '../src/types';

const job = (status: JobStatus, extra = {}) => ({ status, payment_status: 'not_due' as const, amount_due: null, amount_paid: 0, ...extra });
const ids = (j: ReturnType<typeof job>) => actionsFor(j).map((a) => a.id);

describe('hành động theo trạng thái', () => {
  test('luồng đề xuất: nhận / từ chối khi confirming_team', () => {
    expect(ids(job('confirming_team'))).toEqual(['confirm_offer', 'decline_offer']);
    expect(ids(job('assigned'))).toEqual(['accept', 'reject']);
  });
  test('đường tới hiện trường chỉ có một bước tiếp theo', () => {
    expect(ids(job('accepted'))).toEqual(['en_route']);
    expect(ids(job('en_route'))).toEqual(['arrived']);
    expect(ids(job('arrived'))).toEqual(['assessing']);
  });
  test('không có nút bắt đầu làm: in_progress/transporting chỉ vào được khi khách duyệt báo giá', () => {
    for (const s of ['assessing', 'awaiting_service_consent'] as const) expect(ids(job(s))).toEqual(['quote']);
    expect(ids(job('in_progress'))).toEqual(['result', 'quote']);
    expect(ids(job('transporting'))).toEqual(['result']);
  });
  test('chờ nghiệm thu: thu tiền chỉ khi còn khoản chưa thu; hoàn tất không còn nút khi đã thu đủ', () => {
    expect(ids(job('awaiting_acceptance', { amount_due: 100000, amount_paid: 40000 }))).toEqual(['payment', 'quote']);
    expect(ids(job('awaiting_acceptance', { amount_due: 0 }))).toEqual(['quote']);
    expect(ids(job('completed', { amount_due: 100000, amount_paid: 100000 }))).toEqual([]);
    expect(ids(job('completed', { amount_due: 100000, amount_paid: 0 }))).toEqual(['payment']);
  });
  test('trạng thái kết thúc hoặc ngoài tầm kỹ thuật viên không có nút', () => {
    for (const s of ['new', 'matching', 'awaiting_dispatch_consent', 'cancelled', 'unfulfilled', 'towing_needed'] as const) expect(ids(job(s))).toEqual([]);
  });
  test('mọi trạng thái đều có nhãn tiếng Việt; trạng thái đang làm khớp danh sách gửi vị trí', () => {
    for (const s of Object.keys(STATUS_LABEL)) expect(STATUS_LABEL[s as JobStatus]).toBeTruthy();
    for (const s of ACTIVE_STATUSES) expect(Object.keys(STATUS_LABEL)).toContain(s);
  });
});

test('chỉ gửi vị trí xe sau khi đã nhận ca, không gửi lúc mới được mời', () => {
  expect(SHARE_LOCATION_STATUSES.has('confirming_team')).toBe(false);
  expect(SHARE_LOCATION_STATUSES.has('assigned')).toBe(false);
  for (const s of ['accepted', 'en_route', 'arrived', 'assessing', 'in_progress', 'transporting']) expect(SHARE_LOCATION_STATUSES.has(s)).toBe(true);
  for (const s of SHARE_LOCATION_STATUSES) expect(ACTIVE_STATUSES.has(s)).toBe(true);
});

test('mỗi bước có việc kỹ thuật viên làm đều có một câu chỉ dẫn', () => {
  for (const s of ACTIVE_STATUSES) expect(HINT[s as JobStatus], s).toBeTruthy();
  expect(HINT.awaiting_acceptance).toBeTruthy();
  expect(HINT.completed).toBeUndefined();
});

test('đồng hồ đếm ngược dạng phút:giây', () => {
  expect(mmss(0)).toBe('0:00');
  expect(mmss(9)).toBe('0:09');
  expect(mmss(581)).toBe('9:41');
});

describe('báo giá', () => {
  const q = (status: Quote['status'], amount: number): Quote => ({
    id: status, version: 1, kind: 'service', status, total_amount: amount, destination: null, lines: [{ label: 'Công', kind: 'labor', amount }],
  });
  test('dòng "Miễn" luôn là số âm, các dòng khác luôn không âm', () => {
    expect(sign('waived', 100)).toBe(-100);
    expect(sign('waived', -100)).toBe(-100);
    expect(sign('labor', -5)).toBe(5);
  });
  test('báo giá mới khởi đầu từ bản đã duyệt, rồi bản đang chờ, để không quên khoản đã tính', () => {
    expect(startingLines([q('superseded', 1), q('approved', 100000)])).toEqual([{ label: 'Công', kind: 'labor', amount: 100000 }]);
    expect(startingLines([q('proposed', 5)])[0]?.amount).toBe(5);
    expect(startingLines([q('rejected', 9)])).toEqual([]);
  });
  test('kiểm tra trước khi gửi', () => {
    const ok = [{ label: 'Công', kind: 'labor' as const, amount: 10 }];
    expect(validateQuote('service', '', ok)).toBeNull();
    expect(validateQuote('transport', ' ', ok)).toMatch(/điểm đến/);
    expect(validateQuote('service', '', [])).toMatch(/ít nhất/);
    expect(validateQuote('service', '', [{ label: ' ', kind: 'labor', amount: 1 }])).toMatch(/nội dung/);
    expect(validateQuote('service', '', [{ label: 'a', kind: 'labor', amount: 5 }, { label: 'b', kind: 'waived', amount: -9 }])).toMatch(/âm/);
    expect(totalOf([{ label: 'a', kind: 'prior', amount: 100 }, { label: 'b', kind: 'waived', amount: -100 }, { label: 'c', kind: 'transport', amount: 300 }])).toBe(300);
  });
});
