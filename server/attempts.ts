import { z } from 'zod';
import type { AttemptView, CatalogItem, PackageContent, Question, ResultRow } from '../shared/models.js';
import { transaction, type Database, type Queryable } from './db.js';
import { visiblePackage } from './package-access.js';
import { HttpError, idSchema } from './validation.js';

interface PackageMeta {
  id: string;
  published_version: number;
  legacy_level: number | null;
  diagnostic_order: number | null;
  passing_score: number | null;
  content: PackageContent;
}

interface Answer { choice: number | null; elapsedMs: number; marked?: boolean }

interface AttemptRow {
  id: string;
  package_id: string;
  user_id: string;
  started_at: Date;
  deadline: Date | null;
  completed_at: Date | null;
  points: number | null;
  max_points: number | null;
  reason: string | null;
  violations: number;
  position: number;
  answers: Record<string, Answer>;
  content: PackageContent;
  passing_score: number | null;
  read_only: boolean;
  read_only_at: Date | null;
}

const packageSelect = `SELECT p.*, v.content FROM packages p JOIN package_versions v
  ON v.package_id = p.id AND v.version = p.published_version`;
const attemptSelect = `SELECT a.*, v.content, p.passing_score,
  (a.read_only_at IS NOT NULL OR p.archived OR p.access_mode = 'disabled' OR (p.access_mode = 'token' AND NOT EXISTS (
    SELECT 1 FROM package_access_redemptions r JOIN package_access_tokens t ON t.id = r.token_id
    WHERE r.user_id = a.user_id AND t.package_id = p.id AND t.revoked_at IS NULL
  ))) AS read_only FROM attempts a
  JOIN package_versions v ON v.package_id = a.package_id AND v.version = a.version
  JOIN packages p ON p.id = a.package_id`;

async function progress(db: Queryable, userId: string) {
  const { rows } = await db.query<{
    package_id: string; legacy_level: number | null; diagnostic_order: number | null;
    passing_score: number | null; best: number | null; active: string | null; active_read_only: boolean;
  }>(`
    SELECT p.id AS package_id, p.legacy_level, p.diagnostic_order, p.passing_score, max(a.points) AS best,
      max(a.id::text) FILTER (WHERE a.completed_at IS NULL) AS active,
      COALESCE(bool_or(a.read_only_at IS NOT NULL) FILTER (WHERE a.completed_at IS NULL), false) AS active_read_only
    FROM attempts a JOIN packages p ON p.id = a.package_id
    WHERE a.user_id = $1 GROUP BY p.id
  `, [userId]);
  return rows;
}

function lockReason(pack: PackageMeta, history: Awaited<ReturnType<typeof progress>>) {
  const prior = history.find(item => item.legacy_level === (pack.legacy_level ?? 0) - 1);
  if ((pack.legacy_level ?? 0) > 1 && (!prior || (prior.best ?? 0) < (prior.passing_score ?? 8))) {
    return 'Lulus level sebelumnya untuk membuka paket ini.';
  }
  if (pack.diagnostic_order !== null) {
    const used = history.filter(item => item.diagnostic_order !== null);
    const active = used.find(item => item.active);
    if (active?.package_id === pack.id) return null;
    if (used.some(item => item.package_id === pack.id)) return 'Paket sudah pernah dikerjakan.';
    if (active || pack.diagnostic_order !== used.length + 1) return 'Selesaikan paket diagnostik sebelumnya.';
  }
  return null;
}

export function reviewQuestion(question: Question, choice: number | null, mode: PackageContent['mode']) {
  const { scoring, explanation } = question;
  const maxPoints = scoring.type === 'single' ? (mode === 'simulation' ? 5 : 1) : Math.max(...scoring.points);
  let points = 0;
  if (choice !== null) {
    points = scoring.type === 'single' ? (choice === scoring.correct ? maxPoints : 0) : scoring.points[choice];
  }
  return { scoring, explanation, points, maxPoints };
}

function viewAttempt(row: AttemptRow): AttemptView {
  const { title, mode, questions } = row.content;
  return {
    id: row.id, packageId: row.package_id, title, mode,
    startedAt: row.started_at.toISOString(), deadline: row.deadline?.toISOString() ?? null,
    completedAt: row.completed_at?.toISOString() ?? null, reason: row.reason, violations: row.violations,
    readOnly: row.read_only,
    position: row.position, passingScore: row.passing_score,
    questions: questions.map(question => {
      const { scoring: _scoring, explanation: _explanation, ...visible } = question;
      const { choice = null, elapsedMs = 0, marked = false } = row.answers[question.id] ?? {};
      return { ...visible, choice, elapsedMs, marked, review: row.completed_at || (mode === 'practice' && choice !== null)
        ? reviewQuestion(question, choice, mode) : undefined };
    }),
  };
}

