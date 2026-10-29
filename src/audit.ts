import type { Prisma } from '@prisma/client';
import { actorOf, type Principal } from './auth.js';
import type { Tx } from './db.js';

// Quy tắc số 7: thao tác quan trọng ghi audit_log trong cùng giao dịch với thay đổi.
export function audit(tx: Tx, p: Principal, action: string, entity_type: string, entity_id: string, detail: Prisma.InputJsonObject = {}) {
  return tx.audit_log.create({ data: { ...actorOf(p), action, entity_type, entity_id, detail } });
}
