import type { PoolClient } from 'pg';
import { fromZonedTime } from 'date-fns-tz';
import { withContext } from './db';
import { fetchSettings } from './data';
import { addDaysToDateStr, dateStrInTz, weekdayOfDateStr } from './format';
import type { AuthContext, AvailabilityResult, AvailabilitySlot } from '@/types';

export type AvailabilityInput = {
  serviceId: string;
  barberId: string;
  dateStr: string;
  ctx?: AuthContext;
  ignoreLead?: boolean;
  ignoreMaxAdvance?: boolean;
  excludeInterval?: { start: string; end: string } | null;
  durationMinOverride?: number;
};

function toMinutes(time: string) {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

function fromMinutes(total: number) {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number) {
  return aStart < bEnd && aEnd > bStart;
}

export async function computeAvailability(client: PoolClient, input: AvailabilityInput): Promise<AvailabilityResult> {
  const { serviceId, barberId, dateStr } = input;
  const weekday = weekdayOfDateStr(dateStr);
  const base: AvailabilityResult = { date: dateStr, weekday, closed: false, reason: null, slots: [] };

  const settings = await fetchSettings(client);
  const tz = settings.timezone;

  const serviceRes = await client.query<{ id: string; duration_min: number; active: boolean }>(
    'select id, duration_min, active from services where id = $1',
    [serviceId],
  );
  const service = serviceRes.rows[0];
  if (!service || !service.active) return { ...base, closed: true, reason: 'service' };

  const barberRes = await client.query<{ id: string; active: boolean }>(
    'select id, active from barbers where id = $1',
    [barberId],
  );
  const barber = barberRes.rows[0];
  if (!barber || !barber.active) return { ...base, closed: true, reason: 'barber' };

  const link = await client.query<{ active: boolean; visible: boolean; duration_min: number | null }>(
    'select active, visible, duration_min from barber_services where barber_id = $1 and service_id = $2',
    [barberId, serviceId],
  );
  const offer = link.rows[0];
  if (!offer || !offer.active || !offer.visible) return { ...base, closed: true, reason: 'service' };

  const [hoursRes, scheduleRes] = await Promise.all([
    client.query('select * from business_hours where establishment_id = $1 and weekday = $2', [settings.establishmentId, weekday]),
    client.query('select * from barber_schedules where barber_id = $1 and weekday = $2', [barberId, weekday]),
  ]);
  const hours = hoursRes.rows[0];
  const schedule = scheduleRes.rows[0];

  if (!hours || hours.closed) return { ...base, closed: true, reason: 'closed' };
  if (!schedule || schedule.is_day_off) return { ...base, closed: true, reason: 'schedule' };

  const today = dateStrInTz(new Date(), tz);
  if (dateStr < today) return { ...base, closed: true, reason: 'past' };
  if (!input.ignoreMaxAdvance && dateStr > addDaysToDateStr(today, settings.maxAdvanceDays)) {
    return { ...base, closed: true, reason: 'advance' };
  }

  const duration = input.durationMinOverride ?? offer.duration_min ?? service.duration_min;
  if (typeof duration !== 'number' || duration < 10) return { ...base, closed: true, reason: 'service' };

  const workStart = Math.max(toMinutes(hours.open_time.slice(0, 5)), toMinutes(schedule.start_time.slice(0, 5)));
  const workEnd = Math.min(toMinutes(hours.close_time.slice(0, 5)), toMinutes(schedule.end_time.slice(0, 5)));
  if (workEnd - workStart < duration) return base;

  const breaks: Array<[number, number]> = [];
  if (hours.break_start && hours.break_end) {
    breaks.push([toMinutes(hours.break_start.slice(0, 5)), toMinutes(hours.break_end.slice(0, 5))]);
  }
  if (schedule.break_start && schedule.break_end) {
    breaks.push([toMinutes(schedule.break_start.slice(0, 5)), toMinutes(schedule.break_end.slice(0, 5))]);
  }

  const dayStart = fromZonedTime(`${dateStr} 00:00:00`, tz);
  const nextDateStr = addDaysToDateStr(dateStr, 1);
  const dayEnd = fromZonedTime(`${nextDateStr} 00:00:00`, tz);
  const busyRes = await client.query<{ kind: string; start_at: Date; end_at: Date }>(
    'select * from get_busy_intervals($1, $2, $3)',
    [barberId, dayStart, dayEnd],
  );

  const excludeStart = input.excludeInterval ? new Date(input.excludeInterval.start).getTime() : null;
  const excludeEnd = input.excludeInterval ? new Date(input.excludeInterval.end).getTime() : null;

  const busy = busyRes.rows
    .filter((row) => !(excludeStart !== null && excludeEnd !== null && row.kind === 'appointment'
      && new Date(row.start_at).getTime() === excludeStart && new Date(row.end_at).getTime() === excludeEnd))
    .map((row) => ({ start: new Date(row.start_at).getTime(), end: new Date(row.end_at).getTime() }));

  const earliest = Date.now() + (input.ignoreLead ? 0 : settings.minLeadMinutes * 60_000);
  const slots: AvailabilitySlot[] = [];
  const interval = settings.slotIntervalMin;

  for (let startMin = workStart; startMin + duration <= workEnd; startMin += interval) {
    const endMin = startMin + duration;
    if (breaks.some(([bStart, bEnd]) => overlaps(startMin, endMin, bStart, bEnd))) continue;

    const startsAt = fromZonedTime(`${dateStr} ${fromMinutes(startMin)}:00`, tz);
    const endsAt = new Date(startsAt.getTime() + duration * 60_000);
    if (startsAt.getTime() < earliest) continue;
    if (busy.some((b) => startsAt.getTime() < b.end && endsAt.getTime() > b.start)) continue;

    const period: AvailabilitySlot['period'] = startMin < 12 * 60 ? 'morning' : startMin < 18 * 60 ? 'afternoon' : 'evening';
    slots.push({ time: fromMinutes(startMin), startsAt: startsAt.toISOString(), period });
  }

  return { ...base, slots };
}

export async function getAvailability(input: AvailabilityInput): Promise<AvailabilityResult> {
  const ctx: AuthContext = input.ctx ?? { userId: null, role: 'anon' };
  return withContext(ctx, (client) => computeAvailability(client, input));
}

export function slotDateTime(dateStr: string, time: string, tz: string) {
  return fromZonedTime(`${dateStr} ${time}:00`, tz);
}
