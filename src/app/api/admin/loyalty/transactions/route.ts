import { getSearchParams, ok, paginationFrom, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { mapTransaction } from '@/lib/loyalty';
import { uuidSchema } from '@/lib/validation';
import type { AdminListResponse } from '@/types/admin';
import type { LoyaltyTransaction } from '@/types/expansion';

const ALLOWED_TYPES = new Set(['earn', 'redeem', 'reversal', 'adjustment', 'expire']);

export const dynamic = 'force-dynamic';

export const GET = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const params = getSearchParams(req);
  const clientIdRaw = params.get('clientId') || '';
  const type = params.get('type') || '';
  const q = (params.get('q') || '').trim().slice(0, 80);
  const { page, pageSize, offset } = paginationFrom(req, 25, 100);

  const data = await withContext(auth, async (db) => {
    const conditions: string[] = [];
    const values: unknown[] = [];
    const clientId = uuidSchema.safeParse(clientIdRaw);
    if (clientId.success) {
      values.push(clientId.data);
      conditions.push(`t.client_id = $${values.length}`);
    }
    if (ALLOWED_TYPES.has(type)) {
      values.push(type);
      conditions.push(`t.type::text = $${values.length}`);
    }
    if (q) {
      const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
      values.push(like);
      conditions.push(`(c.name ilike $${values.length} or t.description ilike $${values.length})`);
    }
    const where = conditions.length ? `where ${conditions.join(' and ')}` : '';
    const from = 'from loyalty_transactions t join clients c on c.id = t.client_id';
    const countRes = await db.query<{ count: number }>(`select count(*)::int as count ${from} ${where}`, values);
    const total = countRes.rows[0]?.count ?? 0;
    const listRes = await db.query(
      `select t.*, c.name as client_name ${from} ${where} order by t.created_at desc, t.id desc limit ${pageSize} offset ${offset}`,
      values,
    );
    const response: AdminListResponse<LoyaltyTransaction> = {
      items: listRes.rows.map(mapTransaction),
      pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    };
    return response;
  });

  return ok(data);
});
