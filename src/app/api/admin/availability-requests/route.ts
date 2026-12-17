import { getSearchParams, ok, paginationFrom, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { mapAvailabilityRequest } from '@/lib/barber-data';
import type { AdminListResponse } from '@/types/admin';
import type { AvailabilityRequest } from '@/types/expansion';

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
      conditions.push(`ar.status::text = $${values.length}`);
    }
    const where = conditions.length ? `where ${conditions.join(' and ')}` : '';
    const countRes = await db.query<{ count: number }>(`select count(*)::int as count from availability_requests ar ${where}`, values);
    const total = countRes.rows[0]?.count ?? 0;
    const listRes = await db.query(
      `select ar.*, b.name as barber_name
       from availability_requests ar join barbers b on b.id = ar.barber_id
       ${where}
       order by (ar.status = 'pending') desc, ar.created_at desc
       limit ${pageSize} offset ${offset}`,
      values,
    );
    const countsRes = await db.query<{ status: string; count: number }>(
      'select status::text as status, count(*)::int as count from availability_requests group by status',
    );
    const counts: Record<string, number> = { pending: 0, approved: 0, rejected: 0, cancelled: 0 };
    for (const row of countsRes.rows) counts[row.status] = row.count;
    const response: AdminListResponse<AvailabilityRequest> & { counts: Record<string, number> } = {
      items: listRes.rows.map(mapAvailabilityRequest),
      pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      counts,
    };
    return response;
  });

  return ok(data);
});