async function finish(db: Queryable, row: AttemptRow, reason: 'submitted' | 'expired' | 'violations' | 'abandoned') {
  const totals = row.content.questions.reduce((sum, question) => {
    const result = reviewQuestion(question, row.answers[question.id]?.choice ?? null, row.content.mode);
    return { points: sum.points + result.points, max: sum.max + result.maxPoints };
  }, { points: 0, max: 0 });
  const { rows: [updated] } = await db.query<AttemptRow>(`
    UPDATE attempts SET completed_at = clock_timestamp(), reason = $2, points = $3, max_points = $4
    WHERE id = $1 RETURNING completed_at, reason, points, max_points
  `, [row.id, reason, totals.points, totals.max]);
  Object.assign(row, updated);
}

export async function expireAttempts(db: Database, userId?: string) {
  await transaction(db, async client => {
    const { rows } = await client.query<AttemptRow>(attemptSelect + `
      WHERE a.completed_at IS NULL AND a.read_only_at IS NULL AND a.deadline <= clock_timestamp()
      AND (p.access_mode = 'public' OR (p.access_mode = 'token' AND NOT p.archived AND EXISTS (
        SELECT 1 FROM package_access_redemptions r JOIN package_access_tokens t ON t.id = r.token_id
        WHERE r.user_id = a.user_id AND t.package_id = p.id AND t.revoked_at IS NULL
      )))
      AND ($1::uuid IS NULL OR a.user_id = $1) LIMIT 100 FOR UPDATE OF a SKIP LOCKED
    `, [userId ?? null]);
    for (const row of rows) await finish(client, row, 'expired');
  });
}

export async function catalog(db: Database, userId: string): Promise<CatalogItem[]> {
  await expireAttempts(db, userId);
  const [{ rows }, history] = await Promise.all([
    db.query<(PackageMeta & { read_only: boolean })>(`SELECT p.*, v.content,
      (p.access_mode = 'disabled' OR (p.access_mode = 'token' AND NOT EXISTS (
      SELECT 1 FROM package_access_redemptions r JOIN package_access_tokens t ON t.id = r.token_id
      WHERE r.user_id = $1 AND t.package_id = p.id AND t.revoked_at IS NULL
    ))) AS read_only FROM packages p JOIN package_versions v
      ON v.package_id = p.id AND v.version = p.published_version
      WHERE NOT p.archived AND (` + visiblePackage + ` OR EXISTS (
      SELECT 1 FROM package_access_redemptions r JOIN package_access_tokens t ON t.id = r.token_id
      WHERE r.user_id = $1 AND t.package_id = p.id
    ))` +
      ' ORDER BY p.legacy_level NULLS LAST, p.diagnostic_order NULLS LAST, p.created_at', [userId]),
    progress(db, userId),
  ]);
  return rows.map(pack => {
    const previous = history.find(item => item.package_id === pack.id);
    return { id: pack.id, title: pack.content.title, mode: pack.content.mode, durationMinutes: pack.content.durationMinutes,
      questionCount: pack.content.questions.length, lock: lockReason(pack, history),
      activeAttempt: previous?.active ?? null, best: previous?.best ?? null,
      readOnly: pack.read_only || previous?.active_read_only === true };
  });
}

export async function startAttempt(db: Database, userId: string, packageId: string) {
  await expireAttempts(db, userId);
  return transaction(db, async client => {
    await client.query('SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE', [userId]);
    const { rows: [pack] } = await client.query<PackageMeta>(
      packageSelect + ' WHERE p.id = $2 AND ' + visiblePackage + ' FOR SHARE OF p', [userId, packageId],
    );
    if (!pack) throw new HttpError(404, 'Paket tidak ditemukan.');
    const { rows: [active] } = await client.query<AttemptRow>(
      attemptSelect + ' WHERE a.user_id = $1 AND a.package_id = $2 AND a.completed_at IS NULL FOR UPDATE OF a',
      [userId, packageId],
    );
    if (active && (active.read_only_at || !active.deadline || active.deadline.getTime() > Date.now())) return viewAttempt(active);
    if (active) await finish(client, active, 'expired');
    const locked = lockReason(pack, await progress(client, userId));
    if (locked) throw new HttpError(403, locked);
    const { rows: [attempt] } = await client.query<AttemptRow>(`
      INSERT INTO attempts (user_id, package_id, version, deadline)
      VALUES ($1, $2, $3, clock_timestamp() + $4 * interval '1 minute') RETURNING *
    `, [userId, packageId, pack.published_version, pack.content.mode === 'diagnostic' ? null : pack.content.durationMinutes]);
    return viewAttempt({ ...attempt, content: pack.content, passing_score: pack.passing_score });
  });
}

