import type { NextRequest } from 'next/server';
import { clientIpFrom, created, parseBody, route } from '@/lib/api';
import { publicBookingSchema } from '@/lib/validation';
import { getAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { fetchSettings } from '@/lib/data';
import { getAvailability, slotDateTime } from '@/lib/availability';
import { lookupBookingByCode } from '@/lib/bookings';
import { enforceRateLimit } from '@/lib/rate-limit';
import { ApiError } from '@/lib/errors';

const CLOSED_MESSAGES: Record<string, string> = {
  closed: 'A barbearia não atende neste dia.',
  schedule: 'Este profissional não atende neste dia.',
  past: 'Não é possível agendar em uma data que já passou.',
  advance: 'Esta data está além do limite de agendamento antecipado.',
  service: 'Serviço indisponível ou não realizado por este profissional.',
  barber: 'Profissional indisponível.',
};

export const POST = route(async (req: NextRequest) => {
  const ip = clientIpFrom(req);
  await enforceRateLimit(`booking:ip:${ip}`, 15, 600);

  const body = await parseBody(req, publicBookingSchema);

  const settings = await withContext({ userId: null, role: 'anon' }, fetchSettings);
  const startsAt = slotDateTime(body.date, body.time, settings.timezone);

  const availability = await getAvailability({
    serviceId: body.serviceId,
    barberId: body.barberId,
    dateStr: body.date,
  });
  const leadMs = settings.minLeadMinutes * 60_000;
  if (availability.closed) {
    throw new ApiError(422, 'SLOT_UNAVAILABLE', CLOSED_MESSAGES[availability.reason ?? 'closed'] ?? 'Data indisponível para agendamento.');
  }
  if (startsAt.getTime() < Date.now() + leadMs) {
    throw new ApiError(422, 'SLOT_UNAVAILABLE', 'Este horário está muito próximo do momento atual. Escolha um horário com mais antecedência.');
  }

  const auth = await getAuth();
  const linkUserId = auth.user?.role === 'client' && auth.user.email.toLowerCase() === body.email
    ? auth.user.id
    : null;

  const row = await withContext({ userId: null, role: 'anon' }, async (client) => {
    const result = await client.query(
      'select * from create_public_booking($1, $2, $3, $4, $5, $6, $7, $8, null, $9, null, null)',
      [
        body.serviceId,
        body.barberId,
        startsAt,
        body.name,
        body.email,
        body.phone,
        body.notes || null,
        linkUserId,
        'online',
      ],
    );
    return result.rows[0] as { id: string; code: string } | undefined;
  });

  if (!row) throw new ApiError(500, 'BOOKING_FAILED', 'Não foi possível concluir o agendamento.');

  const booking = await lookupBookingByCode(row.code);
  if (!booking) throw new ApiError(500, 'BOOKING_FAILED', 'Agendamento criado, mas não foi possível carregá-lo.');

  return created({
    booking,
    settings: {
      autoConfirm: settings.autoConfirm,
      cancellationHours: settings.cancellationHours,
      rescheduleHours: settings.rescheduleHours,
      timezone: settings.timezone,
    },
  });
});
