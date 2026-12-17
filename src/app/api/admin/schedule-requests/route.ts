import { getSearchParams, ok, paginationFrom, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { mapScheduleChangeRequest } from '@/lib/barber-management';
import type { ScheduleChangeRequest } from '@/types/barber-management';

const ALLOWED = new Set(['pending', 'approved', 'rejected', 'cancelled']);

export const dynamic = 'force-dynamic';

export const GET = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const params = getSearchParams(req);
  const status = params.get('status') || '';
  const { page, pageSize, offset } = paginationFrom(req, 20, 100);

  const data = await withContext(auth, async (db) => {
    const conditions: string[] = [];
    const values: unknown[] = [];
    if (ALLOWED.has(status)) {
      values.push(status);
      conditions.push(`r.status::text = $${values.length}`);
    }
    const where = conditions.length ? `where ${conditions.join(' and ')}` : '';
    const countRes = await db.query<{ count: number }>(`select count(*)::int as count from schedule_change_requests r ${where}`, values);
    const total = countRes.rows[0]?.count ?? 0;
    const listRes = await db.query(
      `select r.*, b.name as barber_name
       from schedule_change_requests r join barbers b on b.id = r.barber_id
       ${where}
       order by (r.status = 'pending') desc, r.created_at desc
       limit ${pageSize} offset ${offset}`,
      values,
    );
    const countsRes = await db.query<{ status: string; count: number }>(
      'select status::text as status, count(*)::int as count from schedule_change_requests group by status',
    );
    const counts: Record<string, number> = { pending: 0, approved: 0, rejected: 0, cancelled: 0 };
    for (const row of countsRes.rows) counts[row.status] = row.count;
    return {
      items: listRes.rows.map(mapScheduleChangeRequest) as ScheduleChangeRequest[],
      pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      counts,
    };
  });

  return ok(data);
});
