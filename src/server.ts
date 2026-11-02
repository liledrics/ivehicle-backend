import { buildApp } from './app.js';
import { env } from './env.js';
import { startSweeper } from './sweeper.js';

const app = await buildApp();
await app.listen({ port: env.PORT, host: '0.0.0.0' });
const stopSweeper = startSweeper(app.log);
app.addHook('onClose', async () => stopSweeper());
