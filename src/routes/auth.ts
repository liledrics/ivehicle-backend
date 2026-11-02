import argon2 from 'argon2';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate, type Principal } from '../auth.js';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { HttpError } from '../errors.js';

// shortcut: OTP giả lập, mã cố định ngoài production; khi lên thật thay bằng nhà cung cấp SMS và giới hạn số lần thử.
export const DEV_OTP = '000000';
export const phone = z.string().trim().regex(/^\+?[0-9]{9,15}$/);
const otpUnavailable = () => new HttpError(501, 'not_implemented', 'Chưa gắn dịch vụ gửi OTP');

let dummyHash: Promise<string> | undefined;

export async function authRoutes(app: FastifyInstance) {
  const sign = (p: Principal) => ({ token: app.jwt.sign({ sub: p.id, kind: p.kind }), principal: p });

  app.post('/auth/staff/login', { config: { public: true } }, async (req) => {
    const body = z.object({ email: z.email(), password: z.string().min(1) }).parse(req.body);
    const s = await prisma.staff.findFirst({ where: { email: { equals: body.email, mode: 'insensitive' } } });
    // Vẫn chạy verify khi không có tài khoản để thời gian phản hồi không lộ email nào tồn tại.
    const hash = s?.password_hash ?? await (dummyHash ??= argon2.hash('no-such-user'));
    const ok = await argon2.verify(hash, body.password);
    if (!s || !s.password_hash || !ok || s.locked_at) throw new HttpError(401, 'unauthorized', 'Sai email hoặc mật khẩu');
    return sign({ kind: 'staff', id: s.id, role: s.role, vehicle_id: s.vehicle_id });
  });

  app.post('/auth/customer/otp', { config: { public: true } }, async (req, reply) => {
    z.object({ phone }).parse(req.body);
    if (env.NODE_ENV === 'production') throw otpUnavailable();
    return reply.status(204).send();
  });

  app.post('/auth/customer/verify', { config: { public: true } }, async (req) => {
    const body = z.object({ phone, code: z.string(), full_name: z.string().trim().min(1).max(200).optional() }).parse(req.body);
    if (env.NODE_ENV === 'production') throw otpUnavailable();
    if (body.code !== DEV_OTP) throw new HttpError(401, 'unauthorized', 'Mã OTP không đúng');
    const c = await prisma.customer.upsert({
      where: { phone: body.phone },
      create: { phone: body.phone, full_name: body.full_name },
      update: {},
    });
    return sign({ kind: 'customer', id: c.id, role: 'customer', vehicle_id: null });
  });

  app.get('/me', { preHandler: authenticate }, async (req) => req.principal);
}
