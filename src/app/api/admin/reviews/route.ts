import { route, ok, created, parseBody } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { unprocessable } from '@/lib/errors';
import { writeAudit } from '@/lib/audit';
import { mapReview } from '@/lib/data';
import { fetchCurrentEstablishmentId } from '@/lib/establishment';
import { reviewSchema } from '@/lib/validation';
import type { AdminReview } from '@/types/admin';

const REVIEW_SELECT = `select r.*, s.name as service_name from reviews r left join services s on s.id = r.service_id`;

export const GET = route(async () => {
  const auth = await requireAuth(['admin']);
  const data = await withContext(auth, async (client) => {
    const result = await client.query(`${REVIEW_SELECT} order by r.featured desc, r.created_at desc`);
    const items: AdminReview[] = result.rows.map(mapReview);
    return { items };
  });
  return ok(data);
});

export const POST = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const input = await parseBody(req, reviewSchema);

  const review = await withContext(auth, async (db) => {
    if (input.serviceId) {
      const exists = await db.query('select 1 from services where id = $1', [input.serviceId]);
      if (exists.rowCount === 0) throw unprocessable('Serviço não encontrado.', { fieldErrors: { serviceId: 'Serviço não encontrado.' } });
    }
    const establishmentId = await fetchCurrentEstablishmentId(db);
    const inserted = await db.query<{ id: string }>(
      `insert into reviews (establishment_id, client_name, rating, comment, service_id, approved, featured, is_demo)
       values ($1, $2, $3, $4, $5, $6, $7, false) returning id`,
      [establishmentId, input.clientName, input.rating, input.comment, input.serviceId ?? null, input.approved, input.featured],
    );
    const id = inserted.rows[0].id;
    await writeAudit(db, auth, {
      action: 'review.created',
      entityType: 'review',
      entityId: id,
      metadata: { rating: input.rating, approved: input.approved },
    });
    const row = await db.query(`${REVIEW_SELECT} where r.id = $1`, [id]);
    return mapReview(row.rows[0]);
  });

  return created({ review });
});
