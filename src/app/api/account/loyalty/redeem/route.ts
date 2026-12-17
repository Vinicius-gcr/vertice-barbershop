import { created, parseBody, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { enforceRateLimit } from '@/lib/rate-limit';
import { redeemRewardSchema } from '@/lib/validation';

export const POST = route(async (req) => {
  const auth = await requireAuth(['client']);
  await enforceRateLimit(`loyalty-redeem:user:${auth.userId}`, 20, 3600);
  const input = await parseBody(req, redeemRewardSchema);

  const redemption = await withContext(auth, async (db) => {
    const res = await db.query<{
      id: string; code: string; points_spent: number; status: string; expires_at: Date | null; created_at: Date; reward_name: string;
    }>(
      'select * from loyalty_redeem_reward($1, $2)',
      [input.rewardId, input.idempotencyKey ?? null],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      code: row.code,
      pointsSpent: row.points_spent,
      status: row.status,
      expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
      createdAt: new Date(row.created_at).toISOString(),
      rewardName: row.reward_name,
    };
  });

  return created({ redemption });
});
