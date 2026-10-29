import type { ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { authenticate } from '../auth.js';
import { canSee, payloadOf, subscribe } from '../events.js';

export async function eventRoutes(app: FastifyInstance) {
  const open = new Set<ServerResponse>();
  // Đóng luồng trước khi server dừng, nếu không app.close() chờ mãi các kết nối SSE.
  app.addHook('preClose', async () => { for (const res of open) res.end(); });

  // shortcut: quyền được chốt lúc kết nối; đổi vai trò hay khoá tài khoản có hiệu lực từ lần kết nối lại.
  app.get('/events', { preHandler: authenticate }, async (req, reply) => {
    const p = req.principal;
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    res.write(': connected\n\n');
    open.add(res);
    const unsubscribe = subscribe((e) => {
      if (canSee(p, e)) res.write(`event: ${e.type}\ndata: ${JSON.stringify(payloadOf(e))}\n\n`);
    });
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
    res.on('close', () => { clearInterval(ping); unsubscribe(); open.delete(res); });
  });
}
