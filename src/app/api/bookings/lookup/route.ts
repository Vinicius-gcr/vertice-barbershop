import type { NextRequest } from 'next/server';
import { clientIpFrom, ok, parseBody, route } from '@/lib/api';
import { bookingLookupSchema } from '@/lib/validation';
import { getBookingForContactWithPolicy } from '@/lib/bookings';
import { enforceRateLimit } from '@/lib/rate-limit';

export const POST = route(async (req: NextRequest) => {
  const ip = clientIpFrom(req);
  await enforceRateLimit(`booking-lookup:ip:${ip}`, 40, 300);

  const body = await parseBody(req, bookingLookupSchema);
  const { booking, policy, settings } = await getBookingForContactWithPolicy(body.code, body.contact);

  return ok({
    booking,
    policy,
    settings: {
      timezone: settings.timezone,
      cancellationHours: settings.cancellationHours,
      rescheduleHours: settings.rescheduleHours,
      businessName: settings.businessName,
      whatsapp: settings.whatsapp,
      phone: settings.phone,
      addressStreet: settings.addressStreet,
      addressNumber: settings.addressNumber,
      addressNeighborhood: settings.addressNeighborhood,
      addressCity: settings.addressCity,
      addressState: settings.addressState,
    },
  });
});
