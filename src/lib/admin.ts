import type { PoolClient } from 'pg';
import { fromZonedTime } from 'date-fns-tz';
import { addDaysToDateStr, dateStrInTz } from './format';

export function currentMonthRange(tz: string, now = new Date()) {
  const todayStr = dateStrInTz(now, tz);
  const monthStartStr = `${todayStr.slice(0, 8)}01`;
  const nextMonthStartStr = `${addDaysToDateStr(monthStartStr, 32).slice(0, 8)}01`;
  return { start: dayRange(monthStartStr, tz).start, end: dayRange(nextMonthStartStr, tz).start };
}

export function dayRange(dateStr: string, tz: string) {
  return {
    start: fromZonedTime(`${dateStr} 00:00:00`, tz),
    end: fromZonedTime(`${addDaysToDateStr(dateStr, 1)} 00:00:00`, tz),
  };
}

export function periodRange(fromStr: string, toStr: string, tz: string) {
  return {
    start: fromZonedTime(`${fromStr} 00:00:00`, tz),
    end: fromZonedTime(`${addDaysToDateStr(toStr, 1)} 00:00:00`, tz),
  };
}

export function slugify(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'item';
}

/** Gera um slug único. `table` deve ser sempre um literal interno ('services' | 'barbers'). */
export async function uniqueSlug(client: PoolClient, table: 'services' | 'barbers', base: string, excludeId?: string) {
  const root = slugify(base);
  for (let i = 1; i <= 80; i += 1) {
    const candidate = i === 1 ? root : `${root}-${i}`;
    const result = excludeId
      ? await client.query(`select 1 from ${table} where slug = $1 and id <> $2 limit 1`, [candidate, excludeId])
      : await client.query(`select 1 from ${table} where slug = $1 limit 1`, [candidate]);
    if (result.rowCount === 0) return candidate;
  }
  return `${root}-${Date.now().toString(36)}`;
}

export function closedReasonMessage(reason: string | null, extend = false) {
  switch (reason) {
    case 'closed':
      return 'A barbearia não atende neste dia.';
    case 'schedule':
      return 'O profissional não atende neste dia.';
    case 'past':
      return 'Não é possível agendar em uma data que já passou.';
    case 'service':
      return 'Serviço indisponível ou não realizado por este profissional.';
    case 'barber':
      return 'Profissional indisponível.';
    case 'advance':
      return extend ? 'Data além do limite de antecedência.' : 'Data além do limite de agendamento.';
    default:
      return 'Data indisponível para agendamento.';
  }
}

export const ADMIN_APPOINTMENT_STATUSES = ['scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled', 'no_show'] as const;

export function intParam(value: string | null, fallback: number) {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}
