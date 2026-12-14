import { resolve } from 'node:path';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import staticFiles from '@fastify/static';
import Fastify from 'fastify';
import { z } from 'zod';
import { adminRoutes, idParams, pagination } from './admin.js';
import { attempt, attemptActionSchema, catalog, results, startAttempt } from './attempts.js';
import { authRoutes, requireUser } from './auth.js';
import { schemaVersion, type Database } from './db.js';
import { maxWorkbookBytes } from './excel.js';
import { mcpRoutes } from './mcp.js';
import { redeemPackageToken, redemptionSchema } from './package-access.js';
import { HttpError } from './validation.js';

export async function buildApp(db: Database, config: { appOrigin: string; production?: boolean; logger?: boolean; trustProxy?: string }) {
  const app = Fastify({ logger: config.logger, trustProxy: config.trustProxy ?? false, bodyLimit: 16 * 1024 * 1024 });
  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  await app.register(multipart, { limits: { files: 1, parts: 1, fileSize: maxWorkbookBytes } });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof z.ZodError) {
      return reply.code(422).send({
        error: 'Periksa input. ' + error.issues.slice(0, 5).map(issue =>
          [issue.path.join('.'), issue.message].filter(Boolean).join(' · ')).join(' / '),
      });
    }
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) request.log.error(error);
    const message = status >= 500 ? 'Terjadi kesalahan pada server.' : (error as Error).message;
    return reply.code(status).send({ error: message });
  });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff').header('Referrer-Policy', 'no-referrer');
    if (request.url.startsWith('/api/')) {
      reply.header('Cache-Control', 'no-store');
      if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && request.headers.origin &&
        request.headers.origin !== config.appOrigin) throw new HttpError(403, 'Origin ditolak.');
    }
  });

  await authRoutes(app, db, config.appOrigin.startsWith('https:'));
  adminRoutes(app, db);
  mcpRoutes(app, db, config.appOrigin);
  app.get('/api/health', async () => {
    const { rowCount } = await db.query('SELECT 1 FROM schema_migrations WHERE version = $1', [schemaVersion]);
    if (!rowCount) throw new HttpError(503, 'Database perlu dimigrasikan.');
    return { ok: true };
  });
  app.get('/api/catalog', async request => catalog(db, (await requireUser(db, request)).id));
  app.post('/api/package-access/redeem', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async request => {
    const user = await requireUser(db, request);
    return redeemPackageToken(db, user.id, redemptionSchema.parse(request.body).token);
  });
  app.post('/api/packages/:id/attempts', async request =>
    startAttempt(db, (await requireUser(db, request)).id, idParams.parse(request.params).id));
  app.get('/api/attempts/:id', async request =>
    attempt(db, idParams.parse(request.params).id, (await requireUser(db, request)).id));
  app.patch('/api/attempts/:id', async request =>
    attempt(db, idParams.parse(request.params).id, (await requireUser(db, request)).id, attemptActionSchema.parse(request.body)));
  app.get('/api/results', async request =>
    results(db, { userId: (await requireUser(db, request)).id, ...pagination.parse(request.query) }));

  if (config.production) {
    await app.register(staticFiles, { root: resolve('dist') });
    app.setNotFoundHandler((request, reply) => {
      if (request.method === 'GET' && request.headers.accept?.includes('text/html') &&
        /^\/(?:admin(?:\/.*)?|attempts\/[^/]+|results)?(?:\?.*)?$/.test(request.url)) return reply.sendFile('index.html');
      return reply.code(404).send({ error: 'Halaman tidak ditemukan.' });
    });
  }
  return app;
}
