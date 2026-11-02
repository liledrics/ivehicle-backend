import fjwt from '@fastify/jwt';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { staff_role } from '@prisma/client';
import { prisma } from './db.js';
import { env } from './env.js';
import { HttpError, forbidden } from './errors.js';

export type Role = 'customer' | staff_role;
export type Principal =
  | { kind: 'customer'; id: string; role: 'customer'; vehicle_id: null }
  | { kind: 'staff'; id: string; role: staff_role; vehicle_id: string | null };

declare module 'fastify' {
  interface FastifyRequest { principal: Principal }
}
declare module '@fastify/jwt' {
  interface FastifyJWT { payload: { sub: string; kind: 'customer' | 'staff' } }
}

export async function registerAuth(app: FastifyInstance) {
  await app.register(fjwt, { secret: env.JWT_SECRET, sign: { expiresIn: '12h' } });
  app.decorateRequest('principal', null as never);
}

const unauthorized = () => new HttpError(401, 'unauthorized', 'Cần đăng nhập');

// Đọc lại vai trò, xe và trạng thái khoá từ DB mỗi request để khoá tài khoản hay đổi vai trò có hiệu lực ngay.
export async function authenticate(req: FastifyRequest) {
  try {
    await req.jwtVerify();
  } catch {
    throw unauthorized();
  }
  const { sub, kind } = req.user;
  if (kind === 'customer') {
    const c = await prisma.customer.findUnique({ where: { id: sub } });
    if (!c) throw unauthorized();
    req.principal = { kind, id: c.id, role: 'customer', vehicle_id: null };
  } else {
    const s = await prisma.staff.findUnique({ where: { id: sub } });
    if (!s || s.locked_at) throw unauthorized();
    req.principal = { kind, id: s.id, role: s.role, vehicle_id: s.vehicle_id };
  }
}

export function requireRole(...roles: Role[]) {
  return async (req: FastifyRequest) => {
    await authenticate(req);
    if (!roles.includes(req.principal.role)) throw forbidden();
  };
}

// Tác nhân hệ thống (bộ quét hết hạn): ghi job_event với actor_kind = 'system'.
export const SYSTEM = { kind: 'system', id: null, role: 'system', vehicle_id: null } as const;
export type Actor = Principal | typeof SYSTEM;

export function actorOf(p: Principal): { actor_kind: 'customer' | 'staff'; actor_id: string };
export function actorOf(p: Actor): { actor_kind: 'customer' | 'staff' | 'system'; actor_id: string | null };
export function actorOf(p: Actor) { return { actor_kind: p.kind, actor_id: p.id }; }
