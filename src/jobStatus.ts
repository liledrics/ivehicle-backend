import type { job_status } from '@prisma/client';
import { HttpError } from './errors.js';

// Quy tắc số 4 trong CLAUDE.md. assigned → new chỉ dùng khi kỹ thuật viên từ chối (route /reject).
// matching: việc quay lại tìm đội (đề xuất hết hạn, đội từ chối hoặc điều phối đổi đội).
export const TRANSITIONS: Record<job_status, readonly job_status[]> = {
  new: ['assigned', 'awaiting_dispatch_consent', 'cancelled'],
  matching: ['assigned', 'awaiting_dispatch_consent', 'cancelled'],
  awaiting_dispatch_consent: ['confirming_team', 'matching', 'cancelled'],
  confirming_team: ['accepted', 'matching', 'cancelled'],
  assigned: ['accepted', 'new', 'matching', 'cancelled'],
  accepted: ['en_route', 'matching', 'cancelled'],
  en_route: ['arrived', 'matching'],
  arrived: ['in_progress'],
  in_progress: ['completed', 'towing_needed'],
  completed: [],
  towing_needed: [],
  cancelled: [],
};

export const canTransition = (from: job_status, to: job_status) => TRANSITIONS[from].includes(to);

export function assertTransition(from: job_status, to: job_status) {
  if (!canTransition(from, to)) {
    throw new HttpError(409, 'invalid_transition', `Không thể chuyển từ ${from} sang ${to}`, { from, to });
  }
}
