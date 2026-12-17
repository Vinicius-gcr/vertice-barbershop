import bcrypt from 'bcryptjs';
import type { NextRequest } from 'next/server';
import { clientIpFrom, ok, parseBody, route } from '@/lib/api';
import { ApiError } from '@/lib/errors';
import { loginSchema } from '@/lib/validation';
import { withContext } from '@/lib/db';
import { createSession, setSessionCookie, verifyPassword } from '@/lib/auth';
import { enforceRateLimit, hashedKey } from '@/lib/rate-limit';

const DUMMY_HASH = bcrypt.hashSync('vertice-dummy-password-never-used', 12);

export const POST = route(async (req: NextRequest) => {
  const body = await parseBody(req, loginSchema);
  const ip = clientIpFrom(req);
  await enforceRateLimit(`login:ip:${ip}`, 30, 300);
  await enforceRateLimit(`login:email:${hashedKey(body.email)}`, 8, 900);

  const row = await withContext({ userId: null, role: 'anon' }, async (client) => {
    const result = await client.query<{
      id: string; name: string; email: string; phone: string | null; password_hash: string; role: string; active: boolean;
    }>('select * from auth_find_user($1)', [body.email]);
    return result.rows[0] ?? null;
  });

  const valid = await verifyPassword(body.password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !row.active || !valid) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'E-mail ou senha incorretos.');
  }

  const { token, expiresAt } = await createSession(row.id, {
    ip,
    userAgent: req.headers.get('user-agent'),
  });
  await setSessionCookie(token, expiresAt);

  return ok({
    user: {
      id: row.id,
      name: row.name,
      email: row.email,
      phone: row.phone,
      role: row.role,
    },
  });
});
