import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AgentToken } from '../shared/models.js';
import { generateToken, requireUser, tokenDigest } from './auth.js';
import { attempt, results } from './attempts.js';
import type { Database } from './db.js';
import { readWorkbook, workbookMime, writeWorkbook } from './excel.js';
import { accessSettingsSchema, createPackageToken, listPackageTokens, revokePackageToken, setPackageAccess } from './package-access.js';
import { createDraft, listPackages, publishDraft, readDraft, updateDraft } from './packages.js';
import { contentSchema, HttpError, idSchema, settingsSchema } from './validation.js';

export const idParams = z.object({ id: idSchema });
const tokenLabelSchema = z.object({ label: z.string().trim().min(1).max(100) });
const revisionSchema = z.object({ revision: z.number().int().positive() });
export const pagination = z.object({ offset: z.coerce.number().int().min(0).max(100000).default(0) });

export function adminRoutes(app: FastifyInstance, db: Database) {
  app.register(async admin => {
    admin.addHook('preHandler', request => requireUser(db, request, true).then(() => undefined));

    admin.get('/packages', async () => listPackages(db));
    admin.post('/packages', async request => createDraft(db, { ...settingsSchema.parse(request.body), questions: [] }));
    admin.get('/packages/:id', async request => readDraft(db, idParams.parse(request.params).id));
    admin.put('/packages/:id', async request => {
      const { id } = idParams.parse(request.params);
      const { revision } = revisionSchema.parse(request.body);
      const { content } = z.object({ content: contentSchema }).parse(request.body);
      return updateDraft(db, id, revision, () => content);
    });
    admin.post('/packages/:id/publish', async request => {
      const { id } = idParams.parse(request.params);
      return publishDraft(db, id, revisionSchema.parse(request.body).revision);
    });
    admin.put('/packages/:id/access', async request =>
      setPackageAccess(db, idParams.parse(request.params).id, accessSettingsSchema.parse(request.body)));
    admin.get('/packages/:id/tokens', async request => listPackageTokens(db, idParams.parse(request.params).id));
    admin.post('/packages/:id/tokens', async request =>
      createPackageToken(db, idParams.parse(request.params).id, tokenLabelSchema.parse(request.body).label));
    admin.delete('/packages/:id/tokens/:tokenId', async request => {
      const { id, tokenId } = idParams.extend({ tokenId: idSchema }).parse(request.params);
      return revokePackageToken(db, id, tokenId);
    });
    admin.get('/packages/:id/export', async (request, reply) => {
      const { content } = await readDraft(db, idParams.parse(request.params).id);
      const fileName = content.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'paket-soal';
      return reply.type(workbookMime).header('Content-Disposition', 'attachment; filename="' + fileName + '.xlsx"')
        .send(await writeWorkbook(content));
    });
    admin.post('/import', async (request, reply) => {
      const query = z.object({
        title: settingsSchema.shape.title, durationMinutes: z.coerce.number().int().min(1).max(600).default(100),
        save: z.enum(['true', 'false']).default('false'),
      }).parse(request.query);
      const file = await request.file();
      if (!file || !file.filename.toLowerCase().endsWith('.xlsx')) throw new HttpError(422, 'Pilih file .xlsx.');
      const { content, counts, issues } = await readWorkbook(await file.toBuffer(), query.title, query.durationMinutes);
      if (!content) return reply.code(422).send({ error: 'Periksa baris yang ditandai.', counts, issues });
      if (query.save === 'true') return { draft: await createDraft(db, content), counts, issues };
      return { counts, issues };
    });

    admin.get('/results', async request => results(db, pagination.extend({
      packageId: idSchema.optional(), search: z.string().trim().max(150).optional(),
    }).parse(request.query)));
    admin.get('/results/:id', async request => attempt(db, idParams.parse(request.params).id, null));

    admin.get('/tokens', async () => {
      const { rows } = await db.query<AgentToken>('SELECT id, label, created_at AS "createdAt" FROM agent_tokens ORDER BY created_at DESC');
      return rows;
    });
    admin.post('/tokens', async request => {
      const { label } = tokenLabelSchema.parse(request.body);
      const user = await requireUser(db, request, true);
      const token = 'st_' + generateToken();
      const { rows: [record] } = await db.query<AgentToken>(
        'INSERT INTO agent_tokens (label, token_hash, created_by) VALUES ($1,$2,$3) RETURNING id,label,created_at AS "createdAt"',
        [label, tokenDigest(token), user.id],
      );
      return { ...record, token };
    });
    admin.delete('/tokens/:id', async request => {
      await db.query('DELETE FROM agent_tokens WHERE id = $1', [idParams.parse(request.params).id]);
      return { ok: true };
    });
  }, { prefix: '/api/admin' });
}
