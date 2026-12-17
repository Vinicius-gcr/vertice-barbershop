import type { NextRequest } from 'next/server';
import { clientIpFrom, getSearchParams, ok, route } from '@/lib/api';
import { availabilityQuerySchema } from '@/lib/validation';
import { getAvailability } from '@/lib/availability';
import { enforceRateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export const GET = route(async (req: NextRequest) => {
  const ip = clientIpFrom(req);
  await enforceRateLimit(`availability:${ip}`, 300, 60);

  const params = getSearchParams(req);
  const parsed = availabilityQuerySchema.safeParse({
    serviceId: params.get('serviceId') ?? '',
    barberId: params.get('barberId') ?? '',
    date: params.get('date') ?? '',
  });
  if (!parsed.success) throw parsed.error;

  const result = await getAvailability({
    serviceId: parsed.data.serviceId,
    barberId: parsed.data.barberId,
    dateStr: parsed.data.date,
  });
  return ok(result);
});
