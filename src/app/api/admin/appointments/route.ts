import { z } from 'zod';
import { route, ok, created, parseBody, getSearchParams } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { badRequest, unprocessable } from '@/lib/errors';
import { writeAudit } from '@/lib/audit';
import { fetchSettings } from '@/lib/data';
import { ADMIN_APPOINTMENT_SELECT, mapAdminAppointment } from '@/lib/admin-appointments';
import { dayRange, periodRange } from '@/lib/admin';
import { computeAvailability, slotDateTime } from '@/lib/availability';
import { adminAppointmentCreateSchema } from '@/lib/validation';
import { dateStrInTz } from '@/lib/format';
import type { AppointmentsResponse } from '@/types/admin';

const statusValues = ['scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled', 'no_show'] as const;
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const GET = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const params = getSearchParams(req);

  const statusParam = params.get('status') || '';
  const status = (statusValues as readonly string[]).includes(statusParam) ? statusParam : null;
  const barberId = params.get('barberId') || '';
  const serviceId = params.get('serviceId') || '';
  const q = (params.get('q') || '').trim().slice(0, 80);
  const fromParam = params.get('from') || '';
  const toParam = params.get('to') || '';
  const page = Math.max(1, Number.parseInt(params.get('page') || '1', 10) || 1);
  const pageSize = Math.min(500, Math.max(1, Number.parseInt(params.get('pageSize') || '300', 10) || 300));

  const data = await withContext(auth, async (client) => {
    const settings = await fetchSettings(client);
    const tz = settings.timezone;
    let from: Date;
    let to: Date;
    if (fromParam && toParam) {
      from = new Date(fromParam);
      to = new Date(toParam);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw badRequest('Período inválido.');
      if (to.getTime() <= from.getTime()) throw badRequest('O fim do período deve ser posterior ao início.');
    } else if (fromParam) {
      from = new Date(fromParam);
      if (Number.isNaN(from.getTime())) throw badRequest('Período inválido.');
      const endDay = dateStrInTz(new Date(from.getTime() + 86_400_000 * 31), tz);
      to = periodRange(dateStrInTz(from, tz), endDay, tz).end;
    } else {
      const todayStr = dateStrInTz(new Date(), tz);
      const range = dayRange(todayStr, tz);
      from = range.start;
      to = range.end;
    }

    const conditions: string[] = ['a.starts_at >= $1', 'a.starts_at < $2'];
    const values: unknown[] = [from, to];
    const push = (value: unknown) => {
      values.push(value);
      return `$${values.length}`;
    };
    if (barberId && uuidRe.test(barberId)) conditions.push(`a.barber_id = ${push(barberId)}`);
    if (serviceId && uuidRe.test(serviceId)) conditions.push(`a.service_id = ${push(serviceId)}`);
    if (status) conditions.push(`a.status = ${push(status)}::appointment_status`);
    if (q) {
      const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
      const ref = push(like);
      conditions.push(`(c.name ilike ${ref} or c.phone ilike ${ref} or c.email ilike ${ref} or a.code ilike ${ref})`);
    }
    const where = `where ${conditions.join(' and ')}`;

    const summaryRes = await client.query(
      `select count(*)::int as total,
              count(*) filter (where a.status = 'scheduled')::int as scheduled,
              count(*) filter (where a.status = 'confirmed')::int as confirmed,
              count(*) filter (where a.status = 'in_progress')::int as in_progress,
              count(*) filter (where a.status = 'completed')::int as completed,
              count(*) filter (where a.status = 'cancelled')::int as cancelled,
              count(*) filter (where a.status = 'no_show')::int as no_show,
              coalesce(sum(a.price_cents) filter (where a.status = 'completed'), 0)::int as completed_value,
              coalesce(sum(a.price_cents) filter (where a.status in ('scheduled', 'confirmed', 'in_progress')), 0)::int as active_value
       from appointments a join clients c on c.id = a.client_id ${where}`,
      values,
    );
    const s = summaryRes.rows[0];

    const offset = (page - 1) * pageSize;
    const listRes = await client.query(
      `${ADMIN_APPOINTMENT_SELECT} ${where} order by a.starts_at asc limit ${pageSize} offset ${offset}`,
      values,
    );

    const response: AppointmentsResponse = {
      items: listRes.rows.map(mapAdminAppointment),
      summary: {
        total: s.total,
        scheduled: s.scheduled,
        confirmed: s.confirmed,
        inProgress: s.in_progress,
        completed: s.completed,
        cancelled: s.cancelled,
        noShow: s.no_show,
        completedValueCents: s.completed_value,
        activeValueCents: s.active_value,
      },
      pagination: { page, pageSize, total: s.total, totalPages: Math.max(1, Math.ceil(s.total / pageSize)) },
    };
    return response;
  });

  return ok(data);
});

const createSchema = adminAppointmentCreateSchema;

export const POST = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const input = await parseBody(req, createSchema);

  const result = await withContext(auth, async (client) => {
    const settings = await fetchSettings(client);
    const tz = settings.timezone;

    if (input.date < dateStrInTz(new Date(), tz)) {
      throw unprocessable('Não é possível agendar em uma data que já passou.');
    }

    const availability = await computeAvailability(client, {
      serviceId: input.serviceId,
      barberId: input.barberId,
      dateStr: input.date,
      ctx: auth,
      ignoreLead: true,
      ignoreMaxAdvance: true,
    });

    if (availability.closed) {
      const messages: Record<string, string> = {
        closed: 'A barbearia não atende neste dia.',
        schedule: 'O profissional não atende neste dia.',
        past: 'Não é possível agendar em uma data que já passou.',
        service: 'Serviço indisponível ou não realizado por este profissional.',
        barber: 'Profissional indisponível.',
        advance: 'Data além do limite de agendamento.',
      };
      throw unprocessable(messages[availability.reason ?? ''] ?? 'Data indisponível para agendamento.', {
        fieldErrors: { date: messages[availability.reason ?? ''] ?? 'Data indisponível.' },
      });
    }

    const slot = availability.slots.find((item) => item.time === input.time);
    if (!slot) {
      throw unprocessable('Horário indisponível para este profissional. Escolha outro horário.', {
        fieldErrors: { time: 'Horário indisponível.' },
      });
    }

    const startsAt = slotDateTime(input.date, input.time, tz);
    if (startsAt.getTime() <= Date.now()) {
      throw unprocessable('Não é possível agendar em um horário que já passou.', {
        fieldErrors: { time: 'Horário já passou.' },
      });
    }

    const rpc = await client.query(
      `select * from create_public_booking($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        input.serviceId,
        input.barberId,
        startsAt,
        input.clientId ? null : (input.clientName ?? null),
        input.clientId ? null : (input.clientEmail || null),
        input.clientId ? null : (input.clientPhone || null),
        input.notes || null,
        null,
        input.clientId ?? null,
        'admin',
        auth.user.id,
        input.confirm ?? true,
      ],
    );
    const booking = rpc.rows[0];

    if (input.internalNotes) {
      await client.query('update appointments set internal_notes = $1 where id = $2', [input.internalNotes.slice(0, 2000), booking.id]);
    }

    await writeAudit(client, auth, {
      action: 'appointment.created_manual',
      entityType: 'appointment',
      entityId: booking.id,
      metadata: { code: booking.code, barberId: input.barberId, serviceId: input.serviceId, startsAt: slot.startsAt, clientId: input.clientId ?? null, forced: true },
    });

    const row = await client.query(`${ADMIN_APPOINTMENT_SELECT} where a.id = $1`, [booking.id]);
    return mapAdminAppointment(row.rows[0]);
  });

  return created({ appointment: result });
});
