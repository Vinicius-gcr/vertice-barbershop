import type { NextRequest } from 'next/server';
import { ok, route, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { uuidSchema } from '@/lib/validation';
import { getBookingForAccount } from '@/lib/bookings';
import { withContext } from '@/lib/db';
import { ApiError } from '@/lib/errors';

export const POST = route(async (_req: NextRequest, context: RouteContext) => {
  const auth = await requireAuth(['client']);
  const params = (await context.params) ?? {};
  const parsedId = uuidSchema.safeParse(params.id);
  if (!parsedId.success) throw parsedId.error;

  const ctx = { userId: auth.userId, role: auth.role };
  const { booking, policy, settings } = await getBookingForAccount(ctx, parsedId.data);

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
    client.query('select cancel_public_booking($1, $2)', [booking.id, 'Cancelado pelo cliente na área Minha conta']),
  );

  return ok({ cancelled: true, id: booking.id });
});
