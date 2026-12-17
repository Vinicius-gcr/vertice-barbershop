import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import bcrypt from 'bcryptjs';
import { withContext } from './db';
import { forbidden, unauthorized } from './errors';
import type { AuthState, Role } from '@/types';

export const SESSION_COOKIE = 'vertice_session';
const SESSION_TTL_DAYS = 7;
const BCRYPT_ROUNDS = 12;

export const EMPTY_AUTH: AuthState = { userId: null, role: 'anon', sessionId: null, user: null };

export function generateSessionToken() {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export function hashPassword(password: string) {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}

export async function getAuth(): Promise<AuthState> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token || token.length < 24) return EMPTY_AUTH;
  try {
    const row = await withContext({ userId: null, role: 'anon' }, async (client) => {
      const result = await client.query<{
        session_id: string; user_id: string; name: string; email: string; phone: string | null;
        role: Role; active: boolean; expires_at: Date;
      }>('select * from auth_session_lookup($1)', [hashToken(token)]);
      return result.rows[0] ?? null;
    });
    if (!row || !row.active) return EMPTY_AUTH;
    return {
      userId: row.user_id,
      role: row.role,
      sessionId: row.session_id,
      user: { id: row.user_id, name: row.name, email: row.email, phone: row.phone, role: row.role },
    };
  } catch (error) {
    console.error('[auth] falha ao validar sessão', error);
    return EMPTY_AUTH;
  }
}

export async function requireAuth(roles?: Role[]): Promise<AuthState & { user: NonNullable<AuthState['user']> }> {
  const auth = await getAuth();
  if (!auth.user || !auth.userId) throw unauthorized();
  if (roles && !roles.includes(auth.user.role)) throw forbidden();
  return auth as AuthState & { user: NonNullable<AuthState['user']> };
}

export async function createSession(userId: string, meta: { ip?: string | null; userAgent?: string | null }) {
  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  await withContext({ userId: null, role: 'anon' }, async (client) => {
    await client.query('select auth_session_create($1, $2, $3, $4, $5)', [
      userId,
      hashToken(token),
      expiresAt,
      meta.ip ?? null,
      meta.userAgent ?? null,
    ]);
  });
  return { token, expiresAt };
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: expiresAt,
  });
}

export async function destroyCurrentSession() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    try {
      await withContext({ userId: null, role: 'anon' }, async (client) => {
        await client.query('select auth_session_delete($1)', [hashToken(token)]);
      });
    } catch (error) {
      console.error('[auth] falha ao remover sessão', error);
    }
  }
  store.delete(SESSION_COOKIE);
}
