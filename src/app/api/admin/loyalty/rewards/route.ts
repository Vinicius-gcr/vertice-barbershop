import { created, ok, parseBody, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { mapReward } from '@/lib/loyalty';
import { fetchCurrentEstablishmentId } from '@/lib/establishment';
import { rewardSchema } from '@/lib/validation';

const REWARD_SELECT = `
  select rw.*, s.name as service_name
  from rewards rw left join services s on s.id = rw.service_id
`;

export const dynamic = 'force-dynamic';

export const GET = route(async () => {
  const auth = await requireAuth(['admin']);
  const rewards = await withContext(auth, async (db) => {
    const res = await db.query(`${REWARD_SELECT} order by rw.sort_order asc, rw.created_at asc`);
    return res.rows.map(mapReward);
  });
  return ok({ rewards });
});

export const POST = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const input = await parseBody(req, rewardSchema);

  const reward = await withContext(auth, async (db) => {
    const establishmentId = await fetchCurrentEstablishmentId(db);
    const inserted = await db.query<{ id: string }>(
      `insert into rewards (establishment_id, name, description, image_url, points_cost, discount_type, discount_value, service_id, rules, validity_days, available_from, available_until, active, sort_order, is_demo)
       values ($1, $2, $3, $4, $5, $6::reward_discount_type, $7, $8, $9, $10, $11, $12, $13, $14, false)
       returning id`,
      [
        establishmentId,
        input.name,
        input.description ?? '',
        input.imageUrl ?? null,
        input.pointsCost,
        input.discountType,
        input.discountType === 'free_service' ? 0 : input.discountValue,
        input.serviceId ?? null,
        input.rules ?? '',
        input.validityDays ?? null,
        input.availableFrom ?? null,
        input.availableUntil ?? null,
        input.active,
        input.sortOrder,
      ],
    );
    const id = inserted.rows[0].id;
    await writeAudit(db, auth, {
      action: 'reward.created',
      entityType: 'reward',
      entityId: id,
      metadata: { name: input.name, pointsCost: input.pointsCost, discountType: input.discountType },
    });
    const row = await db.query(`${REWARD_SELECT} where rw.id = $1`, [id]);
    return mapReward(row.rows[0]);
  });

  return created({ reward });
});
