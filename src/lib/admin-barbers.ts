import type { PoolClient } from 'pg';
import { mapBarber } from './data';
import { DEFAULT_PERMISSIONS, mapPermissionsRow } from './barber-management';
import type { AdminBarber, AdminBlock } from '@/types/admin';
import type { BarberSchedule } from '@/types';

export function mapScheduleRow(row: Record<string, any>): BarberSchedule {
  return {
    weekday: row.weekday,
    isDayOff: row.is_day_off,
    startTime: row.start_time ? String(row.start_time).slice(0, 5) : null,
    endTime: row.end_time ? String(row.end_time).slice(0, 5) : null,
    breakStart: row.break_start ? String(row.break_start).slice(0, 5) : null,
    breakEnd: row.break_end ? String(row.break_end).slice(0, 5) : null,
  };
}

export function mapBlockRow(row: Record<string, any>): AdminBlock {
  return {
    id: row.id,
    barberId: row.barber_id,
    barberName: row.barber_name ?? '',
    startAt: new Date(row.start_at).toISOString(),
    endAt: new Date(row.end_at).toISOString(),
    type: row.type,
    reason: row.reason ?? null,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function replaceBarberServices(client: PoolClient, barberId: string, serviceIds: string[]) {
  const next = serviceIds.length
    ? (await client.query<{ id: string }>('select id from services where id = any($1::uuid[])', [serviceIds])).rows.map((row) => row.id)
    : [];
  const beforeRes = await client.query<{ service_id: string }>(
    'select service_id from barber_services where barber_id = $1',
    [barberId],
  );
  const before = new Set(beforeRes.rows.map((row) => row.service_id));
  const nextSet = new Set(next);
  const added = next.filter((id) => !before.has(id));
  const removed = [...before].filter((id) => !nextSet.has(id));

  // Preserva overrides/promoções dos vínculos mantidos; remove apenas os que saíram.
  await client.query(
    'delete from barber_services where barber_id = $1 and not (service_id = any($2::uuid[]))',
    [barberId, next],
  );
  if (next.length) {
    await client.query(
      `insert into barber_services (barber_id, service_id)
       select $1, unnest($2::uuid[])
       on conflict do nothing`,
      [barberId, next],
    );
  }
  return { added, removed };
}

export async function upsertBarberSchedules(
  client: PoolClient,
  barberId: string,
  schedule: Array<{ weekday: number; isDayOff: boolean; startTime: string | null; endTime: string | null; breakStart?: string | null; breakEnd?: string | null }>,
) {
  for (const day of schedule) {
    const off = day.isDayOff;
    await client.query(
      `insert into barber_schedules (barber_id, weekday, is_day_off, start_time, end_time, break_start, break_end)
       values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (barber_id, weekday) do update set
         is_day_off = excluded.is_day_off,
         start_time = excluded.start_time,
         end_time = excluded.end_time,
         break_start = excluded.break_start,
         break_end = excluded.break_end`,
      [
        barberId,
        day.weekday,
        off,
        off ? null : day.startTime,
        off ? null : day.endTime,
        off ? null : (day.breakStart ?? null),
        off ? null : (day.breakEnd ?? null),
      ],
    );
  }
}

export async function fetchAdminBarbers(
  client: PoolClient,
  range: { start: Date; end: Date },
  onlyId?: string,
): Promise<AdminBarber[]> {
  const filter = onlyId ? 'where b.id = $1' : '';
  const params: unknown[] = onlyId ? [onlyId] : [];

  const barbersRes = await client.query(
    `select b.*, u.email as user_email, u.phone as user_phone, u.active as user_active, (u.id is not null) as has_login
     from barbers b
     left join users u on u.id = b.user_id
     ${filter}
     order by b.sort_order asc, b.name asc`,
    params,
  );
  if (!barbersRes.rows.length) return [];

  const ids = barbersRes.rows.map((row) => row.id as string);
  const [linksRes, schedulesRes, statsRes, revenueRes, blocksRes, permissionsRes] = await Promise.all([
    client.query<{ barber_id: string; service_id: string }>(
      'select barber_id, service_id from barber_services where barber_id = any($1::uuid[])',
      [ids],
    ),
    client.query('select * from barber_schedules where barber_id = any($1::uuid[]) order by weekday asc', [ids]),
    client.query(
      `select a.barber_id,
              count(*) filter (where a.starts_at >= $2 and a.starts_at < $3 and a.status not in ('cancelled', 'no_show'))::int as month_total,
              count(*) filter (where a.starts_at >= $2 and a.starts_at < $3 and a.status = 'completed')::int as month_completed,
              count(*) filter (where a.starts_at >= now() and a.status in ('scheduled', 'confirmed'))::int as upcoming
       from appointments a
       where a.barber_id = any($1::uuid[])
       group by a.barber_id`,
      [ids, range.start, range.end],
    ),
    client.query(
      `select a.barber_id, coalesce(sum(p.amount_cents), 0)::int as revenue, count(*)::int as paid_count
       from payments p join appointments a on a.id = p.appointment_id
       where p.status = 'paid' and p.paid_at >= $2 and p.paid_at < $3 and a.barber_id = any($1::uuid[])
       group by a.barber_id`,
      [ids, range.start, range.end],
    ),
    client.query(
      `select sb.*, b.name as barber_name
       from schedule_blocks sb join barbers b on b.id = sb.barber_id
       where sb.barber_id = any($1::uuid[]) and sb.end_at >= now()
       order by sb.start_at asc`,
      [ids],
    ),
    client.query('select * from barber_permissions where barber_id = any($1::uuid[])', [ids]),
  ]);

  const permissionsByBarber = new Map(permissionsRes.rows.map((row) => [row.barber_id as string, mapPermissionsRow(row)]));
  const linksByBarber = new Map<string, string[]>();
  for (const link of linksRes.rows) {
    const list = linksByBarber.get(link.barber_id) ?? [];
    list.push(link.service_id);
    linksByBarber.set(link.barber_id, list);
  }
  const schedulesByBarber = new Map<string, BarberSchedule[]>();
  for (const row of schedulesRes.rows) {
    const list = schedulesByBarber.get(row.barber_id) ?? [];
    list.push(mapScheduleRow(row));
    schedulesByBarber.set(row.barber_id, list);
  }
  const statsByBarber = new Map(statsRes.rows.map((row) => [row.barber_id as string, row]));
  const revenueByBarber = new Map(revenueRes.rows.map((row) => [row.barber_id as string, row]));
  const blocksByBarber = new Map<string, AdminBlock[]>();
  for (const row of blocksRes.rows) {
    const list = blocksByBarber.get(row.barber_id) ?? [];
    list.push(mapBlockRow(row));
    blocksByBarber.set(row.barber_id, list);
  }

  return barbersRes.rows.map((row) => {
    const base = mapBarber(row, linksByBarber.get(row.id) ?? []);
    const stats = statsByBarber.get(row.id);
    const revenue = revenueByBarber.get(row.id);
    const scheduleMap = new Map((schedulesByBarber.get(row.id) ?? []).map((day) => [day.weekday, day]));
    const schedule: BarberSchedule[] = [];
    for (let weekday = 0; weekday < 7; weekday += 1) {
      schedule.push(
        scheduleMap.get(weekday) ?? {
          weekday,
          isDayOff: true,
          startTime: null,
          endTime: null,
          breakStart: null,
          breakEnd: null,
        },
      );
    }
    return {
      ...base,
      serviceIds: linksByBarber.get(row.id) ?? [],
      email: row.user_email ?? null,
      phone: row.user_phone ?? null,
      hasLogin: Boolean(row.has_login),
      userActive: row.has_login ? Boolean(row.user_active) : false,
      schedule,
      permissions: permissionsByBarber.get(row.id) ?? { ...DEFAULT_PERMISSIONS },
      nameLocked: Boolean(row.name_locked),
      stats: {
        appointmentsMonth: stats?.month_total ?? 0,
        completedMonth: stats?.month_completed ?? 0,
        revenueMonthCents: revenue?.revenue ?? 0,
        upcomingCount: stats?.upcoming ?? 0,
      },
      upcomingBlocks: blocksByBarber.get(row.id) ?? [],
    };
  });
}
