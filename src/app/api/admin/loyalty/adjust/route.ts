import { ok, parseBody, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { loyaltyAdjustSchema } from '@/lib/validation';

export const POST = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const input = await parseBody(req, loyaltyAdjustSchema);

  const adjustment = await withContext(auth, async (db) => {
    const res = await db.query<{ tx_id: string; balance: number }>('select * from loyalty_adjust($1, $2, $3)', [
      input.clientId,
      input.points,
      input.reason,
    ]);
    const row = res.rows[0];
    return { txId: row.tx_id, balance: row.balance, points: input.points, reason: input.reason };
  });

  return ok({ adjustment });
});
