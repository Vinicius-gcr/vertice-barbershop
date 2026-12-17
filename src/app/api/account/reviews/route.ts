import { created, ok, parseBody, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { enforceRateLimit } from '@/lib/rate-limit';
import { fetchClientReviews } from '@/lib/reviews';
import { appointmentReviewSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export const GET = route(async () => {
  const auth = await requireAuth(['client']);
  const data = await withContext(auth, (db) => fetchClientReviews(db));
  return ok(data);
});

export const POST = route(async (req) => {
  const auth = await requireAuth(['client']);
  await enforceRateLimit(`review:user:${auth.user.id}`, 20, 3600);
  const input = await parseBody(req, appointmentReviewSchema);

  const review = await withContext(auth, async (db) => {
    const res = await db.query<{ id: string; appointment_id: string; rating: number; barber_rating: number; comment: string | null; created_at: Date }>(
      'select * from create_appointment_review($1, $2, $3, $4)',
      [input.appointmentId, input.rating, input.barberRating, input.comment ?? null],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      appointmentId: row.appointment_id,
      rating: row.rating,
      barberRating: row.barber_rating,
      comment: row.comment,
      createdAt: new Date(row.created_at).toISOString(),
    };
  });

  const fresh = await withContext(auth, (db) => fetchClientReviews(db));
  return created({ review, ...fresh });
});
