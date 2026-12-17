import type { PoolClient } from 'pg';
import { fromZonedTime } from 'date-fns-tz';
import type { AuthContext, Settings } from '@/types';
import { ApiError } from '@/lib/errors';
import type { BarberPerformance, AvailabilityRequest } from '@/types/expansion';
import type { BarberPermissions } from '@/types/barber-management';
import { currentMonthRange, dayRange } from '@/lib/admin';
import { ADMIN_APPOINTMENT_SELECT, mapAdminAppointment } from '@/lib/admin-appointments';
import { mapScheduleRow } from '@/lib/admin-barbers';
import { mapBarberReview } from '@/lib/reviews';
import { addDaysToDateStr, dateStrInTz, weekdayOfDateStr } from '@/lib/format';
import { fetchBarberPermissions } from '@/lib/barber-management';

type Row = Record<string, any>;

export type BarberSelf = {
  id: string;
  userId: string | null;
  name: string;
  slug: string;
  email: string | null;
  phone: string | null;
  photoUrl: string | null;
  bio: string;
  experience: string;
  specialties: string[];
  instagram: string | null;
  facebook: string | null;
  tiktok: string | null;
  website: string | null;
  nameLocked: boolean;
  active: boolean;
  commissionPercent: number | null;
  permissions: BarberPermissions;
};

export async function getBarberForUser(client: PoolClient, userId: string): Promise<BarberSelf | null> {
  const res = await client.query(
    `select b.id, b.user_id, b.name, b.slug, b.photo_url, b.bio, b.experience, b.specialties, b.instagram,
            b.facebook, b.tiktok, b.website, b.name_locked, b.active, b.commission_percent,
            u.email, u.phone
     from barbers b left join users u on u.id = b.user_id
     where b.user_id = $1 limit 1`,
    [userId],
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id ?? null,
    name: row.name,
    slug: row.slug,
    email: row.email ?? null,
    phone: row.phone ?? null,
    photoUrl: row.photo_url ?? null,
    bio: row.bio ?? '',
    experience: row.experience ?? '',
    specialties: row.specialties ?? [],
    instagram: row.instagram ?? null,
    facebook: row.facebook ?? null,
    tiktok: row.tiktok ?? null,
    website: row.website ?? null,
    nameLocked: Boolean(row.name_locked),
    active: row.active,
    commissionPercent: row.commission_percent === null || row.commission_percent === undefined ? null : Number(row.commission_percent),
    permissions: await fetchBarberPermissions(client, row.id),
  };
}

export async function requireBarberSelf(client: PoolClient, auth: AuthContext): Promise<BarberSelf> {
  const barber = await getBarberForUser(client, auth.userId ?? '');
  if (!barber) throw new ApiError(409, 'NOT_LINKED', 'Seu usuário não está vinculado a um cadastro de profissional.');
  return barber;
}

