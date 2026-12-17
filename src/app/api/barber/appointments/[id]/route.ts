import { route, ok, parseBody, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { badRequest, notFound, unprocessable } from '@/lib/errors';
import { writeAudit } from '@/lib/audit';
import { fetchAdminAppointment } from '@/lib/admin-appointments';
import { barberAppointmentStatusSchema, uuidSchema } from '@/lib/validation';
import type { AppointmentStatus } from '@/types';

type RouteParams = RouteContext;

const ALLOWED_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  scheduled: ['confirmed', 'cancelled', 'no_show'],
  confirmed: ['in_progress', 'completed', 'cancelled', 'no_show'],
  in_progress: ['completed', 'cancelled', 'no_show'],
  completed: [],
  cancelled: [],
  no_show: [],
};

export const PATCH = route(async (req, context: RouteParams) => {
  const auth = await requireAuth(['barber']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Agendamento não encontrado.');
  const input = await parseBody(req, barberAppointmentStatusSchema);

  const appointment = await withContext(auth, async (db) => {
    const curRes = await db.query<{ id: string; code: string; status: AppointmentStatus; barber_id: string }>(
      'select id, code, status::text as status, barber_id from appointments where id = $1 for update',
      [id.data],
    );
    const current = curRes.rows[0];
    if (!current) throw notFound('Agendamento não encontrado.');
    if (current.status === input.status) throw badRequest('O agendamento já está com este status.');
    if (!ALLOWED_TRANSITIONS[current.status]?.includes(input.status)) {
      throw unprocessable(`Não é possível alterar o status de "${current.status}" para "${input.status}".`);
    }

    if (input.status === 'cancelled') {
      await db.query(
        `update appointments
           set status = 'cancelled', cancelled_at = now(), cancelled_by = $1, cancellation_reason = $2
         where id = $3`,
        [auth.user.id, (input.reason || 'Cancelado pelo profissional').slice(0, 300), current.id],
      );
    } else {
      await db.query('update appointments set status = $1::appointment_status where id = $2', [input.status, current.id]);
    }

    await writeAudit(db, auth, {
      action: 'appointment.status_changed',
      entityType: 'appointment',
      entityId: current.id,
      metadata: { code: current.code, from: current.status, to: input.status, reason: input.reason || null },
    });

    return fetchAdminAppointment(db, current.id);
  });

  return ok({ appointment });
});
