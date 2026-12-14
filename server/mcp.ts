import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { tokenDigest } from './auth.js';
import type { Database } from './db.js';
import { createDraft, listPackages, readDraft, updateDraft } from './packages.js';
import { HttpError, idSchema, publicationIssues, questionSchema, settingsSchema } from './validation.js';

function draftServer(db: Database) {
  const server = new McpServer({ name: 'smarttryout-system', version: '1.0.0' }, {
    instructions: 'Buat draf paket dan soal SmartTryout. Gunakan UUID stabil per soal dan kirim revision terbaru saat memperbarui draf. Admin akan meninjau dan menerbitkan.',
  });
  const result = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] });
  const guarded = async (work: () => Promise<unknown>) => {
    try {
      return result(await work());
    } catch (error) {
      const message = error instanceof HttpError || error instanceof z.ZodError
        ? error.message : 'Operasi draf gagal.';
      return { ...result({ error: message }), isError: true };
    }
  };
  server.registerTool('list_drafts', {
    description: 'Lihat daftar draf paket.', annotations: { readOnlyHint: true },
  }, () => guarded(() => listPackages(db, true)));
  server.registerTool('create_draft', {
    description: 'Buat draf paket kosong.', inputSchema: settingsSchema,
  }, input => guarded(() => createDraft(db, { ...input, questions: [] })));
  server.registerTool('read_draft', {
    description: 'Baca isi dan revision draf.', inputSchema: { id: idSchema },
    annotations: { readOnlyHint: true },
  }, ({ id }) => guarded(() => readDraft(db, id, true)));
  server.registerTool('upsert_questions', {
    description: 'Tambah soal baru atau ganti soal berdasarkan UUID. Urutkan soal baru per bagian, gunakan nomor unik per bagian, lalu simpan revision hasil.',
    inputSchema: { id: idSchema, revision: z.number().int().positive(), questions: z.array(questionSchema).min(1).max(100) },
  }, ({ id, revision, questions }) => guarded(async () => {
    const draft = await updateDraft(db, id, revision, content => {
      const entries = new Map(content.questions.map(question => [question.id, question]));
      for (const question of questions) entries.set(question.id, question);
      const sections = Map.groupBy(entries.values(), question => question.section);
      return { ...content, questions: [...sections.values()].flat() };
    }, true);
    return { id: draft.id, revision: draft.revision, questionCount: draft.content.questions.length };
  }));
  server.registerTool('validate_draft', {
    description: 'Periksa kelengkapan draf sebelum admin meninjaunya.', inputSchema: { id: idSchema },
    annotations: { readOnlyHint: true },
  }, ({ id }) => guarded(async () => {
    const draft = await readDraft(db, id, true);
    const issues = publicationIssues(draft.content);
    return { id, revision: draft.revision, valid: issues.length === 0, issues };
  }));
  return server;
}

export function mcpRoutes(app: FastifyInstance, db: Database, appOrigin: string) {
  app.route({
    method: ['POST', 'GET', 'DELETE'],
    url: '/mcp',
    config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
    handler: async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (request.headers.origin && request.headers.origin !== appOrigin) throw new HttpError(403, 'Origin ditolak.');
      const token = /^Bearer (st_[A-Za-z0-9_-]{43})$/i.exec(request.headers.authorization ?? '')?.[1];
      if (!token || !(await db.query('SELECT 1 FROM agent_tokens WHERE token_hash = $1', [tokenDigest(token)])).rowCount) {
        reply.header('WWW-Authenticate', 'Bearer');
        throw new HttpError(401, 'Token MCP tidak valid.');
      }
      if (request.method !== 'POST') {
        return reply.code(405).header('Allow', 'POST').send({
          jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Method not allowed' },
        });
      }
      const headers = new Headers();
      for (const [name, values] of Object.entries(request.headers)) {
        for (const value of typeof values === 'string' ? [values] : values ?? []) headers.append(name, value);
      }
      const server = draftServer(db);
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined, enableJsonResponse: true,
      });
      await server.connect(transport);
      try {
        const input = new Request(new URL('/mcp', appOrigin), { method: 'POST', headers });
        const response = await transport.handleRequest(input, { parsedBody: request.body });
        response.headers.forEach((value, name) => reply.header(name, value));
        return reply.code(response.status).send(response.body ? await response.text() : undefined);
      } finally {
        await server.close();
      }
    },
  });
}