export function mapAvailabilityRequest(row: Row): AvailabilityRequest {
  return {
    id: row.id,
    barberId: row.barber_id,
    barberName: row.barber_name ?? null,
    type: row.type,
    startAt: new Date(row.start_at).toISOString(),
    endAt: new Date(row.end_at).toISOString(),
    reason: row.reason ?? '',
    status: row.status,
    reviewNote: row.review_note ?? null,
    reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
    scheduleBlockId: row.schedule_block_id ?? null,
    isDemo: row.is_demo,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

const MONTH_LABELS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function monthKey(year: number, monthZeroBased: number) {
  const d = new Date(Date.UTC(year, monthZeroBased, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function commissionFor(amountCents: number, percent: number) {
  return Math.round((amountCents * percent) / 100);
}

export async function fetchBarberPerformance(client: PoolClient, barber: BarberSelf, settings: Settings): Promise<BarberPerformance> {
  const tz = settings.timezone;
  const now = new Date();
  const todayStr = dateStrInTz(now, tz);
  const today = dayRange(todayStr, tz);
  const month = currentMonthRange(tz, now);
  const weekday = weekdayOfDateStr(todayStr);
  const weekStartStr = addDaysToDateStr(todayStr, -((weekday + 6) % 7));
  const weekStart = fromZonedTime(`${weekStartStr} 00:00:00`, tz);
  const pct = barber.commissionPercent ?? settings.defaultCommissionPercent;

  const y = Number(todayStr.slice(0, 4));
  const m = Number(todayStr.slice(5, 7)) - 1;
  const months = Array.from({ length: 6 }, (_, idx) => {
    const offset = 5 - idx;
    return monthKey(y, m - offset);
  });
  const firstMonthStart = fromZonedTime(`${months[0]}-01 00:00:00`, tz);

  const [
    todayRes, todayCountRes, monthCompletedRes, monthPaidRes, weekPaidRes, upcomingRes,
    ratingRes, monthlyPaidRes, monthlyCompletedRes, topRes, commissionsRes, reviewsRes, scheduleRes, servicesRes,
  ] = await Promise.all([
    client.query(
      `${ADMIN_APPOINTMENT_SELECT} where a.barber_id = $1 and a.starts_at >= $2 and a.starts_at < $3 order by a.starts_at asc`,
      [barber.id, today.start, today.end],
    ),
    client.query<{ count: number }>(
      `select count(*)::int as count from appointments where barber_id = $1 and starts_at >= $2 and starts_at < $3 and status <> 'cancelled'`,
      [barber.id, today.start, today.end],
    ),
    client.query<{ count: number }>(
      `select count(*)::int as count from appointments where barber_id = $1 and status = 'completed' and starts_at >= $2 and starts_at < $3`,
      [barber.id, month.start, month.end],
    ),
    client.query<{ revenue: number; cnt: number }>(
      `select coalesce(sum(p.amount_cents), 0)::int as revenue, count(*)::int as cnt
       from payments p join appointments a on a.id = p.appointment_id
       where p.status = 'paid' and a.barber_id = $1 and p.paid_at >= $2 and p.paid_at < $3`,
      [barber.id, month.start, month.end],
    ),
    client.query<{ revenue: number; cnt: number }>(
      `select coalesce(sum(p.amount_cents), 0)::int as revenue, count(*)::int as cnt
       from payments p join appointments a on a.id = p.appointment_id
       where p.status = 'paid' and a.barber_id = $1 and p.paid_at >= $2 and p.paid_at < $3`,
      [barber.id, weekStart, now],
    ),
    client.query<{ count: number }>(
      `select count(*)::int as count from appointments where barber_id = $1 and starts_at >= now() and status in ('scheduled', 'confirmed')`,
      [barber.id],
    ),
    client.query<{ avg_rating: string; avg_barber_rating: string; total: number }>(
      `select coalesce(round(avg(rating)::numeric, 2), 0) as avg_rating,
              coalesce(round(avg(barber_rating)::numeric, 2), 0) as avg_barber_rating,
              count(*)::int as total
       from appointment_reviews where barber_id = $1`,
      [barber.id],
    ),
    client.query<{ month: string; revenue: number; cnt: number }>(
      `select to_char(p.paid_at at time zone $4, 'YYYY-MM') as month,
              coalesce(sum(p.amount_cents), 0)::int as revenue, count(*)::int as cnt
       from payments p join appointments a on a.id = p.appointment_id
       where p.status = 'paid' and a.barber_id = $1 and p.paid_at >= $2 and p.paid_at < $3
       group by 1`,
      [barber.id, firstMonthStart, month.end, tz],
    ),
    client.query<{ month: string; cnt: number }>(
      `select to_char(a.starts_at at time zone $4, 'YYYY-MM') as month, count(*)::int as cnt
       from appointments a
       where a.barber_id = $1 and a.status = 'completed' and a.starts_at >= $2 and a.starts_at < $3
       group by 1`,
      [barber.id, firstMonthStart, month.end, tz],
    ),
    client.query<{ name: string; count: number; revenue: number }>(
      `select s.name, count(*)::int as count, coalesce(sum(p.amount_cents), 0)::int as revenue
       from appointments a
       join services s on s.id = a.service_id
       left join payments p on p.appointment_id = a.id and p.status = 'paid'
       where a.barber_id = $1 and a.status = 'completed'
       group by s.name order by count desc, revenue desc limit 5`,
      [barber.id],
    ),
    client.query(
      `select p.id as payment_id, p.paid_at, a.code as appointment_code, coalesce(s.name, 'Serviço') as service_name, p.amount_cents
       from payments p join appointments a on a.id = p.appointment_id
       left join services s on s.id = a.service_id
       where p.status = 'paid' and a.barber_id = $1
       order by p.paid_at desc limit 60`,
      [barber.id],
    ),
    client.query(
      `select r.id, r.rating, r.barber_rating, r.comment, r.visible, r.reply, r.replied_at, r.created_at,
              coalesce(s.name, 'Serviço') as service_name, coalesce(c.name, 'Cliente') as client_name
       from appointment_reviews r
       left join services s on s.id = r.service_id
       left join clients c on c.id = r.client_id
       where r.barber_id = $1
       order by r.created_at desc limit 40`,
      [barber.id],
    ),
    client.query('select * from barber_schedules where barber_id = $1 order by weekday asc', [barber.id]),
    client.query<{ name: string }>(
      `select coalesce(bs.offer_name, s.name) as name from barber_services bs join services s on s.id = bs.service_id
       where bs.barber_id = $1 order by 1 asc`,
      [barber.id],
    ),
  ]);

  const monthRevenue = monthPaidRes.rows[0]?.revenue ?? 0;
  const monthPaidCount = monthPaidRes.rows[0]?.cnt ?? 0;
  const weekRevenue = weekPaidRes.rows[0]?.revenue ?? 0;
  const ratingRow = ratingRes.rows[0];
  const monthlyByRevenue = new Map(monthlyPaidRes.rows.map((r) => [r.month, r]));
  const monthlyByCompleted = new Map(monthlyCompletedRes.rows.map((r) => [r.month, r.cnt]));

  return {
    todayStr,
    timezone: tz,
    barber: {
      id: barber.id,
      name: barber.name,
      email: barber.email ?? '',
      photoUrl: barber.photoUrl,
      bio: barber.bio,
      specialties: barber.specialties,
      active: barber.active,
      commissionPercent: pct,
      services: servicesRes.rows.map((r) => r.name),
      schedule: scheduleRes.rows.map(mapScheduleRow),
    },
    stats: {
      todayCount: todayCountRes.rows[0]?.count ?? 0,
      todayCompleted: todayRes.rows.filter((r) => r.status === 'completed').length,
      monthCompleted: monthCompletedRes.rows[0]?.count ?? 0,
      monthRevenueCents: monthRevenue,
      monthCommissionCents: commissionFor(monthRevenue, pct),
      monthTicketCents: monthPaidCount > 0 ? Math.round(monthRevenue / monthPaidCount) : 0,
      monthPaidCount,
      weekRevenueCents: weekRevenue,
      weekCommissionCents: commissionFor(weekRevenue, pct),
      upcomingCount: upcomingRes.rows[0]?.count ?? 0,
    },
    rating: {
      avgRating: Number(ratingRow?.avg_rating ?? 0),
      avgBarberRating: Number(ratingRow?.avg_barber_rating ?? 0),
      total: ratingRow?.total ?? 0,
    },
    monthly: months.map((key) => {
      const revenueCents = monthlyByRevenue.get(key)?.revenue ?? 0;
      return {
        month: key,
        label: MONTH_LABELS[Number(key.slice(5, 7)) - 1] ?? key,
        revenueCents,
        commissionCents: commissionFor(revenueCents, pct),
        completed: monthlyByCompleted.get(key) ?? 0,
      };
    }),
    topServices: topRes.rows.map((r) => ({ name: r.name, count: r.count, revenueCents: r.revenue })),
    commissions: commissionsRes.rows.map((r) => ({
      paymentId: r.payment_id,
      paidAt: new Date(r.paid_at).toISOString(),
      appointmentCode: r.appointment_code,
      serviceName: r.service_name,
      amountCents: r.amount_cents,
      commissionPercent: pct,
      commissionCents: commissionFor(r.amount_cents, pct),
    })),
    reviews: reviewsRes.rows.map(mapBarberReview),
    today: todayRes.rows.map(mapAdminAppointment),
  };
}
