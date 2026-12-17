import { ok, parseBody, route, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { conflict, notFound } from '@/lib/errors';
import { mapRedemption } from '@/lib/loyalty';
import { redemptionActionSchema, uuidSchema } from '@/lib/validation';

const REDEMPTION_SELECT = `
  select r.*, c.name as client_name, s.name as service_name
  from reward_redemptions r
  join clients c on c.id = r.client_id
  left join services s on s.id = r.service_id
`;

export const PATCH = route(async (req, context: RouteContext) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Resgate não encontrado.');
  const input = await parseBody(req, redemptionActionSchema);

  const result = await withContext(auth, async (db) => {
    if (input.action === 'use') {
      const curRes = await db.query<{ id: string; status: string; expires_at: Date | null }>(
        'select id, status::text as status, expires_at from reward_redemptions where id = $1 for update',
        [id.data],
      );
      const current = curRes.rows[0];
      if (!current) throw notFound('Resgate não encontrado.');
      if (current.status !== 'active') {
        throw conflict('REDEMPTION_NOT_ACTIVE', 'Este resgate não está ativo.');
      }
      if (current.expires_at && new Date(current.expires_at).getTime() < Date.now()) {
        await db.query(`update reward_redemptions set status = 'expired' where id = $1`, [id.data]);
        throw conflict('REDEMPTION_NOT_ACTIVE', 'Este resgate está expirado.');
      }
      await db.query(
        `update reward_redemptions set status = 'used', used_at = now(), used_by = $1 where id = $2`,
        [auth.user.id, id.data],
      );
      await writeAudit(db, auth, {
        action: 'loyalty.redemption_used',
        entityType: 'reward_redemption',
        entityId: id.data,
      });
      const row = await db.query(`${REDEMPTION_SELECT} where r.id = $1`, [id.data]);
      return { redemption: mapRedemption(row.rows[0]), refundedPoints: 0 };
    }

    const refunded = await db.query<{ points: number }>('select loyalty_cancel_redemption($1, $2) as points', [
      id.data,
      input.reason || null,
    ]);
    const row = await db.query(`${REDEMPTION_SELECT} where r.id = $1`, [id.data]);
    return { redemption: mapRedemption(row.rows[0]), refundedPoints: refunded.rows[0]?.points ?? 0 };
  });

  return ok(result);
});
