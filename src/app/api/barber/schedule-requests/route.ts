import { created, ok, parseBody, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { enforceRateLimit } from '@/lib/rate-limit';
import { conflict } from '@/lib/errors';
import { scheduleChangeRequestSchema } from '@/lib/validation';
import { fetchSettings } from '@/lib/data';
import { requireBarberSelf } from '@/lib/barber-data';
import {
  findScheduleConflicts, formatScheduleSummary, logBarberChange,
  mapScheduleChangeRequest, requirePermission,
} from '@/lib/barber-management';

export const dynamic = 'force-dynamic';

export const GET = route(async () => {
  const auth = await requireAuth(['barber']);
  const requests = await withContext(auth, async (client) => {
    const barber = await requireBarberSelf(client, auth);
    const res = await client.query(
      'select * from schedule_change_requests where barber_id = $1 order by created_at desc limit 50',
      [barber.id],
    );
    return res.rows.map(mapScheduleChangeRequest);
  });
  return ok({ requests });
});

export const POST = route(async (req) => {
  const auth = await requireAuth(['barber']);
  await enforceRateLimit(`schedule-request:user:${auth.userId}`, 15, 3600);
  const input = await parseBody(req, scheduleChangeRequestSchema);

  const request = await withContext(auth, async (client) => {
    const barber = await requireBarberSelf(client, auth);
    requirePermission(barber.permissions, 'manageAvailability');

    const settings = await fetchSettings(client);
    const conflicts = await findScheduleConflicts(client, barber.id, input.schedule, settings.timezone);
    if (conflicts.length > 0) {
      throw conflict(
        'SCHEDULE_CONFLICT',
        `A nova jornada entra em conflito com ${conflicts.length} agendamento(s) futuro(s) já existente(s). Reagende ou cancele esses atendimentos antes de propor a alteração.`,
        { conflicts },
      );
    }

    const inserted = await client.query(
      `insert into schedule_change_requests (barber_id, changes, reason)
       values ($1, $2::jsonb, $3) returning *`,
      [barber.id, JSON.stringify(input.schedule), input.reason],
    );
    const row = inserted.rows[0];

    await logBarberChange(client, {
      barberId: barber.id,
      actorUserId: auth.userId,
      actorRole: 'barber',
      category: 'schedule',
      action: 'schedule.requested',
      entityType: 'schedule_change_request',
      entityId: row.id,
      newValue: { changes: input.schedule, reason: input.reason },
      description: `Alteração de jornada solicitada: ${formatScheduleSummary(input.schedule)}. Motivo: ${input.reason}`,
    });
    await writeAudit(client, auth, {
      action: 'barber.schedule_requested',
      entityType: 'schedule_change_request',
      entityId: row.id,
      metadata: { barberId: barber.id, reason: input.reason },
    });

    return mapScheduleChangeRequest(row);
  });

  return created({ request });
});
