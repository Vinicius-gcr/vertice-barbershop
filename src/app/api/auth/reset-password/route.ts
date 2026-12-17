import type { NextRequest } from 'next/server';
import { clientIpFrom, ok, parseBody, route } from '@/lib/api';
import { resetPasswordSchema } from '@/lib/validation';
import { hashPassword, hashToken } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { enforceRateLimit } from '@/lib/rate-limit';
import { ApiError } from '@/lib/errors';

export const POST = route(async (req: NextRequest) => {
  const body = await parseBody(req, resetPasswordSchema);
  const ip = clientIpFrom(req);
  await enforceRateLimit(`password-reset-consume:ip:${ip}`, 15, 900);

  const passwordHash = await hashPassword(body.password);
  const result = await withContext({ userId: null, role: 'anon' }, async (client) => {
    const res = await client.query<{ user_id: string; email: string }>(
      'select * from auth_password_reset_consume($1, $2)',
      [hashToken(body.token), passwordHash],
    );
    return res.rows[0] ?? null;
  });

  if (!result) {
    throw new ApiError(422, 'INVALID_RESET_TOKEN', 'Link inválido ou expirado. Solicite uma nova redefinição.', {
      fieldErrors: { token: 'Link inválido ou expirado.' },
    });
  }

  return ok({ reset: true });
});