export const attemptActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('answer'), questionId: idSchema, choice: z.number().int().min(0).max(4).nullable(),
    elapsedMs: z.number().int().min(0).max(604800000) }),
  z.object({ type: z.literal('timing'), questionId: idSchema, elapsedMs: z.number().int().min(0).max(604800000) }),
  z.object({ type: z.literal('mark'), questionId: idSchema, marked: z.boolean() }),
  z.object({ type: z.literal('position'), position: z.number().int().min(0) }),
  z.object({ type: z.literal('violation') }),
  z.object({ type: z.literal('submit') }),
  z.object({ type: z.literal('abandon') }),
]);

export async function attempt(db: Database, id: string, userId: string | null, action?: z.infer<typeof attemptActionSchema>) {
  return transaction(db, async client => {
    const { rows: [row] } = await client.query<AttemptRow>(attemptSelect + `
      WHERE a.id = $1 AND ($2::uuid IS NULL OR a.user_id = $2) FOR UPDATE OF a
    `, [id, userId]);
    if (!row || (!userId && !row.completed_at)) throw new HttpError(404, 'Percobaan tidak ditemukan.');
    if (action && row.read_only) throw new HttpError(403, 'Akses paket dicabut. Percobaan ini hanya dapat dilihat.');
    if (!row.completed_at && row.deadline && row.deadline.getTime() <= Date.now()) await finish(client, row, 'expired');
    if (!action || row.completed_at) return viewAttempt(row);

    if (action.type === 'answer' || action.type === 'timing' || action.type === 'mark') {
      const index = row.content.questions.findIndex(question => question.id === action.questionId);
      const question = row.content.questions[index];
      if (!question || (action.type === 'answer' && action.choice !== null && question.options[action.choice] === undefined)) {
        throw new HttpError(422, 'Pilihan jawaban tidak tersedia.');
      }
      const old = row.answers[question.id];
      const simulation = row.content.mode === 'simulation';
      if (!simulation && action.type === 'mark') throw new HttpError(422, 'Tanda soal tersedia di mode simulasi.');
      if (!simulation && old?.choice != null) return viewAttempt(row);
      if (!simulation && index !== row.position) throw new HttpError(409, 'Soal aktif sudah berubah.');
      const choice = action.type === 'answer' ? action.choice : old?.choice ?? null;
      const elapsedMs = old?.elapsedMs ?? 0;
      row.answers[question.id] = {
        choice,
        elapsedMs: action.type === 'mark' ? elapsedMs : Math.max(elapsedMs,
          Math.min(action.elapsedMs, Math.max(0, Date.now() - row.started_at.getTime()))),
        marked: action.type === 'mark' ? action.marked : old?.marked ?? false,
      };
      await client.query('UPDATE attempts SET answers = $2 WHERE id = $1', [id, row.answers]);
    } else if (action.type === 'position') {
      if (action.position >= row.content.questions.length) throw new HttpError(422, 'Nomor soal tidak tersedia.');
      if (row.content.mode !== 'simulation' && (action.position !== row.position + 1 ||
        row.answers[row.content.questions[row.position].id]?.choice == null)) return viewAttempt(row);
      row.position = action.position;
      await client.query('UPDATE attempts SET position = $2 WHERE id = $1', [id, row.position]);
    } else if (action.type === 'violation') {
      if (row.content.mode === 'practice') {
        row.violations += 1;
        await client.query('UPDATE attempts SET violations = $2 WHERE id = $1', [id, row.violations]);
        if (row.violations >= 3) await finish(client, row, 'violations');
      }
    } else {
      await finish(client, row, action.type === 'submit' ? 'submitted' : 'abandoned');
    }
    return viewAttempt(row);
  });
}

export async function results(db: Database, filter: { userId?: string; packageId?: string; search?: string; offset?: number }) {
  await expireAttempts(db, filter.userId);
  const { rows } = await db.query<ResultRow>(`
    SELECT a.id, v.content->>'title' AS title, u.name, u.email, a.completed_at AS "completedAt",
      a.points, a.max_points AS "maxPoints"
    FROM attempts a JOIN users u ON u.id = a.user_id
    JOIN package_versions v ON v.package_id = a.package_id AND v.version = a.version
    WHERE a.completed_at IS NOT NULL
      AND ($1::uuid IS NULL OR a.user_id = $1) AND ($2::uuid IS NULL OR a.package_id = $2)
      AND ($3::text IS NULL OR u.name ILIKE '%' || $3 || '%' OR u.email ILIKE '%' || $3 || '%')
    ORDER BY a.completed_at DESC, a.id DESC LIMIT 51 OFFSET $4
  `, [filter.userId ?? null, filter.packageId ?? null, filter.search ?? null, filter.offset ?? 0]);
  return { items: rows.slice(0, 50), more: rows.length > 50 };
}
