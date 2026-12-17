import { ok, parseBody, route, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { conflict, notFound } from '@/lib/errors';
import { mapReward } from '@/lib/loyalty';
import { rewardSchema, uuidSchema } from '@/lib/validation';

const REWARD_SELECT = `
  select rw.*, s.name as service_name
  from rewards rw left join services s on s.id = rw.service_id
`;

export const PUT = route(async (req, context: RouteContext) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Recompensa não encontrada.');
  const input = await parseBody(req, rewardSchema);

  const reward = await withContext(auth, async (db) => {
    const updated = await db.query<{ id: string }>(
      `update rewards set
         name = $1, description = $2, image_url = $3, points_cost = $4, discount_type = $5::reward_discount_type,
         discount_value = $6, service_id = $7, rules = $8, validity_days = $9, available_from = $10,
         available_until = $11, active = $12, sort_order = $13
       where id = $14 returning id`,
      [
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
        id.data,
      ],
    );
    if (!updated.rows[0]) throw notFound('Recompensa não encontrada.');
    await writeAudit(db, auth, {
      action: 'reward.updated',
      entityType: 'reward',
      entityId: id.data,
      metadata: { name: input.name, pointsCost: input.pointsCost, active: input.active },
    });
    const row = await db.query(`${REWARD_SELECT} where rw.id = $1`, [id.data]);
    return mapReward(row.rows[0]);
  });

  return ok({ reward });
});

export const DELETE = route(async (_req, context: RouteContext) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Recompensa não encontrada.');

  await withContext(auth, async (db) => {
    const existing = await db.query<{ id: string; name: string }>('select id, name from rewards where id = $1', [id.data]);
    if (!existing.rows[0]) throw notFound('Recompensa não encontrada.');
    try {
      await db.query('delete from rewards where id = $1', [id.data]);
    } catch (error) {
      if ((error as { code?: string }).code === '23503' || (error as { code?: string }).code === '23001') {
        throw conflict('IN_USE', 'Esta recompensa já possui resgates registrados. Desative-a em vez de excluir.');
      }
      throw error;
    }
    await writeAudit(db, auth, {
      action: 'reward.deleted',
      entityType: 'reward',
      entityId: id.data,
      metadata: { name: existing.rows[0].name },
    });
  });

  return ok({ deleted: true, id: id.data });
});
