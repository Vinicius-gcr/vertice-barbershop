import { ok, route, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { conflict, notFound } from '@/lib/errors';
import { mapAvailabilityRequest } from '@/lib/barber-data';
import { logBarberChange } from '@/lib/barber-management';
import { uuidSchema } from '@/lib/validation';

export const PATCH = route(async (_req, context: RouteContext) => {
  const auth = await requireAuth(['barber']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Solicitação não encontrada.');

  const request = await withContext(auth, async (client) => {
    const curRes = await client.query('select * from availability_requests where id = $1', [id.data]);
    const current = curRes.rows[0];
    if (!current) throw notFound('Solicitação não encontrada.');
    if (current.status !== 'pending') throw conflict('ALREADY_REVIEWED', 'Esta solicitação já foi analisada e não pode ser cancelada.');
    const updated = await client.query(
      `update availability_requests set status = 'cancelled' where id = $1 and status = 'pending' returning *`,
      [id.data],
    );
    if (!updated.rows[0]) throw conflict('ALREADY_REVIEWED', 'Esta solicitação já foi analisada.');
    await logBarberChange(client, {
      barberId: current.barber_id,
      actorUserId: auth.userId,
      actorRole: 'barber',
      category: 'availability',
      action: 'availability.cancelled',
      entityType: 'availability_request',
      entityId: id.data,
      description: 'Solicitação de disponibilidade cancelada pelo profissional.',
    });
    await writeAudit(client, auth, {
      action: 'availability.request_cancelled',
      entityType: 'availability_request',
      entityId: id.data,
    });
    return mapAvailabilityRequest(updated.rows[0]);
  });

  return ok({ request });
});
