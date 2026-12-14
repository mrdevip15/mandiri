import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { PackageAccess, PackageToken } from '../shared/models.js';
import { tokenDigest } from './auth.js';
import { transaction, type Database, type Queryable } from './db.js';
import { HttpError } from './validation.js';

export const accessSettingsSchema = z.object({
  archived: z.boolean().optional(),
  accessMode: z.enum(['public', 'token', 'disabled']).optional(),
}).refine(input => input.archived !== undefined || input.accessMode !== undefined, 'Pilih pengaturan yang ingin disimpan.');

export const redemptionSchema = z.object({
  token: z.string().trim().toUpperCase().regex(/^ST-[0-9A-F]{20}$/, 'Format token paket tidak valid.'),
});

export const visiblePackage = `
  NOT p.archived AND (p.access_mode = 'public' OR (p.access_mode = 'token' AND EXISTS (
    SELECT 1 FROM package_access_redemptions r
    JOIN package_access_tokens t ON t.id = r.token_id
    WHERE r.user_id = $1 AND t.package_id = p.id AND t.revoked_at IS NULL
  )))
`;

export async function setPackageAccess(db: Queryable, id: string, access: Partial<PackageAccess>) {
  const { rows: [updated] } = await db.query<PackageAccess>(`
    UPDATE packages SET archived = COALESCE($2, archived), access_mode = COALESCE($3, access_mode) WHERE id = $1
    RETURNING archived, access_mode AS "accessMode"
  `, [id, access.archived, access.accessMode]);
  if (!updated) throw new HttpError(404, 'Paket tidak ditemukan.');
  return updated;
}

export async function listPackageTokens(db: Queryable, id: string) {
  const { rows } = await db.query<PackageToken>(`
    SELECT t.id, t.label, t.created_at AS "createdAt", t.revoked_at AS "revokedAt", count(r.user_id)::int AS redemptions
    FROM package_access_tokens t LEFT JOIN package_access_redemptions r ON r.token_id = t.id
    WHERE t.package_id = $1 GROUP BY t.id ORDER BY t.created_at DESC, t.id DESC
  `, [id]);
  return rows;
}

export async function createPackageToken(db: Queryable, id: string, label: string) {
  const token = 'ST-' + randomBytes(10).toString('hex').toUpperCase();
  const { rows: [record] } = await db.query<PackageToken>(`
    INSERT INTO package_access_tokens (package_id, label, token_hash)
    SELECT id, $2, $3 FROM packages WHERE id = $1 AND NOT archived AND access_mode = 'token' FOR SHARE
    RETURNING id, label, created_at AS "createdAt", revoked_at AS "revokedAt", 0 AS redemptions
  `, [id, label, tokenDigest(token)]);
  if (!record) throw new HttpError(409, 'Aktifkan akses token pada paket untuk membuat token.');
  return { ...record, token };
}

export async function revokePackageToken(db: Database, packageId: string, tokenId: string) {
  return transaction(db, async client => {
    const { rowCount } = await client.query(`
      UPDATE package_access_tokens SET revoked_at = COALESCE(revoked_at, now())
      WHERE package_id = $1 AND id = $2
    `, [packageId, tokenId]);
    if (!rowCount) throw new HttpError(404, 'Token paket tidak ditemukan.');
    await client.query(`
      UPDATE attempts a SET read_only_at = COALESCE(a.read_only_at, now())
      FROM package_access_redemptions r
      WHERE r.token_id = $1 AND r.user_id = a.user_id AND a.package_id = $2 AND a.completed_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM package_access_redemptions other_r
          JOIN package_access_tokens other_t ON other_t.id = other_r.token_id
          WHERE other_r.user_id = a.user_id AND other_t.package_id = a.package_id AND other_t.revoked_at IS NULL
        )
    `, [tokenId, packageId]);
    return { ok: true };
  });
}

export async function redeemPackageToken(db: Database, userId: string, token: string) {
  return transaction(db, async client => {
    const { rows: [match] } = await client.query<{ id: string; package_id: string; title: string }>(`
      SELECT t.id, p.id AS package_id, v.content->>'title' AS title
      FROM package_access_tokens t JOIN packages p ON p.id = t.package_id
      JOIN package_versions v ON v.package_id = p.id AND v.version = p.published_version
      WHERE t.token_hash = $1 AND t.revoked_at IS NULL AND NOT p.archived AND p.access_mode = 'token'
      FOR SHARE OF p, t
    `, [tokenDigest(token)]);
    if (!match) throw new HttpError(404, 'Token paket tidak aktif atau paket belum terbit.');
    await client.query(`
      INSERT INTO package_access_redemptions (token_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING
    `, [match.id, userId]);
    return { packageId: match.package_id, title: match.title };
  });
}
