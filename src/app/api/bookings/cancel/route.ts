import type { NextRequest } from 'next/server';
import { clientIpFrom, ok, parseBody, route } from '@/lib/api';
import { bookingCancelSchema } from '@/lib/validation';
import { getBookingForContactWithPolicy } from '@/lib/bookings';
import { enforceRateLimit } from '@/lib/rate-limit';
import { withContext } from '@/lib/db';
import { ApiError } from '@/lib/errors';

export const POST = route(async (req: NextRequest) => {
  const ip = clientIpFrom(req);
  await enforceRateLimit(`booking-cancel:ip:${ip}`, 20, 600);

  const body = await parseBody(req, bookingCancelSchema);
  const { booking, policy, settings } = await getBookingForContactWithPolicy(body.code, body.contact);

  if (!policy.canCancel) {
    const active = booking.status === 'scheduled' || booking.status === 'confirmed';
    throw new ApiError(
      409,
      'NOT_CANCELLABLE',
      active
        ? `Cancelamentos precisam ser feitos com pelo menos ${settings.cancellationHours}h de antecedência. Fale com a barbearia pelo WhatsApp.`
        : 'Este agendamento não está mais ativo e não pode ser cancelado.',
    );
  }

  await withContext({ userId: null, role: 'anon' }, (client) =>
    client.query('select cancel_public_booking($1, $2)', [booking.id, body.reason || null]),
  );

  return ok({ cancelled: true, code: booking.code });
});
