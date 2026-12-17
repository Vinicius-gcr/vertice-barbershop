import { getSearchParams, ok, paginationFrom, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { mapRedemption } from '@/lib/loyalty';
import type { AdminListResponse } from '@/types/admin';
import type { RewardRedemption } from '@/types/expansion';

const EFFECTIVE_STATUS = `case when r.status = 'active' and r.expires_at is not null and r.expires_at < now() then 'expired' else r.status::text end`;
const ALLOWED = new Set(['active', 'used', 'expired', 'cancelled']);

export const dynamic = 'force-dynamic';

export const GET = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const params = getSearchParams(req);
  const status = params.get('status') || '';
  const q = (params.get('q') || '').trim().slice(0, 80);
  const { page, pageSize, offset } = paginationFrom(req, 20, 100);

  const data = await withContext(auth, async (db) => {
    const conditions: string[] = [];
    const values: unknown[] = [];
    if (ALLOWED.has(status)) {
      values.push(status);
      conditions.push(`${EFFECTIVE_STATUS} = $${values.length}`);
    }
    if (q) {
      const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
      values.push(like);
      conditions.push(`(r.code ilike $${values.length} or c.name ilike $${values.length} or r.snapshot_name ilike $${values.length})`);
    }
    const where = conditions.length ? `where ${conditions.join(' and ')}` : '';
    const from = `from reward_redemptions r
      join clients c on c.id = r.client_id
      left join services s on s.id = r.service_id`;
    const countRes = await db.query<{ count: number }>(`select count(*)::int as count ${from} ${where}`, values);
    const total = countRes.rows[0]?.count ?? 0;
    const listRes = await db.query(
      `select r.*, c.name as client_name, s.name as service_name
       ${from} ${where}
       order by r.created_at desc limit ${pageSize} offset ${offset}`,
      values,
    );
    const response: AdminListResponse<RewardRedemption> = {
      items: listRes.rows.map(mapRedemption),
      pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    };
    return response;
  });

  return ok(data);
});
