import { ok, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { fetchSettings } from '@/lib/data';
import { addDaysToDateStr, dateStrInTz } from '@/lib/format';
import { dayRange } from '@/lib/admin';

export const dynamic = 'force-dynamic';

export const GET = route(async () => {
  const auth = await requireAuth(['admin']);
  const ctx = { userId: auth.userId, role: auth.role };

  const payload = await withContext(ctx, async (client) => {
    const settings = await fetchSettings(client);
    const tz = settings.timezone;
    const now = new Date();
    const todayStr = dateStrInTz(now, tz);
    const monthStartStr = `${todayStr.slice(0, 7)}-01`;
    const monthNext = new Date(`${monthStartStr}T12:00:00Z`);
    monthNext.setUTCMonth(monthNext.getUTCMonth() + 1);
    const monthNextStr = monthNext.toISOString().slice(0, 10);

    const today = dayRange(todayStr, tz);
    const month = dayRange(monthStartStr, tz);
    const monthEnd = { end: dayRange(monthNextStr, tz).start };
    const chartStartStr = addDaysToDateStr(todayStr, -13);
    const chartStart = dayRange(chartStartStr, tz).start;
    const next7StartStr = addDaysToDateStr(todayStr, 1);
    const next7EndStr = addDaysToDateStr(todayStr, 7);
    const next7 = { start: dayRange(next7StartStr, tz).start, end: dayRange(addDaysToDateStr(next7EndStr, 1), tz).start };

    const [
      todayPaidRes, monthPaidRes, todayApptRes, monthApptRes, pendingRes, topServicesRes,
      barberRes, barberPaidRes, dailyPaidRes, dailyApptRes, upcomingRes, activityRes, expectedRes,
    ] = await Promise.all([
      client.query<{ total: number; count: number }>(
        "select coalesce(sum(amount_cents), 0)::int as total, count(*)::int as count from payments where status = 'paid' and paid_at >= $1 and paid_at < $2",
        [today.start, today.end],
      ),
      client.query<{ total: number; count: number; refunded: number; refunded_count: number }>(
        `select coalesce(sum(amount_cents) filter (where status = 'paid'), 0)::int as total,
                count(*) filter (where status = 'paid')::int as count,
                coalesce(sum(amount_cents) filter (where status = 'refunded'), 0)::int as refunded,
                count(*) filter (where status = 'refunded')::int as refunded_count
         from payments where paid_at >= $1 and paid_at < $2`,
        [month.start, monthEnd.end],
      ),
      client.query<{ status: string; count: number }>(
        'select status::text, count(*)::int as count from appointments where starts_at >= $1 and starts_at < $2 group by status',
        [today.start, today.end],
      ),
      client.query<{ total: number; completed: number; cancelled: number }>(
        `select count(*) filter (where status <> 'cancelled')::int as total,
                count(*) filter (where status = 'completed')::int as completed,
                count(*) filter (where status = 'cancelled')::int as cancelled
         from appointments where starts_at >= $1 and starts_at < $2`,
        [month.start, monthEnd.end],
      ),
      client.query<{ count: number; total: number }>(
        `select count(*)::int as count, coalesce(sum(a.price_cents), 0)::int as total
         from appointments a left join payments p on p.appointment_id = a.id
         where a.status = 'completed' and p.id is null`,
      ),
      client.query<{ name: string; paid_count: number; revenue_cents: number }>(
        `select s.name, count(*)::int as paid_count, sum(p.amount_cents)::int as revenue_cents
         from payments p
         join appointments a on a.id = p.appointment_id
         join services s on s.id = a.service_id
         where p.status = 'paid' and p.paid_at >= $1 and p.paid_at < $2
         group by s.name order by revenue_cents desc limit 5`,
        [month.start, monthEnd.end],
      ),
      client.query<{ id: string; name: string; photo_url: string | null; appointments_count: number; completed_count: number }>(
        `select b.id, b.name, b.photo_url,
                count(a.id) filter (where a.status <> 'cancelled')::int as appointments_count,
                count(a.id) filter (where a.status = 'completed')::int as completed_count
         from barbers b
         left join appointments a on a.barber_id = b.id and a.starts_at >= $1 and a.starts_at < $2
         group by b.id, b.name, b.photo_url, b.sort_order
         order by b.sort_order asc, b.name asc`,
        [month.start, monthEnd.end],
      ),
      client.query<{ barber_id: string; revenue_cents: number; paid_count: number }>(
        `select a.barber_id, sum(p.amount_cents)::int as revenue_cents, count(*)::int as paid_count
         from payments p join appointments a on a.id = p.appointment_id
         where p.status = 'paid' and p.paid_at >= $1 and p.paid_at < $2
         group by a.barber_id`,
        [month.start, monthEnd.end],
      ),
      client.query<{ day: string; revenue_cents: number; paid_count: number }>(
        `select timezone($3, p.paid_at)::date::text as day, sum(p.amount_cents)::int as revenue_cents, count(*)::int as paid_count
         from payments p where p.status = 'paid' and p.paid_at >= $1 and p.paid_at < $2
         group by 1`,
        [chartStart, today.end, tz],
      ),
      client.query<{ day: string; total: number; completed: number }>(
        `select timezone($3, starts_at)::date::text as day,
                count(*) filter (where status <> 'cancelled')::int as total,
                count(*) filter (where status = 'completed')::int as completed
         from appointments where starts_at >= $1 and starts_at < $2
         group by 1`,
        [chartStart, today.end, tz],
      ),
      client.query(
        `select a.id, a.code, a.starts_at, a.ends_at, a.status::text, a.price_cents,
                c.name as client_name, c.phone as client_phone, b.name as barber_name, s.name as service_name,
                p.status::text as payment_status
         from appointments a
         join clients c on c.id = a.client_id
         join barbers b on b.id = a.barber_id
         join services s on s.id = a.service_id
         left join payments p on p.appointment_id = a.id
         where a.status in ('scheduled', 'confirmed', 'in_progress') and a.ends_at >= now()
         order by a.starts_at asc limit 8`,
      ),
      client.query<{ id: number; action: string; entity_type: string | null; entity_id: string | null; actor_role: string; metadata: Record<string, unknown>; created_at: Date }>(
        'select id, action, entity_type, entity_id, actor_role, metadata, created_at from audit_logs order by created_at desc limit 8',
      ),
      client.query<{ count: number; total: number }>(
        `select count(*)::int as count, coalesce(sum(price_cents), 0)::int as total
         from appointments
         where status in ('scheduled', 'confirmed') and starts_at >= $1 and starts_at < $2`,
        [next7.start, next7.end],
      ),
    ]);

    // Série diária dos últimos 14 dias
    const paidByDay = new Map(dailyPaidRes.rows.map((r) => [r.day, r]));
    const apptByDay = new Map(dailyApptRes.rows.map((r) => [r.day, r]));
    const series = Array.from({ length: 14 }, (_, i) => {
      const date = addDaysToDateStr(chartStartStr, i);
      const paid = paidByDay.get(date);
      const appt = apptByDay.get(date);
      return {
        date,
        revenueCents: paid?.revenue_cents ?? 0,
        paidCount: paid?.paid_count ?? 0,
        appointments: appt?.total ?? 0,
        completed: appt?.completed ?? 0,
      };
    });

    const todayByStatus: Record<string, number> = {};
    for (const row of todayApptRes.rows) todayByStatus[row.status] = row.count;
    const todayTotal = Object.values(todayByStatus).reduce((a, b) => a + b, 0);
    const todayActive = (todayByStatus.scheduled ?? 0) + (todayByStatus.confirmed ?? 0) + (todayByStatus.in_progress ?? 0);

    const paidByBarber = new Map(barberPaidRes.rows.map((r) => [r.barber_id, r]));

    const monthPaid = monthPaidRes.rows[0];
    const monthRevenue = monthPaid?.total ?? 0;
    const monthPaidCount = monthPaid?.count ?? 0;

    return {
      generatedAt: now.toISOString(),
      timezone: tz,
      todayStr,
      monthLabel: monthStartStr,
      today: {
        revenueCents: todayPaidRes.rows[0]?.total ?? 0,
        paidCount: todayPaidRes.rows[0]?.count ?? 0,
        appointmentsTotal: todayTotal,
        appointmentsActive: todayActive,
        byStatus: todayByStatus,
      },
      month: {
        revenueCents: monthRevenue,
        paidCount: monthPaidCount,
        refundedCents: monthPaid?.refunded ?? 0,
        refundedCount: monthPaid?.refunded_count ?? 0,
        appointmentsCount: monthApptRes.rows[0]?.total ?? 0,
        completedCount: monthApptRes.rows[0]?.completed ?? 0,
        cancelledCount: monthApptRes.rows[0]?.cancelled ?? 0,
        averageTicketCents: monthPaidCount > 0 ? Math.round(monthRevenue / monthPaidCount) : 0,
      },
      pending: {
        unpaidCompletedCount: pendingRes.rows[0]?.count ?? 0,
        unpaidCompletedCents: pendingRes.rows[0]?.total ?? 0,
        expectedNext7DaysCents: expectedRes.rows[0]?.total ?? 0,
        expectedNext7DaysCount: expectedRes.rows[0]?.count ?? 0,
      },
      topServices: topServicesRes.rows.map((r) => ({ name: r.name, paidCount: r.paid_count, revenueCents: r.revenue_cents })),
      barbers: barberRes.rows.map((r) => ({
        id: r.id,
        name: r.name,
        photoUrl: r.photo_url,
        appointmentsCount: r.appointments_count,
        completedCount: r.completed_count,
        revenueCents: paidByBarber.get(r.id)?.revenue_cents ?? 0,
        paidCount: paidByBarber.get(r.id)?.paid_count ?? 0,
      })),
      series,
      upcoming: upcomingRes.rows.map((r) => ({
        id: r.id,
        code: r.code,
        startsAt: new Date(r.starts_at).toISOString(),
        endsAt: new Date(r.ends_at).toISOString(),
        status: r.status,
        priceCents: r.price_cents,
        clientName: r.client_name,
        clientPhone: r.client_phone,
        barberName: r.barber_name,
        serviceName: r.service_name,
        paymentStatus: r.payment_status ?? null,
      })),
      activity: activityRes.rows.map((r) => ({
        id: String(r.id),
        action: r.action,
        entityType: r.entity_type,
        entityId: r.entity_id,
        actorRole: r.actor_role,
        metadata: r.metadata,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    };
  });

  return ok(payload);
});
