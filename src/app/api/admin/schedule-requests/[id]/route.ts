import { ok, parseBody, route, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { conflict, notFound } from '@/lib/errors';
import { availabilityDecisionSchema, uuidSchema } from '@/lib/validation';
import { fetchSettings } from '@/lib/data';
import { upsertBarberSchedules } from '@/lib/admin-barbers';
import {
  findScheduleConflicts, formatScheduleSummary, logBarberChange, mapScheduleChangeRequest,
} from '@/lib/barber-management';

export const PATCH = route(async (req, context: RouteContext) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Solicitação não encontrada.');
  const input = await parseBody(req, availabilityDecisionSchema);

  const request = await withContext(auth, async (db) => {
    const curRes = await db.query('select * from schedule_change_requests where id = $1 for update', [id.data]);
    const current = curRes.rows[0];
    if (!current) throw notFound('Solicitação não encontrada.');
    if (current.status !== 'pending') throw conflict('ALREADY_REVIEWED', 'Esta solicitação já foi analisada.');

    if (input.action === 'approve') {
      const settings = await fetchSettings(db);
      const changes = (current.changes ?? []) as Parameters<typeof findScheduleConflicts>[2];
      const conflicts = await findScheduleConflicts(db, current.barber_id, changes, settings.timezone);
      if (conflicts.length > 0) {
        throw conflict(
          'SCHEDULE_CONFLICT',
          `A jornada solicitada entra em conflito com ${conflicts.length} agendamento(s) futuro(s) já existente(s). Reagende ou cancele esses atendimentos antes de aprovar a alteração.`,
          { conflicts },
        );
      }
      await upsertBarberSchedules(db, current.barber_id, changes);
    }

    const updated = await db.query(
      `update schedule_change_requests
          set status = $2::request_status, reviewed_by = $3, reviewed_at = now(), review_note = $4
        where id = $1 returning *`,
      [id.data, input.action === 'approve' ? 'approved' : 'rejected', auth.userId, input.note || null],
    );

    const changes = (current.changes ?? []) as Parameters<typeof findScheduleConflicts>[2];
    await logBarberChange(db, {
      barberId: current.barber_id,
      actorUserId: auth.userId,
      actorRole: 'admin',
      category: 'schedule',
      action: input.action === 'approve' ? 'schedule.approved' : 'schedule.rejected',
      entityType: 'schedule_change_request',
      entityId: id.data,
      newValue: { changes, note: input.note || null },
      description: input.action === 'approve'
        ? `Alteração de jornada aprovada pelo administrador: ${formatScheduleSummary(changes)}`
        : `Alteração de jornada recusada pelo administrador${input.note ? `: ${input.note}` : ''}`,
    });
    await writeAudit(db, auth, {
      action: input.action === 'approve' ? 'schedule.approved' : 'schedule.rejected',
      entityType: 'schedule_change_request',
      entityId: id.data,
      metadata: { barberId: current.barber_id, note: input.note || null },
    });

    const joined = await db.query(
      `select r.*, b.name as barber_name from schedule_change_requests r join barbers b on b.id = r.barber_id where r.id = $1`,
      [id.data],
    );
    return mapScheduleChangeRequest(joined.rows[0] ?? updated.rows[0]);
  });

  return ok({ request });
});
