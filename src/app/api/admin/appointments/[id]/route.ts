import { route, ok, parseBody, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { badRequest, notFound, unprocessable } from '@/lib/errors';
import { writeAudit } from '@/lib/audit';
import { fetchSettings } from '@/lib/data';
import { ADMIN_APPOINTMENT_SELECT, mapAdminAppointment } from '@/lib/admin-appointments';
import { closedReasonMessage } from '@/lib/admin';
import { computeAvailability, slotDateTime } from '@/lib/availability';
import { adminAppointmentUpdateSchema, uuidSchema } from '@/lib/validation';
import { dateStrInTz } from '@/lib/format';

type RouteParams = RouteContext;

export const PATCH = route(async (req, context: RouteParams) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Agendamento não encontrado.');
  const input = await parseBody(req, adminAppointmentUpdateSchema);

  const appointment = await withContext(auth, async (client) => {
    const settings = await fetchSettings(client);
    const tz = settings.timezone;

    const curRes = await client.query('select * from appointments where id = $1 for update', [id.data]);
    const current = curRes.rows[0];
    if (!current) throw notFound('Agendamento não encontrado.');

    const wantsReschedule = Boolean(input.serviceId || input.barberId || input.date || input.time);
    const changes: string[] = [];

    if (wantsReschedule) {
      if (current.status !== 'scheduled' && current.status !== 'confirmed' && current.status !== 'in_progress') {
        throw unprocessable('Somente agendamentos ativos podem ter data, horário, profissional ou serviço alterados.');
      }
      if (!input.date || !input.time) {
        throw unprocessable('Informe a nova data e o novo horário para reagendar.', { fieldErrors: { date: 'Informe data e horário.' } });
      }
      if (input.date < dateStrInTz(new Date(), tz)) {
        throw unprocessable('Não é possível reagendar para uma data que já passou.', { fieldErrors: { date: 'Data no passado.' } });
      }

      const newServiceId = input.serviceId ?? current.service_id;
      const newBarberId = input.barberId ?? current.barber_id;
      const serviceChanged = newServiceId !== current.service_id;
      const barberChanged = newBarberId !== current.barber_id;

      const serviceRes = await client.query('select id, duration_min, price_cents, active from services where id = $1', [newServiceId]);
      const service = serviceRes.rows[0];
      if (!service || !service.active) {
        throw unprocessable('Serviço indisponível.', { fieldErrors: { serviceId: 'Serviço indisponível.' } });
      }
      const barberRes = await client.query('select id, active from barbers where id = $1', [newBarberId]);
      const barber = barberRes.rows[0];
      if (!barber || !barber.active) {
        throw unprocessable('Profissional indisponível.', { fieldErrors: { barberId: 'Profissional indisponível.' } });
      }

      const availability = await computeAvailability(client, {
        serviceId: newServiceId,
        barberId: newBarberId,
        dateStr: input.date,
        ctx: auth,
        ignoreLead: true,
        ignoreMaxAdvance: true,
        excludeInterval: { start: new Date(current.starts_at).toISOString(), end: new Date(current.ends_at).toISOString() },
        durationMinOverride: service.duration_min,
      });
      if (availability.closed) {
        const message = closedReasonMessage(availability.reason);
        throw unprocessable(message, { fieldErrors: { date: message } });
      }
      const slot = availability.slots.find((item) => item.time === input.time);
      if (!slot) {
        throw unprocessable('Horário indisponível para este profissional. Escolha outro horário.', {
          fieldErrors: { time: 'Horário indisponível.' },
        });
      }
      const startsAt = slotDateTime(input.date!, input.time, tz);
      if (startsAt.getTime() <= Date.now()) {
        throw unprocessable('Não é possível reagendar para um horário que já passou.', { fieldErrors: { time: 'Horário já passou.' } });
      }

      const lockIds = Array.from(new Set([current.barber_id as string, newBarberId as string])).sort();
      for (const lockId of lockIds) {
        await client.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [lockId]);
      }

      const movedTime = new Date(current.starts_at).getTime() !== startsAt.getTime();
      if (serviceChanged || barberChanged || movedTime) {
        await client.query(
          `update appointments
             set service_id = $1,
                 barber_id = $2,
                 starts_at = $3,
                 duration_min = $4,
                 price_cents = case when $5 then $6 else price_cents end,
                 reschedule_count = reschedule_count + 1
           where id = $7`,
          [newServiceId, newBarberId, startsAt, service.duration_min, serviceChanged, service.price_cents, current.id],
        );
        changes.push('schedule');
      }
    }

    const nextStatus = input.status && input.status !== current.status ? input.status : null;
    const sets: string[] = [];
    const vals: unknown[] = [];
    const pushVal = (value: unknown) => {
      vals.push(value);
      return `$${vals.length}`;
    };

    if (nextStatus) {
      sets.push(`status = ${pushVal(nextStatus)}::appointment_status`);
      changes.push('status');
      if (nextStatus === 'cancelled') {
        sets.push('cancelled_at = now()');
        sets.push(`cancelled_by = ${pushVal(auth.user.id)}`);
        sets.push(`cancellation_reason = ${pushVal((input.cancellationReason || 'Cancelado pelo administrador').slice(0, 300))}`);
      } else if (current.status === 'cancelled') {
        sets.push('cancelled_at = null', 'cancelled_by = null', 'cancellation_reason = null');
      }
    }
    if (typeof input.notes === 'string' && input.notes !== (current.notes ?? '')) {
      sets.push(`notes = ${pushVal(input.notes || null)}`);
      changes.push('notes');
    }
    if (typeof input.internalNotes === 'string' && input.internalNotes !== (current.internal_notes ?? '')) {
      sets.push(`internal_notes = ${pushVal(input.internalNotes || null)}`);
      changes.push('internal_notes');
    }
    if (input.clientId && input.clientId !== current.client_id) {
      const clientExists = await client.query('select 1 from clients where id = $1', [input.clientId]);
      if (clientExists.rowCount === 0) throw unprocessable('Cliente não encontrado.', { fieldErrors: { clientId: 'Cliente não encontrado.' } });
      sets.push(`client_id = ${pushVal(input.clientId)}`);
      changes.push('client');
    }

    if (!changes.length) throw badRequest('Nenhuma alteração foi informada.');

    if (sets.length) {
      vals.push(current.id);
      await client.query(`update appointments set ${sets.join(', ')} where id = $${vals.length}`, vals);
    }

    await writeAudit(client, auth, {
      action: 'appointment.updated',
      entityType: 'appointment',
      entityId: current.id,
      metadata: {
        code: current.code,
        changes,
        newStatus: nextStatus,
        newStartsAt: wantsReschedule ? slotDateTime(input.date!, input.time!, tz).toISOString() : undefined,
        previousStarts: wantsReschedule ? new Date(current.starts_at).toISOString() : undefined,
      },
    });

    const row = await client.query(`${ADMIN_APPOINTMENT_SELECT} where a.id = $1`, [current.id]);
    return mapAdminAppointment(row.rows[0]);
  });

  return ok({ appointment });
});

export const GET = route(async (_req, context: RouteParams) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Agendamento não encontrado.');
  const appointment = await withContext(auth, async (client) => {
    const row = await client.query(`${ADMIN_APPOINTMENT_SELECT} where a.id = $1`, [id.data]);
    if (!row.rows[0]) throw notFound('Agendamento não encontrado.');
    return mapAdminAppointment(row.rows[0]);
  });
  return ok({ appointment });
});
