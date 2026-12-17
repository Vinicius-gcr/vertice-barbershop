import { ok, route } from '@/lib/api';
import { getSearchParams } from '@/lib/api';
import type { NextRequest } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { requireBarberSelf } from '@/lib/barber-data';
import { fetchBarberHistory } from '@/lib/barber-management';

export const dynamic = 'force-dynamic';

const CATEGORIES = new Set(['service', 'price', 'discount', 'gallery', 'profile', 'availability', 'schedule', 'permissions']);

export const GET = route(async (req: NextRequest) => {
  const auth = await requireAuth(['barber']);
  const params = getSearchParams(req);
  const categoryParam = params.get('category');
  const category = categoryParam && CATEGORIES.has(categoryParam) ? categoryParam : null;
  const limitParam = Number.parseInt(params.get('limit') || '', 10);
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(300, limitParam) : 150;

  const items = await withContext(auth, async (client) => {
    const barber = await requireBarberSelf(client, auth);
    return fetchBarberHistory(client, barber.id, { category, limit });
  });
  return ok({ items });
});
