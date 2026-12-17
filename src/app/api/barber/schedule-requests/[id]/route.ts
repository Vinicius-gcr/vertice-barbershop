import { ok, route, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { conflict, notFound } from '@/lib/errors';
import { uuidSchema } from '@/lib/validation';
import { requireBarberSelf } from '@/lib/barber-data';
import { logBarberChange, mapScheduleChangeRequest } from '@/lib/barber-management';

export const PATCH = route(async (_req, context: RouteContext) => {
  const auth = await requireAuth(['barber']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Solicitação não encontrada.');

  const request = await withContext(auth, async (client) => {
    const barber = await requireBarberSelf(client, auth);
    const curRes = await client.query(
      'select * from schedule_change_requests where id = $1 and barber_id = $2',
      [id.data, barber.id],
    );
    const current = curRes.rows[0];
    if (!current) throw notFound('Solicitação não encontrada.');
    if (current.status !== 'pending') throw conflict('ALREADY_REVIEWED', 'Esta solicitação já foi analisada e não pode ser cancelada.');

    const updated = await client.query(
      `update schedule_change_requests set status = 'cancelled'
       where id = $1 and barber_id = $2 and status = 'pending' returning *`,
      [id.data, barber.id],
    );
    if (!updated.rows[0]) throw conflict('ALREADY_REVIEWED', 'Esta solicitação já foi analisada.');

    await logBarberChange(client, {
      barberId: barber.id,
      actorUserId: auth.userId,
      actorRole: 'barber',
      category: 'schedule',
      action: 'schedule.cancelled',
      entityType: 'schedule_change_request',
      entityId: id.data,
      description: 'Solicitação de alteração de jornada cancelada pelo profissional.',
    });
    await writeAudit(client, auth, {
      action: 'barber.schedule_request_cancelled',
      entityType: 'schedule_change_request',
      entityId: id.data,
      metadata: { barberId: barber.id },
    });
    return mapScheduleChangeRequest(updated.rows[0]);
  });

  return ok({ request });
});
