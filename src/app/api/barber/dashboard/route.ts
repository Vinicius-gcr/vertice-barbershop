import { route, ok } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { fetchSettings } from '@/lib/data';
import { currentMonthRange, dayRange } from '@/lib/admin';
import { ADMIN_APPOINTMENT_SELECT, mapAdminAppointment } from '@/lib/admin-appointments';
import { mapScheduleRow } from '@/lib/admin-barbers';
import { dateStrInTz } from '@/lib/format';
import type { BarberDashboardData } from '@/types/admin';

export const GET = route(async () => {
  const auth = await requireAuth(['barber']);

  const data = await withContext(auth, async (client) => {
    const settings = await fetchSettings(client);
    const tz = settings.timezone;
    const now = new Date();
    const todayStr = dateStrInTz(now, tz);

    const barberRes = await client.query(
      'select id, name, photo_url, bio, specialties, active from barbers where user_id = $1 limit 1',
      [auth.userId],
    );
    const barber = barberRes.rows[0];
    if (!barber) {
      const response: BarberDashboardData = { linked: false };
      return response;
    }

    const month = currentMonthRange(tz, now);
    const today = dayRange(todayStr, tz);

    const [itemsRes, scheduleRes, servicesRes, paidRes] = await Promise.all([
      client.query(
        `${ADMIN_APPOINTMENT_SELECT}
         where a.barber_id = $1 and a.starts_at >= now() - interval '30 days' and a.starts_at < now() + interval '21 days'
         order by a.starts_at asc
         limit 400`,
        [barber.id],
      ),
      client.query('select * from barber_schedules where barber_id = $1 order by weekday asc', [barber.id]),
      client.query<{ name: string }>(
        `select s.name from barber_services bs join services s on s.id = bs.service_id
         where bs.barber_id = $1 order by s.name asc`,
        [barber.id],
      ),
      client.query<{ revenue: number; paid_count: number }>(
        `select coalesce(sum(p.amount_cents), 0)::int as revenue, count(*)::int as paid_count
         from payments p join appointments a on a.id = p.appointment_id
         where p.status = 'paid' and p.paid_at >= $1 and p.paid_at < $2 and a.barber_id = $3`,
        [month.start, month.end, barber.id],
      ),
    ]);

    const items = itemsRes.rows.map(mapAdminAppointment);
    const todayCount = items.filter((item) => {
      const t = new Date(item.startsAt).getTime();
      return t >= today.start.getTime() && t < today.end.getTime() && item.status !== 'cancelled';
    }).length;
    const todayDone = items.filter((item) => {
      const t = new Date(item.startsAt).getTime();
      return t >= today.start.getTime() && t < today.end.getTime() && item.status === 'completed';
    }).length;
    const upcomingCount = items.filter(
      (item) => new Date(item.startsAt).getTime() >= now.getTime() && (item.status === 'scheduled' || item.status === 'confirmed'),
    ).length;
    const monthCompletedCount = items.filter(
      (item) => item.status === 'completed' && new Date(item.startsAt).getTime() >= month.start.getTime() && new Date(item.startsAt).getTime() < month.end.getTime(),
    ).length;

    const response: BarberDashboardData = {
      linked: true,
      todayStr,
      timezone: tz,
      settings: {
        businessName: settings.businessName,
        cancellationHours: settings.cancellationHours,
        rescheduleHours: settings.rescheduleHours,
      },
      barber: {
        id: barber.id,
        name: barber.name,
        photoUrl: barber.photo_url ?? null,
        bio: barber.bio ?? '',
        specialties: barber.specialties ?? [],
        active: barber.active,
        serviceNames: servicesRes.rows.map((row) => row.name),
        schedule: scheduleRes.rows.map(mapScheduleRow),
      },
      stats: {
        todayCount,
        todayDone,
        upcomingCount,
        monthCompletedCount,
        monthRevenueCents: paidRes.rows[0]?.revenue ?? 0,
        monthPaidCount: paidRes.rows[0]?.paid_count ?? 0,
      },
      items,
    };
    return response;
  });

  return ok(data);
});
