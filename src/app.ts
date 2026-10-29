import Fastify, { type FastifyServerOptions } from 'fastify';
import { prisma } from './db.js';
import { errorHandler } from './errors.js';
import { registerAuth } from './auth.js';
import { authRoutes } from './routes/auth.js';
import { jobRoutes } from './routes/jobs.js';
import { dispatchRoutes } from './routes/dispatch.js';
import { fieldRoutes } from './routes/field.js';
import { stockRoutes } from './routes/stock.js';
import { adminRoutes } from './routes/admin.js';
import { reportRoutes } from './routes/reports.js';

export async function buildApp(opts: FastifyServerOptions = {}) {
  const app = Fastify({ logger: { redact: ['req.headers.authorization'] }, ...opts });
  app.setErrorHandler(errorHandler);
  await registerAuth(app);

  // Mọi route phải kiểm tra vai trò, trừ route đánh dấu public hoặc của Swagger UI.
  app.addHook('onRoute', (r) => {
    const isPublic = (r.config as { public?: boolean } | undefined)?.public || r.url.startsWith('/docs');
    if (!isPublic && !r.preHandler) throw new Error(`Route ${r.method} ${r.url} thiếu kiểm tra vai trò`);
  });

  app.get('/health', { config: { public: true } }, async () => {
    await prisma.$queryRaw`SELECT 1`;
    return { status: 'ok' };
  });
  await app.register(authRoutes);
  await app.register(jobRoutes);
  await app.register(dispatchRoutes);
  await app.register(fieldRoutes);
  await app.register(stockRoutes);
  await app.register(adminRoutes);
  await app.register(reportRoutes);

  return app;
}
