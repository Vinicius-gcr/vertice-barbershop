import { getSearchParams, ok, route, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { notFound } from '@/lib/errors';
import { uuidSchema } from '@/lib/validation';
import { fetchBarberHistory } from '@/lib/barber-management';

export const dynamic = 'force-dynamic';

const CATEGORIES = new Set(['service', 'price', 'discount', 'gallery', 'profile', 'availability', 'schedule', 'permissions']);

export const GET = route(async (req, context: RouteContext) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Profissional não encontrado.');
  const search = getSearchParams(req);
  const categoryParam = search.get('category');
  const category = categoryParam && CATEGORIES.has(categoryParam) ? categoryParam : null;
  const limitParam = Number.parseInt(search.get('limit') || '', 10);
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(300, limitParam) : 200;

  const data = await withContext(auth, async (db) => {
    const barberRes = await db.query<{ id: string; name: string }>('select id, name from barbers where id = $1', [id.data]);
    const barber = barberRes.rows[0];
    if (!barber) throw notFound('Profissional não encontrado.');
    const items = await fetchBarberHistory(db, id.data, { category, limit });
    return { barber, items };
  });

  return ok(data);
});
