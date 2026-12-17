import { ok, route } from '@/lib/api';
import { getAuth } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export const GET = route(async () => {
  const auth = await getAuth();
  return ok({ user: auth.user });
});
