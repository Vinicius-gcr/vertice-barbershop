import type { NextRequest } from 'next/server';
import { clientIpFrom, created, parseBody, route } from '@/lib/api';
import { ApiError, conflict } from '@/lib/errors';
import { registerSchema } from '@/lib/validation';
import { withContext } from '@/lib/db';
import { createSession, hashPassword, setSessionCookie } from '@/lib/auth';
import { enforceRateLimit } from '@/lib/rate-limit';

export const POST = route(async (req: NextRequest) => {
  const body = await parseBody(req, registerSchema);
  const ip = clientIpFrom(req);
  await enforceRateLimit(`register:ip:${ip}`, 10, 900);

  const passwordHash = await hashPassword(body.password);

  let user: { id: string; name: string; email: string; phone: string | null; role: string };
  try {
    user = await withContext({ userId: null, role: 'anon' }, async (client) => {
      const result = await client.query(
        'select * from auth_register_client($1, $2, $3, $4)',
        [body.name, body.email, body.phone, passwordHash],
      );
      return result.rows[0];
    });
  } catch (error) {
    const pgError = error as { message?: string; detail?: string };
    const text = `${pgError.message ?? ''} ${pgError.detail ?? ''}`;
    if (text.includes('email_taken')) throw conflict('EMAIL_TAKEN', 'Já existe uma conta com este e-mail. Faça login para continuar.');
    if (text.includes('phone_taken')) throw conflict('PHONE_TAKEN', 'Já existe uma conta com este telefone. Faça login ou use outro número.');
    throw error;
  }

  if (!user) throw new ApiError(500, 'REGISTER_FAILED', 'Não foi possível criar a conta agora.');

  const { token, expiresAt } = await createSession(user.id, {
    ip,
    userAgent: req.headers.get('user-agent'),
  });
  await setSessionCookie(token, expiresAt);

  return created({
    user: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role },
  });
});
