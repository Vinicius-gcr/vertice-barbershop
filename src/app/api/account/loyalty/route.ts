import { ok, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { getSettings } from '@/lib/data';
import { fetchClientLoyalty } from '@/lib/loyalty';

export const dynamic = 'force-dynamic';

export const GET = route(async () => {
  const auth = await requireAuth(['client']);
  const settings = await getSettings();
  const loyalty = await withContext(auth, async (db) => {
    const clientRes = await db.query<{ id: string | null }>('select app_client_id() as id');
    return fetchClientLoyalty(db, settings, clientRes.rows[0]?.id ?? '');
  });
  return ok({ loyalty });
});
