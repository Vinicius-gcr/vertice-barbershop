import { getSearchParams, ok, paginationFrom, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { fetchSettings } from '@/lib/data';
import { tierForSpend } from '@/lib/loyalty';
import type { AdminListResponse } from '@/types/admin';
import type { AdminLoyaltyClient } from '@/types/expansion';

export const dynamic = 'force-dynamic';

export const GET = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const params = getSearchParams(req);
  const q = (params.get('q') || '').trim().slice(0, 80);
  const { page, pageSize, offset } = paginationFrom(req, 20, 100);

  const data = await withContext(auth, async (db) => {
    const settings = await fetchSettings(db);
    const conditions: string[] = [];
    const values: unknown[] = [];
    if (q) {
      const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
      values.push(like);
      conditions.push(`(c.name ilike $${values.length} or c.email ilike $${values.length} or c.phone ilike $${values.length})`);
    }
    const where = conditions.length ? `where ${conditions.join(' and ')}` : '';
    const countRes = await db.query<{ count: number }>(`select count(*)::int as count from clients c ${where}`, values);
    const total = countRes.rows[0]?.count ?? 0;
    const listRes = await db.query(
      `select c.id, c.name, c.email, c.phone, c.is_demo,
              coalesce((select sum(t.points) from loyalty_transactions t where t.client_id = c.id), 0)::int as points,
              coalesce((select sum(t.points) from loyalty_transactions t where t.client_id = c.id and t.type = 'earn'), 0)::int as total_earned,
              coalesce((select sum(p.amount_cents) from payments p join appointments a on a.id = p.appointment_id
                         where a.client_id = c.id and p.status = 'paid'), 0)::int as total_spent_cents,
              (select max(a.starts_at) from appointments a where a.client_id = c.id and a.status = 'completed') as last_visit_at
       from clients c ${where}
       order by points desc, c.name asc
       limit ${pageSize} offset ${offset}`,
      values,
    );
    const items: AdminLoyaltyClient[] = listRes.rows.map((row) => ({
      clientId: row.id,
      name: row.name,
      email: row.email,
      phone: row.phone,
      points: row.points,
      totalEarned: row.total_earned,
      totalSpentCents: row.total_spent_cents,
      tier: tierForSpend(row.total_spent_cents, settings),
      lastVisitAt: row.last_visit_at ? new Date(row.last_visit_at).toISOString() : null,
      isDemo: row.is_demo,
    }));
    const response: AdminListResponse<AdminLoyaltyClient> = {
      items,
      pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    };
    return response;
  });

  return ok(data);
});
