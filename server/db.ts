import dotenv from 'dotenv';
import pg from 'pg';
import type { PoolClient } from 'pg';

dotenv.config({ quiet: true });

export function createPool(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new Error('Isi DATABASE_URL terlebih dahulu.');
  return new pg.Pool({ connectionString });
}

export type Database = ReturnType<typeof createPool>;
export type Queryable = Database | PoolClient;

export async function transaction<T>(database: Database, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await database.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

const initialSchema = `
  CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    email text UNIQUE NOT NULL,
    password_hash text NOT NULL,
    role text NOT NULL DEFAULT 'participant' CHECK (role IN ('participant', 'admin')),
    andi_access boolean NOT NULL DEFAULT false
  );
  CREATE TABLE sessions (
    token_hash text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
  );
  CREATE TABLE packages (
    id uuid PRIMARY KEY,
    seed_key text UNIQUE,
    legacy_level integer,
    diagnostic_order integer,
    restricted boolean NOT NULL DEFAULT false,
    passing_score integer,
    draft jsonb,
    revision integer NOT NULL DEFAULT 1,
    published_version integer,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE package_versions (
    package_id uuid NOT NULL REFERENCES packages(id),
    version integer NOT NULL,
    content jsonb NOT NULL,
    PRIMARY KEY (package_id, version)
  );
  CREATE TABLE attempts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id),
    package_id uuid NOT NULL,
    version integer NOT NULL,
    started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    deadline timestamptz,
    completed_at timestamptz,
    reason text,
    points integer,
    max_points integer,
    violations integer NOT NULL DEFAULT 0,
    position integer NOT NULL DEFAULT 0,
    answers jsonb NOT NULL DEFAULT '{}',
    FOREIGN KEY (package_id, version) REFERENCES package_versions (package_id, version)
  );
  CREATE UNIQUE INDEX attempt_active ON attempts (user_id, package_id) WHERE completed_at IS NULL;
  CREATE INDEX attempt_user_history ON attempts (user_id, completed_at DESC);
  CREATE INDEX attempt_deadlines ON attempts (deadline) WHERE completed_at IS NULL AND deadline IS NOT NULL;
  CREATE INDEX attempt_results ON attempts (completed_at DESC) WHERE completed_at IS NOT NULL;
  CREATE TABLE agent_tokens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    label text NOT NULL,
    token_hash text UNIQUE NOT NULL,
    created_by uuid NOT NULL REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now()
  );
`;

const packageAccessSchema = `
  ALTER TABLE packages
    ADD COLUMN archived boolean NOT NULL DEFAULT false,
    ADD COLUMN access_mode text NOT NULL DEFAULT 'public' CHECK (access_mode IN ('public', 'token'));
  UPDATE packages SET archived = true WHERE seed_key IN ('akmil', 'latihan-andi-1');

  CREATE TABLE package_access_tokens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    package_id uuid NOT NULL REFERENCES packages(id),
    label text NOT NULL,
    token_hash text NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz
  );
  CREATE INDEX package_access_tokens_package ON package_access_tokens (package_id);
  CREATE TABLE package_access_redemptions (
    token_id uuid NOT NULL REFERENCES package_access_tokens(id),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (token_id, user_id)
  );
  CREATE INDEX package_access_redemptions_user ON package_access_redemptions (user_id, token_id);
`;

const disabledPackageSchema = `
  ALTER TABLE packages DROP CONSTRAINT packages_access_mode_check;
  ALTER TABLE packages ADD CONSTRAINT packages_access_mode_check
    CHECK (access_mode IN ('public', 'token', 'disabled'));
`;

const frozenAttemptsSchema = `
  ALTER TABLE attempts ADD COLUMN read_only_at timestamptz;
`;

export const schemaVersion = 4;

export async function migrate(database: Database) {
  await transaction(database, async client => {
    await client.query('SELECT pg_advisory_xact_lock(6149281)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY)');
    const { rows } = await client.query<{ version: number }>('SELECT version FROM schema_migrations');
    const applied = new Set(rows.map(row => row.version));
    for (const [index, sql] of [initialSchema, packageAccessSchema, disabledPackageSchema, frozenAttemptsSchema].entries()) {
      const version = index + 1;
      if (applied.has(version)) continue;
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [version]);
    }
  });
}
