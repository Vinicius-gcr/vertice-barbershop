import { created, ok, parseBody, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { enforceRateLimit } from '@/lib/rate-limit';
import { availabilityRequestSchema } from '@/lib/validation';
import { mapAvailabilityRequest, requireBarberSelf } from '@/lib/barber-data';
import { logBarberChange, requirePermission } from '@/lib/barber-management';

export const dynamic = 'force-dynamic';

export const GET = route(async () => {
  const auth = await requireAuth(['barber']);
  const requests = await withContext(auth, async (client) => {
    const barber = await requireBarberSelf(client, auth);
    const res = await client.query('select * from availability_requests where barber_id = $1 order by created_at desc limit 100', [barber.id]);
    return res.rows.map(mapAvailabilityRequest);
  });
  return ok({ requests });
});

export const POST = route(async (req) => {
  const auth = await requireAuth(['barber']);
  await enforceRateLimit(`availability-request:user:${auth.userId}`, 15, 3600);
  const input = await parseBody(req, availabilityRequestSchema);

  const result = await withContext(auth, async (client) => {
    const barber = await requireBarberSelf(client, auth);
    requirePermission(barber.permissions, 'manageAvailability');
    const res = await client.query(
      `insert into availability_requests (barber_id, type, start_at, end_at, reason)
       values ($1, $2::block_type, $3, $4, $5)
       returning *`,
      [barber.id, input.type, input.startAt, input.endAt, input.reason],
    );
    const row = res.rows[0];

    // Solicitações não alteram a agenda até a aprovação do administrador; informamos os conflitos potenciais.
    const conflictsRes = await client.query<{ count: number }>(
      `select count(*)::int as count from appointments a
        where a.barber_id = $1 and a.status in ('scheduled', 'confirmed', 'in_progress')
          and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')`,
      [barber.id, input.startAt, input.endAt],
    );
    const affectedAppointments = conflictsRes.rows[0]?.count ?? 0;

    await logBarberChange(client, {
      barberId: barber.id,
      actorUserId: auth.userId,
      actorRole: 'barber',
      category: 'availability',
      action: 'availability.requested',
      entityType: 'availability_request',
      entityId: row.id,
      newValue: { type: input.type, startAt: input.startAt, endAt: input.endAt, reason: input.reason, affectedAppointments },
      description: `Solicitação de ${input.type === 'day_off' ? 'folga' : input.type === 'vacation' ? 'férias' : 'bloqueio'} enviada para aprovação. Motivo: ${input.reason}`,
    });
    await writeAudit(client, auth, {
      action: 'availability.requested',
      entityType: 'availability_request',
      entityId: row.id,
      metadata: { type: input.type, startAt: input.startAt, endAt: input.endAt, barberId: barber.id, affectedAppointments },
    });
    return { request: mapAvailabilityRequest(row), affectedAppointments };
  });

  return created(result);
});
