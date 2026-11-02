import { expect, test } from 'vitest';
import type { job_status } from '@prisma/client';
import { assertTransition, canTransition } from '../src/jobStatus.js';

const ALL: job_status[] = [
  'new', 'matching', 'awaiting_dispatch_consent', 'confirming_team', 'assigned', 'accepted', 'en_route', 'arrived',
  'assessing', 'awaiting_service_consent', 'in_progress', 'transporting', 'awaiting_acceptance', 'completed', 'towing_needed', 'cancelled',
  'unfulfilled',
];
const VALID = new Set([
  'new>assigned', 'assigned>accepted', 'accepted>en_route', 'en_route>arrived', 'arrived>assessing',
  'in_progress>towing_needed',
  'new>cancelled', 'assigned>cancelled', 'accepted>cancelled', 'assigned>new',
  'new>awaiting_dispatch_consent', 'matching>awaiting_dispatch_consent', 'matching>assigned', 'matching>cancelled',
  'awaiting_dispatch_consent>confirming_team', 'awaiting_dispatch_consent>matching', 'awaiting_dispatch_consent>cancelled',
  'confirming_team>accepted', 'confirming_team>matching', 'confirming_team>cancelled',
  'assigned>matching', 'accepted>matching', 'en_route>matching',
  'assessing>awaiting_service_consent', 'assessing>cancelled', 'awaiting_service_consent>in_progress',
  'awaiting_service_consent>transporting', 'awaiting_service_consent>cancelled', 'in_progress>awaiting_service_consent',
  'transporting>awaiting_acceptance', 'in_progress>awaiting_acceptance', 'awaiting_acceptance>completed',
  'awaiting_acceptance>awaiting_service_consent', 'new>unfulfilled', 'matching>unfulfilled', 'awaiting_service_consent>unfulfilled',
]);

// Kiểm tra cả 289 cặp, không chỉ các cặp hợp lệ.
test.each(ALL.flatMap((from) => ALL.map((to) => [from, to] as const)))('%s → %s', (from, to) => {
  const ok = VALID.has(`${from}>${to}`);
  expect(canTransition(from, to)).toBe(ok);
  if (ok) expect(() => assertTransition(from, to)).not.toThrow();
  else expect(() => assertTransition(from, to)).toThrow(expect.objectContaining({ status: 409, code: 'invalid_transition' }));
});
