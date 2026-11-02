import { expect, test } from 'vitest';
import type { job_status } from '@prisma/client';
import { assertTransition, canTransition } from '../src/jobStatus.js';

const ALL: job_status[] = [
  'new', 'matching', 'awaiting_dispatch_consent', 'confirming_team', 'assigned', 'accepted', 'en_route', 'arrived',
  'in_progress', 'completed', 'towing_needed', 'cancelled',
];
const VALID = new Set([
  'new>assigned', 'assigned>accepted', 'accepted>en_route', 'en_route>arrived', 'arrived>in_progress',
  'in_progress>completed', 'in_progress>towing_needed',
  'new>cancelled', 'assigned>cancelled', 'accepted>cancelled', 'assigned>new',
  'new>awaiting_dispatch_consent', 'matching>awaiting_dispatch_consent', 'matching>assigned', 'matching>cancelled',
  'awaiting_dispatch_consent>confirming_team', 'awaiting_dispatch_consent>matching', 'awaiting_dispatch_consent>cancelled',
  'confirming_team>accepted', 'confirming_team>matching', 'confirming_team>cancelled',
  'assigned>matching', 'accepted>matching', 'en_route>matching',
]);

// Kiểm tra cả 144 cặp, không chỉ các cặp hợp lệ.
test.each(ALL.flatMap((from) => ALL.map((to) => [from, to] as const)))('%s → %s', (from, to) => {
  const ok = VALID.has(`${from}>${to}`);
  expect(canTransition(from, to)).toBe(ok);
  if (ok) expect(() => assertTransition(from, to)).not.toThrow();
  else expect(() => assertTransition(from, to)).toThrow(expect.objectContaining({ status: 409, code: 'invalid_transition' }));
});
