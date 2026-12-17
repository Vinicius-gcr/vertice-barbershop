import { randomBytes } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { clientIpFrom, ok, parseBody, route } from '@/lib/api';
import { forgotPasswordSchema } from '@/lib/validation';
import { hashToken } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { getSettings } from '@/lib/data';
import { enforceRateLimit, hashedKey } from '@/lib/rate-limit';
import { sendPasswordResetEmail } from '@/lib/mailer';
import { ApiError } from '@/lib/errors';

const TOKEN_TTL_MINUTES = 30;

export const POST = route(async (req: NextRequest) => {
  const body = await parseBody(req, forgotPasswordSchema);
  const ip = clientIpFrom(req);
  await enforceRateLimit(`password-reset:ip:${ip}`, 10, 900);
  await enforceRateLimit(`password-reset:email:${hashedKey(body.email)}`, 5, 900);

  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MINUTES * 60 * 1000);

  const found = await withContext({ userId: null, role: 'anon' }, async (client) => {
    const result = await client.query<{ user_id: string; name: string; email: string }>(
      'select * from auth_password_reset_create($1, $2, $3)',
      [body.email, hashToken(token), expiresAt],
    );
    return result.rows[0] ?? null;
  });

  let resetUrl: string | undefined;
  if (found) {
    const base = (process.env.APP_URL || new URL(req.url).origin).replace(/\/+$/, '');
    resetUrl = `${base}/redefinir-senha?token=${token}`;
    const settings = await getSettings().catch(() => null);
    await sendPasswordResetEmail({
      to: found.email,
      name: found.name,
      url: resetUrl,
      businessName: settings?.businessName ?? 'Vértice Barbearia',
    });
  }

  // Resposta genérica: não revela se o e-mail está cadastrado.
  const expose = process.env.NODE_ENV !== 'production' && process.env.EXPOSE_RESET_LINKS === 'true';
  if (expose) {
    if (!found) throw new ApiError(404, 'EMAIL_NOT_FOUND', 'Nenhuma conta ativa com este e-mail (modo de teste).');
    return ok({ requested: true, resetUrl });
  }
  return ok({ requested: true });
});
