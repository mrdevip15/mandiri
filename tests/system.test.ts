import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { hash } from 'argon2';
import ExcelJS from 'exceljs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { buildApp } from '../server/app.js';
import { createPool, migrate } from '../server/db.js';
import { readWorkbook, writeWorkbook } from '../server/excel.js';
import type { AdminPackage, AttemptView, CatalogItem, Draft, PackageToken, Question, ResultRow } from '../shared/models.js';

const run = promisify(execFile);
const sampleFile = 'data/soal-kedinasan-01-super.xlsx';

test('the supplied workbook round-trips with all scoring methods, options and image references', async () => {
  const parsed = await readWorkbook(await readFile(sampleFile), 'Kedinasan 01 SUPER', 100);
  assert.deepEqual(parsed.issues, []);
  assert.deepEqual(parsed.counts.map(item => item.count), [30, 35, 45]);
  assert.ok(parsed.content);
  assert.equal(parsed.content.questions[17].options.length, 4);
  assert.equal(parsed.content.questions.filter(question => question.images.length).length, 5);
  const repeated = await readWorkbook(await writeWorkbook(parsed.content), parsed.content.title, 100);
  assert.deepEqual(repeated.issues, []);
  const withoutIds = (questions: Question[]) => questions.map(({ id: _, ...question }) => question);
  assert.deepEqual(withoutIds(repeated.content!.questions), withoutIds(parsed.content.questions));
});

test('a workbook with a key pointing to an empty option pinpoints the sheet, row and column', async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('TWK');
  sheet.addRow(['No', 'Soal', 'A', 'B', 'C', 'D', 'E', 'Kunci']);
  sheet.addRow([1, 'Soal uji', 'Pertama', 'Kedua', '', '', '', 'E']);
  const parsed = await readWorkbook(Buffer.from(await workbook.xlsx.writeBuffer()), 'Paket uji', 10);
  assert.equal(parsed.content, null);
  assert.deepEqual(parsed.issues, [{ sheet: 'TWK', row: 2, column: 'Kunci', message: 'Kunci menunjuk opsi kosong.' }]);
});

