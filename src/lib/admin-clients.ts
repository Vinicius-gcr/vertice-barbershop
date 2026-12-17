import { conflict } from './errors';
import type { AdminClient } from '@/types/admin';

export type ClientRow = {
  id: string; name: string; email: string | null; phone: string | null; notes: string | null; is_demo: boolean; created_at: Date;
  appointments_count: number; last_visit_at: Date | null; total_spent_cents: number; upcoming_count: number;
  points: number; tier: 'bronze' | 'silver' | 'gold';
};

export const CLIENT_LIST_SELECT = `
  select c.id, c.name, c.email, c.phone, c.notes, c.is_demo, c.created_at,
         (select count(*) from appointments a where a.client_id = c.id)::int as appointments_count,
         (select max(a.starts_at) from appointments a where a.client_id = c.id and a.status = 'completed') as last_visit_at,
         coalesce((select sum(p.amount_cents) from payments p join appointments a on a.id = p.appointment_id
                    where a.client_id = c.id and p.status = 'paid'), 0)::int as total_spent_cents,
         (select count(*) from appointments a where a.client_id = c.id
            and a.status in ('scheduled', 'confirmed') and a.starts_at >= now())::int as upcoming_count,
         coalesce((select sum(t.points) from loyalty_transactions t where t.client_id = c.id), 0)::int as points,
         case
           when coalesce((select sum(p.amount_cents) from payments p join appointments a on a.id = p.appointment_id
                           where a.client_id = c.id and p.status = 'paid'), 0) >= (select tier_gold_min_cents from settings where id = 1) then 'gold'
           when coalesce((select sum(p.amount_cents) from payments p join appointments a on a.id = p.appointment_id
                           where a.client_id = c.id and p.status = 'paid'), 0) >= (select tier_silver_min_cents from settings where id = 1) then 'silver'
           else 'bronze'
         end as tier
  from clients c
`;

export function mapClient(row: ClientRow): AdminClient {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    notes: row.notes,
    isDemo: row.is_demo,
    createdAt: new Date(row.created_at).toISOString(),
    appointmentsCount: row.appointments_count,
    lastVisitAt: row.last_visit_at ? new Date(row.last_visit_at).toISOString() : null,
    totalSpentCents: row.total_spent_cents,
    upcomingCount: row.upcoming_count,
    points: row.points ?? 0,
    tier: row.tier ?? 'bronze',
  };
}

export function clientConflict(error: unknown) {
  const pg = error as { code?: string; constraint?: string };
  if (pg?.code === '23505') {
    if (pg.constraint === 'clients_email_key') return conflict('EMAIL_TAKEN', 'Já existe um cliente cadastrado com este e-mail.');
    if (pg.constraint === 'clients_phone_key') return conflict('PHONE_TAKEN', 'Já existe um cliente cadastrado com este telefone.');
  }
  return null;
}
