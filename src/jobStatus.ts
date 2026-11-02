import type { job_status } from '@prisma/client';
import { HttpError } from './errors.js';

// Quy tắc số 4 trong CLAUDE.md. assigned → new chỉ dùng khi kỹ thuật viên từ chối (route /reject).
// in_progress và transporting chỉ vào được qua awaiting_service_consent, tức khi khách đã duyệt một phiên bản báo giá.
// completed chỉ vào được từ awaiting_acceptance, tức khi khách đã nghiệm thu.
// matching: việc quay lại tìm đội (đề xuất hết hạn, đội từ chối hoặc điều phối đổi đội).
export const TRANSITIONS: Record<job_status, readonly job_status[]> = {
  new: ['assigned', 'awaiting_dispatch_consent', 'cancelled', 'unfulfilled'],
  matching: ['assigned', 'awaiting_dispatch_consent', 'cancelled', 'unfulfilled'],
  awaiting_dispatch_consent: ['confirming_team', 'matching', 'cancelled'],
  confirming_team: ['accepted', 'matching', 'cancelled'],
  assigned: ['accepted', 'new', 'matching', 'cancelled'],
  accepted: ['en_route', 'matching', 'cancelled'],
  en_route: ['arrived', 'matching'],
  arrived: ['assessing'],
  assessing: ['awaiting_service_consent', 'cancelled'],
  awaiting_service_consent: ['in_progress', 'transporting', 'cancelled', 'unfulfilled'],
  in_progress: ['awaiting_acceptance', 'towing_needed', 'awaiting_service_consent'],
  transporting: ['awaiting_acceptance'],
  awaiting_acceptance: ['completed', 'awaiting_service_consent'],
  completed: [],
  towing_needed: [],
  cancelled: [],
  unfulfilled: [],
};

export const canTransition = (from: job_status, to: job_status) => TRANSITIONS[from].includes(to);

export function assertTransition(from: job_status, to: job_status) {
  if (!canTransition(from, to)) {
    throw new HttpError(409, 'invalid_transition', `Không thể chuyển từ ${from} sang ${to}`, { from, to });
  }
}
