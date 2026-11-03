import { buildApp } from './app.js';
import { env } from './env.js';
import { startSweeper } from './sweeper.js';

const app = await buildApp();
// Hook phải đăng ký trước listen; bộ quét chỉ chạy ở server thật, không chạy trong test.
let stopSweeper = () => {};
app.addHook('onClose', async () => stopSweeper());
await app.listen({ port: env.PORT, host: '0.0.0.0' });
stopSweeper = startSweeper(app.log);
