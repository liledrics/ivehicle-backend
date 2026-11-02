import { fileURLToPath } from 'node:url';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyServerOptions } from 'fastify';
import { logPush, startNotifier, type PushProvider } from './push.js';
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
import { offerRoutes } from './routes/offers.js';
import { quoteRoutes } from './routes/quotes.js';
import { eventRoutes } from './routes/events.js';

declare module 'fastify' {
  interface FastifyInstance { routeList: { method: string; url: string }[] }
}

export async function buildApp(opts: FastifyServerOptions = {}, deps: { push?: PushProvider } = {}) {
  const app = Fastify({ logger: { redact: ['req.headers.authorization'] }, ...opts });
  app.setErrorHandler(errorHandler);
  await registerAuth(app);
  await app.register(swagger, {
    mode: 'static',
    specification: { path: fileURLToPath(new URL('../openapi.yaml', import.meta.url)), baseDir: fileURLToPath(new URL('..', import.meta.url)) },
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  // Mọi route phải kiểm tra vai trò, trừ route đánh dấu public hoặc của Swagger UI.
  const routeList: { method: string; url: string }[] = [];
  app.decorate('routeList', routeList);
  app.addHook('onRoute', (r) => {
    for (const method of [r.method].flat()) routeList.push({ method, url: r.url });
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
  await app.register(offerRoutes);
  await app.register(quoteRoutes);
  await app.register(stockRoutes);
  await app.register(adminRoutes);
  await app.register(reportRoutes);
  await app.register(eventRoutes);

  const stopNotifier = startNotifier(deps.push ?? logPush(app.log), app.log);
  app.addHook('onClose', async () => stopNotifier());

  return app;
}
