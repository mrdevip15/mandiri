import { createHash, randomBytes } from 'node:crypto';
import { hash, verify } from 'argon2';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { User } from '../shared/models.js';
import type { Database } from './db.js';
import { emailSchema, HttpError, passwordSchema } from './validation.js';

const sessionCookie = 'smarttryout_session';
const sessionSeconds = 60 * 60 * 24 * 14;
export const tokenDigest = (token: string) => createHash('sha256').update(token).digest('hex');
export const generateToken = () => randomBytes(32).toString('base64url');

export async function requireUser(db: Database, request: FastifyRequest, admin = false) {
  const token = request.cookies[sessionCookie];
  if (!token) throw new HttpError(401, 'Silakan masuk terlebih dahulu.');
  const { rows: [user] } = await db.query<User>(`
    SELECT u.id, u.name, u.email, u.role FROM users u
    JOIN sessions s ON s.user_id = u.id
    WHERE s.token_hash = $1 AND s.expires_at > now()
  `, [tokenDigest(token)]);
  if (!user) throw new HttpError(401, 'Sesi berakhir. Silakan masuk kembali.');
  if (admin && user.role !== 'admin') throw new HttpError(403, 'Halaman ini khusus admin.');
  return user;
}

const credentialSchema = z.object({ email: emailSchema, password: passwordSchema });
const signupSchema = credentialSchema.extend({ name: z.string().trim().min(1, 'Isi nama peserta.').max(100) });

export async function authRoutes(app: FastifyInstance, db: Database, secure: boolean) {
  const dummyHash = await hash(generateToken());
  const options = { config: { rateLimit: { max: 8, timeWindow: '1 minute' } } };

  async function session(request: FastifyRequest, reply: FastifyReply, user: User) {
    const previous = request.cookies[sessionCookie];
    if (previous) await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenDigest(previous)]);
    const token = generateToken();
    await db.query('INSERT INTO sessions VALUES ($1,$2,now() + $3 * interval \'1 second\')',
      [tokenDigest(token), user.id, sessionSeconds]);
    reply.setCookie(sessionCookie, token, {
      path: '/', httpOnly: true, sameSite: 'lax', secure, maxAge: sessionSeconds,
    });
    return { user };
  }

  app.post('/api/auth/signup', options, async (request, reply) => {
    const { name, email, password } = signupSchema.parse(request.body);
    const { rows: [user] } = await db.query<User>(
      `INSERT INTO users (name, email, password_hash) VALUES ($1,$2,$3)
       ON CONFLICT (email) DO NOTHING RETURNING id, name, email, role`,
      [name, email, await hash(password)],
    );
    if (!user) throw new HttpError(409, 'Email sudah terdaftar.');
    reply.code(201);
    return session(request, reply, user);
  });

  app.post('/api/auth/login', options, async (request, reply) => {
    const { email, password } = credentialSchema.parse(request.body);
    const { rows: [user] } = await db.query<User & { password_hash: string }>(
      'SELECT id, name, email, role, password_hash FROM users WHERE email = $1', [email],
    );
    const valid = await verify(user?.password_hash ?? dummyHash, password);
    if (!user || !valid) throw new HttpError(401, 'Email atau password salah.');
    const { password_hash: _, ...profile } = user;
    return session(request, reply, profile);
  });

  app.get('/api/auth/me', async request => ({ user: await requireUser(db, request) }));
  app.post('/api/auth/logout', async (request, reply) => {
    const token = request.cookies[sessionCookie];
    if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenDigest(token)]);
    reply.clearCookie(sessionCookie, { path: '/', secure, httpOnly: true, sameSite: 'lax' });
    return { ok: true };
  });
}
