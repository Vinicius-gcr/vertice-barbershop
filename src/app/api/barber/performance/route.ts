import { ok, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { fetchSettings } from '@/lib/data';
import { fetchBarberPerformance, getBarberForUser } from '@/lib/barber-data';

export const dynamic = 'force-dynamic';

export const GET = route(async () => {
  const auth = await requireAuth(['barber']);
  const performance = await withContext(auth, async (client) => {
    const settings = await fetchSettings(client);
    const barber = await getBarberForUser(client, auth.user.id);
    if (!barber) return null;
    return fetchBarberPerformance(client, barber, settings);
  });
  return ok({ performance });
});
