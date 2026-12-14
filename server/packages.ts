import { randomUUID } from 'node:crypto';
import type { AdminPackage, Draft, PackageAccessMode, PackageContent } from '../shared/models.js';
import { transaction, type Database, type Queryable } from './db.js';
import { contentSchema, HttpError, publicationIssues } from './validation.js';

interface PackageRow {
  id: string;
  archived: boolean;
  access_mode: PackageAccessMode;
  draft: PackageContent | null;
  revision: number;
  published_version: number | null;
  published_content: PackageContent | null;
}

const selectPackage = `
  SELECT p.*, v.content AS published_content
  FROM packages p LEFT JOIN package_versions v
    ON v.package_id = p.id AND v.version = p.published_version
`;

async function getPackage(db: Queryable, id: string, lock = false) {
  const { rows: [row] } = await db.query<PackageRow>(
    selectPackage + ' WHERE p.id = $1' + (lock ? ' FOR UPDATE OF p' : ''), [id],
  );
  if (!row) throw new HttpError(404, 'Paket tidak ditemukan.');
  return row;
}

function toDraft(row: PackageRow): Draft {
  return {
    id: row.id, content: (row.draft ?? row.published_content)!,
    revision: row.revision, archived: row.archived, accessMode: row.access_mode, published: row.published_version !== null, hasDraft: row.draft !== null,
  };
}

export async function listPackages(db: Queryable, draftsOnly = false): Promise<AdminPackage[]> {
  const { rows } = await db.query<PackageRow>(selectPackage +
    (draftsOnly ? ' WHERE p.draft IS NOT NULL AND NOT p.archived' : '') + ` ORDER BY (p.draft IS NULL), COALESCE(p.draft, v.content)->>'title', p.id`);
  return rows.map(row => {
    const draft = toDraft(row);
    return { id: row.id, title: draft.content.title, mode: draft.content.mode,
      archived: draft.archived, accessMode: draft.accessMode, published: draft.published, hasDraft: draft.hasDraft, questionCount: draft.content.questions.length };
  });
}

export async function readDraft(db: Queryable, id: string, draftsOnly = false) {
  const row = await getPackage(db, id);
  if (draftsOnly && (!row.draft || row.archived)) throw new HttpError(404, 'Draf tidak ditemukan.');
  return toDraft(row);
}

export async function createDraft(db: Queryable, content: PackageContent) {
  const validated = contentSchema.parse(content);
  const id = randomUUID();
  await db.query('INSERT INTO packages (id, draft) VALUES ($1, $2)', [id, validated]);
  return { id, content: validated, revision: 1, published: false, hasDraft: true, archived: false, accessMode: 'public' } satisfies Draft;
}

export async function updateDraft(db: Database, id: string, revision: number,
  update: (content: PackageContent) => PackageContent, draftsOnly = false) {
  return transaction(db, async client => {
    const row = await getPackage(client, id, true);
    if (draftsOnly && (!row.draft || row.archived)) throw new HttpError(404, 'Draf tidak ditemukan.');
    if (row.revision !== revision) throw new HttpError(409, 'Paket sudah berubah. Muat ulang sebelum menyimpan.');
    const content = contentSchema.parse(update(toDraft(row).content));
    await client.query('UPDATE packages SET draft = $2, revision = revision + 1 WHERE id = $1', [id, content]);
    return toDraft({ ...row, draft: content, revision: revision + 1 });
  });
}

export async function publishDraft(db: Database, id: string, revision: number) {
  return transaction(db, async client => {
    const row = await getPackage(client, id, true);
    if (row.revision !== revision) throw new HttpError(409, 'Paket sudah berubah. Muat ulang sebelum menerbitkan.');
    if (row.archived) throw new HttpError(409, 'Pulihkan paket dari arsip sebelum menerbitkannya.');
    if (!row.draft) return toDraft(row);
    const content = contentSchema.parse(row.draft);
    const issues = publicationIssues(content);
    if (issues.length) throw new HttpError(422, issues.join(' '));
    const version = (row.published_version ?? 0) + 1;
    await client.query('INSERT INTO package_versions VALUES ($1, $2, $3)', [id, version, content]);
    await client.query('UPDATE packages SET draft = NULL, published_version = $2, revision = revision + 1 WHERE id = $1', [id, version]);
    return toDraft({ ...row, draft: null, published_content: content, published_version: version, revision: revision + 1 });
  });
}
