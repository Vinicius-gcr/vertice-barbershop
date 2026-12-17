import type { NextRequest } from 'next/server';
import { ok, parseBody, route, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { accountRescheduleSchema, uuidSchema } from '@/lib/validation';
import { evaluateBookingPolicy, fetchAppointmentById, getBookingForAccount } from '@/lib/bookings';
import { getAvailability, slotDateTime } from '@/lib/availability';
import { withContext } from '@/lib/db';
import { ApiError } from '@/lib/errors';

const CLOSED_MESSAGES: Record<string, string> = {
  closed: 'A barbearia não funciona neste dia.',
  schedule: 'Este profissional não atende neste dia.',
  past: 'Não é possível reagendar para uma data que já passou.',
  advance: 'Esta data está além do limite de agendamento antecipado.',
  service: 'Serviço indisponível para reagendamento.',
  barber: 'Profissional indisponível para reagendamento.',
};

export const POST = route(async (req: NextRequest, context: RouteContext) => {
  const auth = await requireAuth(['client']);
  const params = (await context.params) ?? {};
  const parsedId = uuidSchema.safeParse(params.id);
  if (!parsedId.success) throw parsedId.error;

  const body = await parseBody(req, accountRescheduleSchema);
  const ctx = { userId: auth.userId, role: auth.role };
  const { booking, policy, settings } = await getBookingForAccount(ctx, parsedId.data);

  if (!policy.canReschedule) {
    const active = booking.status === 'scheduled' || booking.status === 'confirmed';
    throw new ApiError(
      409,
      'NOT_RESCHEDULABLE',
      active
        ? `Reagendamentos precisam ser feitos com pelo menos ${settings.rescheduleHours}h de antecedência. Fale com a barbearia pelo WhatsApp.`
        : 'Este agendamento não está mais ativo e não pode ser reagendado.',
    );
  }

  const targetBarberId = body.barberId ?? booking.barberId;
  const availability = await getAvailability({
    serviceId: booking.serviceId,
    barberId: targetBarberId,
    dateStr: body.date,
    excludeInterval: { start: booking.startsAt, end: booking.endsAt },
  });

  if (availability.closed) {
    throw new ApiError(
      422,
      'SLOT_UNAVAILABLE',
      CLOSED_MESSAGES[availability.reason ?? 'closed'] ?? 'Data indisponível para reagendamento.',
    );
  }
  if (!availability.slots.some((slot) => slot.time === body.time)) {
    throw new ApiError(422, 'SLOT_UNAVAILABLE', 'Este horário não está mais disponível. Escolha outra opção.');
  }

  const startsAt = slotDateTime(body.date, body.time, settings.timezone);
  await withContext({ userId: null, role: 'anon' }, (client) =>
    client.query('select reschedule_public_booking($1, $2, $3)', [booking.id, startsAt, targetBarberId]),
  );

  const updated = await withContext(ctx, (client) => fetchAppointmentById(client, booking.id, ctx));
  if (!updated) throw new ApiError(500, 'RESCHEDULE_FAILED', 'Reagendamento concluído, mas não foi possível carregá-lo.');

  return ok({ booking: updated, policy: evaluateBookingPolicy(updated, settings) });
});
