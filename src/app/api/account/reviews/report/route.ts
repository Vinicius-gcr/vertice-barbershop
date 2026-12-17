import { created, parseBody, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { enforceRateLimit } from '@/lib/rate-limit';
import { reviewReportSchema } from '@/lib/validation';

export const POST = route(async (req) => {
  const auth = await requireAuth(['client']);
  await enforceRateLimit(`review-report:user:${auth.userId}`, 20, 3600);
  const input = await parseBody(req, reviewReportSchema);

  const report = await withContext(auth, async (db) => {
    const res = await db.query<{ id: string }>('select report_review($1, $2, $3) as id', [
      input.reviewId,
      input.reason,
      input.details ?? null,
    ]);
    return res.rows[0]?.id ?? null;
  });

  return created({ report: { id: report } });
});
