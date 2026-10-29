import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';

export type ErrorCode =
  | 'validation_error' | 'unauthorized' | 'forbidden' | 'not_found' | 'invalid_transition'
  | 'insufficient_stock' | 'conflict' | 'not_implemented' | 'internal';

export class HttpError extends Error {
  constructor(public status: number, public code: ErrorCode, message: string, public details?: unknown) {
    super(message);
  }
}

export const notFound = (message = 'Không tìm thấy') => new HttpError(404, 'not_found', message);
export const forbidden = (message = 'Không có quyền') => new HttpError(403, 'forbidden', message);
export const conflict = (message: string) => new HttpError(409, 'conflict', message);

// Trigger apply_stock_movement báo thiếu hàng bằng ràng buộc này (xem db/schema.sql).
export function isInsufficientStock(err: unknown): boolean {
  return String((err as Error)?.message ?? '').includes('stock_level_qty_nonneg')
    || String((err as Error)?.message ?? '').includes('insufficient stock');
}

function toHttpError(err: unknown): HttpError | undefined {
  if (err instanceof HttpError) return err;
  if (err instanceof ZodError) return new HttpError(400, 'validation_error', 'Dữ liệu không hợp lệ', err.issues);
  if (isInsufficientStock(err)) return new HttpError(409, 'insufficient_stock', 'Không đủ tồn kho');
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') return conflict('Dữ liệu đã tồn tại');
    if (err.code === 'P2003') return new HttpError(400, 'validation_error', 'Tham chiếu không tồn tại');
    if (err.code === 'P2025') return notFound();
  }
  const fe = err as FastifyError;
  if (fe.statusCode && fe.statusCode < 500) {
    const code: ErrorCode = fe.statusCode === 401 ? 'unauthorized' : fe.statusCode === 404 ? 'not_found' : 'validation_error';
    return new HttpError(fe.statusCode, code, fe.message);
  }
  return undefined;
}

export function errorHandler(err: unknown, req: FastifyRequest, reply: FastifyReply) {
  const http = toHttpError(err);
  if (http) {
    return reply.status(http.status).send({ error: { code: http.code, message: http.message, details: http.details } });
  }
  // Không log message của Prisma: nó có thể chứa giá trị tham số (số điện thoại, vị trí).
  const e = err as { name?: string; code?: string; stack?: string };
  req.log.error({ errName: e.name, errCode: e.code, stack: e.stack?.split('\n').slice(1).join('\n') }, 'unhandled error');
  return reply.status(500).send({ error: { code: 'internal', message: 'Lỗi máy chủ' } });
}
