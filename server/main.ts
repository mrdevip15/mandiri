import { buildApp } from './app.js';
import { createPool } from './db.js';
import { expireAttempts } from './attempts.js';

const db = createPool();
const production = process.env.NODE_ENV === 'production' || process.argv.includes('--production');
if (production && !process.env.APP_ORIGIN) throw new Error('Isi APP_ORIGIN untuk production.');
const app = await buildApp(db, {
  production, trustProxy: process.env.TRUST_PROXY, appOrigin: new URL(process.env.APP_ORIGIN ?? 'http://localhost:5173').origin, logger: true,
});
const expiry = setInterval(() => void expireAttempts(db).catch(error => app.log.error(error)), 30_000);
expiry.unref();
app.addHook('onClose', async () => {
  clearInterval(expiry);
  await db.end();
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void app.close().catch(error => {
    app.log.error(error);
    process.exitCode = 1;
  }));
}
try {
  await app.listen({ port: Number(process.env.PORT ?? 3000), host: process.env.HOST ?? '127.0.0.1' });
} catch (error) {
  await app.close();
  throw error;
}