test('PostgreSQL supports the end-to-end SmartTryout flow', { skip: !process.env.TEST_DATABASE_URL, timeout: 30_000 }, async () => {
  const connection = process.env.TEST_DATABASE_URL!;
  const schema = 'smarttryout_test_' + randomUUID().replaceAll('-', '');
  const control = createPool(connection);
  await control.query('CREATE SCHEMA ' + schema);
  const databaseUrl = new URL(connection);
  databaseUrl.searchParams.set('options', '-c search_path=' + schema);
  const db = createPool(databaseUrl.href);
  const origin = 'https://smarttryout.example';
  let app: Awaited<ReturnType<typeof buildApp>> | undefined;

  try {
    await migrate(db);
    await migrate(db);
    await run(process.execPath, ['--import', 'tsx', 'server/cli.ts', 'seed'], {
      env: { ...process.env, DATABASE_URL: databaseUrl.href },
    });
    await run(process.execPath, ['--import', 'tsx', 'server/cli.ts', 'seed'], {
      env: { ...process.env, DATABASE_URL: databaseUrl.href },
    });
    await db.query("INSERT INTO users (name,email,password_hash,role) VALUES ('Admin','admin@example.test',$1,'admin')",
      [await hash('admin-password')]);
    app = await buildApp(db, { appOrigin: origin });
    const server = app;

    async function request(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, cookie?: string, payload?: object, status = 200) {
      const response = await server.inject({ method, url, headers: cookie ? { cookie, origin } : { origin }, payload });
      assert.equal(response.statusCode, status, response.body.slice(0, 400));
      return response;
    }

    const cookieOf = (response: Awaited<ReturnType<typeof request>>) => String(response.headers['set-cookie']).split(';')[0];
    const login = await request('POST', '/api/auth/login', undefined, { email: 'admin@example.test', password: 'admin-password' });
    assert.match(String(login.headers['set-cookie']), /HttpOnly.*Secure/);
    const admin = cookieOf(login);
    const signup = await request('POST', '/api/auth/signup', undefined, {
      name: 'Peserta', email: 'PESERTA@example.test', password: 'peserta-password', role: 'admin',
    }, 201);
    assert.equal(signup.json().user.role, 'participant');
    assert.equal(signup.json().user.email, 'peserta@example.test');
    const participant = cookieOf(signup);
    const second = cookieOf(await request('POST', '/api/auth/signup', undefined, {
      name: 'Peserta Dua', email: 'dua@example.test', password: 'peserta-password',
    }, 201));

    await request('GET', '/api/admin/packages', participant, undefined, 403);
    const seeded = (await request('GET', '/api/admin/packages', admin)).json<AdminPackage[]>();
    assert.equal(seeded.length, 13);
    const archived = seeded.filter(item => item.archived);
    assert.deepEqual(archived.map(item => item.title).sort(), ['Latihan Andi 1', 'Paket AKMIL']);
    const initialCatalog = (await request('GET', '/api/catalog', participant)).json<CatalogItem[]>();
    for (const item of archived) {
      assert.equal(initialCatalog.some(visible => visible.id === item.id), false);
      await request('POST', '/api/packages/' + item.id + '/attempts', participant, undefined, 404);
    }
    assert.equal(seeded.filter(item => item.published).reduce((sum, item) => sum + item.questionCount, 0), 331);
    const kedinasan = seeded.find(item => item.title === 'Kedinasan 01 SUPER')!;
    assert.equal(kedinasan.published, false);
    const download = await request('GET', '/api/admin/packages/' + kedinasan.id + '/export', admin);
    const parsed = await readWorkbook(download.rawPayload, 'Kedinasan', 100);
    assert.equal(parsed.content?.questions.length, 110);

    const form = new FormData();
    form.append('workbook', new Blob([await readFile(sampleFile)]), 'kedinasan.xlsx');
    const address = await server.listen({ host: '127.0.0.1', port: 0 });
    const imported = await fetch(address + '/api/admin/import?title=Hasil+impor&save=true', {
      method: 'POST', headers: { cookie: admin, origin }, body: form,
    });
    assert.equal(imported.status, 200);
    const importedDraft: Draft = (await imported.json()).draft;
    assert.equal(importedDraft.content.questions.length, 110);

    const accessUrl = '/api/admin/packages/' + importedDraft.id;
    const startPrivate = '/api/packages/' + importedDraft.id + '/attempts';
    const redeemUrl = '/api/package-access/redeem';
    await request('PUT', accessUrl + '/access', participant, { accessMode: 'token' }, 403);
    await request('PUT', accessUrl + '/access', admin, { accessMode: 'token' });
    const invite = (await request('POST', accessUrl + '/tokens', admin, { label: 'Kelas A' }))
      .json<PackageToken & { token: string }>();
    await request('POST', redeemUrl, participant, { token: invite.token }, 404);
    await request('POST', accessUrl + '/publish', admin, { revision: importedDraft.revision });
    const canSeePrivate = async (cookie: string) => (await request('GET', '/api/catalog', cookie))
      .json<CatalogItem[]>().some(item => item.id === importedDraft.id);
    assert.equal(await canSeePrivate(participant), false);
    await request('POST', startPrivate, participant, undefined, 404);
    await request('POST', redeemUrl, undefined, { token: invite.token }, 401);
    await request('POST', redeemUrl, participant, { token: invite.token.toLowerCase() });
    await request('POST', redeemUrl, participant, { token: invite.token });
    assert.equal(await canSeePrivate(participant), true);
    assert.equal(await canSeePrivate(second), false);
    await request('POST', startPrivate, participant);
    const tokens = (await request('GET', accessUrl + '/tokens', admin)).json<PackageToken[]>();
    assert.equal(tokens[0].redemptions, 1);
    assert.equal('token' in tokens[0], false);
    const backup = (await request('POST', accessUrl + '/tokens', admin, { label: 'Kelas B' }))
      .json<PackageToken & { token: string }>();
    await request('POST', redeemUrl, second, { token: invite.token });
    await request('POST', redeemUrl, second, { token: backup.token });
    await request('DELETE', accessUrl + '/tokens/' + invite.id, admin);
    assert.equal(await canSeePrivate(participant), false);
    assert.equal(await canSeePrivate(second), true);
    await request('POST', startPrivate, participant, undefined, 404);
    await request('POST', redeemUrl, participant, { token: invite.token }, 404);
    await request('PUT', accessUrl + '/access', admin, { archived: true });
    assert.equal(await canSeePrivate(second), false);
    await request('POST', redeemUrl, second, { token: backup.token }, 404);
    await request('PUT', accessUrl + '/access', admin, { archived: false });
    assert.equal(await canSeePrivate(second), true);
    assert.equal(await canSeePrivate(participant), false);
    await request('PUT', accessUrl + '/access', admin, { accessMode: 'disabled' });
    assert.equal(await canSeePrivate(second), false);
    await request('POST', startPrivate, second, undefined, 404);
    await request('POST', redeemUrl, second, { token: backup.token }, 404);
    await request('PUT', accessUrl + '/access', admin, { accessMode: 'token' });
    assert.equal(await canSeePrivate(second), true);
    await request('PUT', accessUrl + '/access', admin, { accessMode: 'public' });
    assert.equal(await canSeePrivate(participant), true);

    const { token, id: tokenId } = (await request('POST', '/api/admin/tokens', admin, { label: 'Agent uji' })).json();
    const client = new Client({ name: 'smarttryout-test', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(address + '/mcp'), {
      requestInit: { headers: { authorization: 'Bearer ' + token } },
    }));
    const tools = await client.listTools();
    assert.equal(tools.tools.some(tool => tool.name.includes('publish')), false);
    async function call(name: string, args: Record<string, unknown>) {
      const response = await client.callTool({ name, arguments: args });
      assert.equal(response.isError, undefined, JSON.stringify(response));
      return JSON.parse((response.content as { text: string }[])[0].text);
    }

    let draft: Draft = await call('create_draft', { title: 'Paket dari AI', mode: 'simulation', durationMinutes: 5 });
    const weighted: Question = { id: randomUUID(), number: 1, section: 'TKP', text: 'Pilih jawaban.',
      options: ['A', 'B', 'C', 'D', 'E'], scoring: { type: 'weighted', points: [5, 4, 3, 2, 1] }, images: [] };
    const single: Question = { id: randomUUID(), number: 1, section: 'TIU', text: 'Pilih A.',
      options: ['A', 'B'], scoring: { type: 'single', correct: 0 }, images: [] };
    const batch = await call('upsert_questions', { id: draft.id, revision: draft.revision, questions: [weighted, single] });
    assert.equal(batch.questionCount, 2);
    assert.equal((await call('validate_draft', { id: draft.id })).valid, true);
    const participantCatalog = async () => (await request('GET', '/api/catalog', participant)).json<CatalogItem[]>();
    assert.equal((await participantCatalog()).some(item => item.id === draft.id || item.id === kedinasan.id), false);
    draft = (await request('POST', '/api/admin/packages/' + draft.id + '/publish', admin, { revision: batch.revision })).json<Draft>();
    assert.ok((await participantCatalog()).some(item => item.id === draft.id));

    const started = (await request('POST', '/api/packages/' + draft.id + '/attempts', participant)).json<AttemptView>();
    const attemptUrl = '/api/attempts/' + started.id;
    await request('GET', attemptUrl, second, undefined, 404);
    assert.equal(started.questions[0].marked, false);
    const mark = { type: 'mark', questionId: weighted.id, marked: true };
    await request('PATCH', attemptUrl, second, mark, 404);
    await request('PATCH', attemptUrl, participant, { ...mark, questionId: randomUUID() }, 422);
    const marked = (await request('PATCH', attemptUrl, participant, mark)).json<AttemptView>();
    assert.equal(marked.questions[0].marked, true);
    assert.equal(marked.questions[0].choice, null);
    await request('POST', '/api/auth/logout', participant);
    await request('GET', attemptUrl, participant, undefined, 401);
    const newSession = cookieOf(await request('POST', '/api/auth/login', undefined,
      { email: 'peserta@example.test', password: 'peserta-password' }));
    await request('PATCH', attemptUrl, newSession, { type: 'answer', questionId: weighted.id, choice: 2, elapsedMs: 10 });
    let attempt = (await request('POST', '/api/packages/' + draft.id + '/attempts', newSession)).json<AttemptView>();
    assert.equal(attempt.id, started.id);
    assert.equal(attempt.questions[0].choice, 2);
    assert.equal(attempt.questions[0].marked, true);
    const unmarked = (await request('PATCH', attemptUrl, newSession, { ...mark, marked: false })).json<AttemptView>();
    assert.equal(unmarked.questions[0].marked, false);
    assert.equal(unmarked.questions[0].choice, 2);
    await request('PATCH', attemptUrl, newSession, mark);
    assert.equal(attempt.questions[0].review, undefined);
    await request('PATCH', attemptUrl, newSession, { type: 'answer', questionId: weighted.id, choice: 1, elapsedMs: 15 });

    const revision = (await request('PUT', '/api/admin/packages/' + draft.id, admin, {
      revision: draft.revision, content: { ...draft.content, questions: [{ ...weighted, scoring: { type: 'weighted', points: [4, 1, 3, 2, 5] } }, single] },
    })).json<Draft>();
    await request('POST', '/api/admin/packages/' + draft.id + '/publish', admin, { revision: revision.revision });
    attempt = (await request('PATCH', attemptUrl, newSession, { type: 'submit' })).json<AttemptView>();
    assert.equal(attempt.questions[0].review?.points, 4);
    assert.equal(attempt.questions[0].marked, true);
    assert.equal(attempt.questions[1].review?.points, 0);
    const retried = (await request('PATCH', attemptUrl, newSession, { type: 'submit' })).json<AttemptView>();
    assert.equal(retried.completedAt, attempt.completedAt);
    const report = (await request('GET', '/api/admin/results?search=peserta%40example.test', admin)).json<{ items: ResultRow[] }>();
    assert.equal(report.items.length, 1);
    assert.equal(report.items[0].points, 4);
    await request('GET', '/api/admin/results/' + started.id, admin);

    const timed = (await request('POST', '/api/packages/' + draft.id + '/attempts', newSession)).json<AttemptView>();
    await db.query('UPDATE attempts SET deadline = clock_timestamp() - interval \'1 second\' WHERE id = $1', [timed.id]);
    const late = (await request('PATCH', '/api/attempts/' + timed.id, newSession, {
      type: 'answer', questionId: weighted.id, choice: 0, elapsedMs: 5,
    })).json<AttemptView>();
    assert.equal(late.reason, 'expired');
    assert.equal(late.questions[0].choice, null);
    const lateMark = (await request('PATCH', '/api/attempts/' + timed.id, newSession, mark)).json<AttemptView>();
    assert.equal(lateMark.questions[0].marked, false);

    const available = (await request('GET', '/api/catalog', newSession)).json<CatalogItem[]>();
    const first = available.find(item => item.title === 'Latihan Level 1')!;
    const secondLevel = available.find(item => item.title === 'Latihan Level 2')!;
    await request('POST', '/api/packages/' + secondLevel.id + '/attempts', newSession, undefined, 403);
    const trial = (await request('POST', '/api/packages/' + first.id + '/attempts', newSession)).json<AttemptView>();
    await request('PATCH', '/api/attempts/' + trial.id, newSession, {
      type: 'mark', questionId: trial.questions[0].id, marked: true,
    }, 422);
    const practiceDraft = (await request('GET', '/api/admin/packages/' + first.id, admin)).json<Draft>();
    for (const [index, question] of practiceDraft.content.questions.slice(0, 8).entries()) {
      assert.equal(question.scoring.type, 'single');
      const answered = (await request('PATCH', '/api/attempts/' + trial.id, newSession, {
        type: 'answer', questionId: question.id, choice: question.scoring.correct, elapsedMs: 4,
      })).json<AttemptView>();
      assert.equal(answered.questions[index].review?.points, 1);
      await request('PATCH', '/api/attempts/' + trial.id, newSession, { type: 'position', position: index + 1 });
    }
    await request('PATCH', '/api/attempts/' + trial.id, newSession, { type: 'submit' });
    const nextLevel = (await request('POST', '/api/packages/' + secondLevel.id + '/attempts', newSession)).json<AttemptView>();
    for (let count = 1; count <= 3; count += 1) {
      const marked = (await request('PATCH', '/api/attempts/' + nextLevel.id, newSession, { type: 'violation' })).json<AttemptView>();
      assert.equal(marked.violations, count);
      assert.equal(marked.reason, count === 3 ? 'violations' : null);
    }

    const diagnostics = available.filter(item => item.mode === 'diagnostic');
    assert.equal(diagnostics.length, 5);
    for (const item of diagnostics) {
      const started = (await request('POST', '/api/packages/' + item.id + '/attempts', newSession)).json<AttemptView>();
      assert.equal(started.deadline, null);
      assert.equal(started.questions[0].review, undefined);
      await request('PATCH', '/api/attempts/' + started.id, newSession, { type: 'submit' });
    }
    await request('POST', '/api/packages/' + diagnostics[0].id + '/attempts', newSession, undefined, 403);

    await request('DELETE', '/api/admin/tokens/' + tokenId, admin);
    await assert.rejects(client.listTools(), /Token MCP tidak valid/);
    const revoked = await fetch(address + '/mcp', { headers: { authorization: 'Bearer ' + token } });
    assert.equal(revoked.status, 401);
    await client.close();
  } finally {
    await app?.close();
    await db.end();
    await control.query('DROP SCHEMA ' + schema + ' CASCADE');
    await control.end();
  }
});
