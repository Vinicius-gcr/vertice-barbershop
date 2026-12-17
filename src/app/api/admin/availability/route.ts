import { route, ok, getSearchParams } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { computeAvailability } from '@/lib/availability';
import { availabilityQuerySchema, uuidSchema } from '@/lib/validation';

export const GET = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const params = getSearchParams(req);
  const parsed = availabilityQuerySchema.safeParse({
    serviceId: params.get('serviceId') ?? '',
    barberId: params.get('barberId') ?? '',
    date: params.get('date') ?? '',
  });
  if (!parsed.success) throw parsed.error;

  const excludeIdRaw = params.get('excludeId') ?? '';
  const excludeId = uuidSchema.safeParse(excludeIdRaw);

  const result = await withContext(auth, async (client) => {
    let excludeInterval: { start: string; end: string } | null = null;
    if (excludeId.success) {
      const appt = await client.query<{ starts_at: Date; ends_at: Date }>(
        'select starts_at, ends_at from appointments where id = $1',
        [excludeId.data],
      );
      if (appt.rows[0]) {
        excludeInterval = {
          start: new Date(appt.rows[0].starts_at).toISOString(),
          end: new Date(appt.rows[0].ends_at).toISOString(),
        };
      }
    }
    return computeAvailability(client, {
      serviceId: parsed.data.serviceId,
      barberId: parsed.data.barberId,
      dateStr: parsed.data.date,
      ctx: auth,
      ignoreLead: true,
      ignoreMaxAdvance: true,
      excludeInterval,
    });
  });

  return ok(result);
});
