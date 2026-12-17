import type { NextRequest } from 'next/server';
import { ok, parseBody, route } from '@/lib/api';
import { passwordChangeSchema } from '@/lib/validation';
import { hashPassword, requireAuth, verifyPassword } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { ApiError } from '@/lib/errors';

export const POST = route(async (req: NextRequest) => {
  const auth = await requireAuth(['client']);
  const body = await parseBody(req, passwordChangeSchema);
  const ctx = { userId: auth.userId, role: auth.role };

  const row = await withContext(ctx, async (client) => {
    const res = await client.query<{ password_hash: string }>('select password_hash from users where id = $1', [auth.userId]);
    return res.rows[0];
  });
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Conta não encontrada.');

  const valid = await verifyPassword(body.currentPassword, row.password_hash);
  if (!valid) {
    throw new ApiError(422, 'INVALID_PASSWORD', 'A senha atual informada está incorreta.', {
      fieldErrors: { currentPassword: 'Senha atual incorreta.' },
    });
  }

  const newHash = await hashPassword(body.newPassword);
  await withContext(ctx, async (client) => {
    await client.query('update users set password_hash = $1 where id = $2', [newHash, auth.userId]);
    await client.query('select auth_revoke_other_sessions($1, $2)', [auth.userId, auth.sessionId]);
    await writeAudit(client, ctx, { action: 'account.password_changed', entityType: 'user', entityId: auth.userId ?? undefined });
  });

  return ok({ changed: true });
});
