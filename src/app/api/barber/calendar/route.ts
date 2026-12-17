import { getSearchParams, ok, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { fetchSettings } from '@/lib/data';
import { periodRange } from '@/lib/admin';
import { ADMIN_APPOINTMENT_SELECT, mapAdminAppointment } from '@/lib/admin-appointments';
import { getBarberForUser } from '@/lib/barber-data';
import { addDaysToDateStr, dateStrInTz } from '@/lib/format';
import { dateStrSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export const GET = route(async (req) => {
  const auth = await requireAuth(['barber']);
  const params = getSearchParams(req);

  const data = await withContext(auth, async (client) => {
    const settings = await fetchSettings(client);
    const tz = settings.timezone;
    const todayStr = dateStrInTz(new Date(), tz);
    const barber = await getBarberForUser(client, auth.user.id);
    if (!barber) return null;

    const fromParsed = dateStrSchema.safeParse(params.get('from') ?? '');
    const toParsed = dateStrSchema.safeParse(params.get('to') ?? '');
    let from = fromParsed.success ? fromParsed.data : todayStr;
    let to = toParsed.success ? toParsed.data : addDaysToDateStr(todayStr, 13);
    if (to < from) [from, to] = [to, from];
    // Limita a janela de consulta a 62 dias para evitar varreduras extensas.
    const maxTo = addDaysToDateStr(from, 61);
    if (to > maxTo) to = maxTo;

    const range = periodRange(from, to, tz);
    const res = await client.query(
      `${ADMIN_APPOINTMENT_SELECT} where a.barber_id = $1 and a.starts_at >= $2 and a.starts_at < $3 order by a.starts_at asc`,
      [barber.id, range.start, range.end],
    );
    return {
      from,
      to,
      todayStr,
      timezone: tz,
      items: res.rows.map(mapAdminAppointment),
    };
  });

  if (!data) return ok({ from: null, to: null, todayStr: null, timezone: null, items: [] });
  return ok(data);
});
