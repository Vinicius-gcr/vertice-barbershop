import { route, ok, parseBody, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { notFound, unprocessable } from '@/lib/errors';
import { writeAudit } from '@/lib/audit';
import { mapReview } from '@/lib/data';
import { reviewSchema, uuidSchema } from '@/lib/validation';

type RouteParams = RouteContext;

const REVIEW_SELECT = `select r.*, s.name as service_name from reviews r left join services s on s.id = r.service_id`;

export const PATCH = route(async (req, context: RouteParams) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Depoimento não encontrado.');
  const input = await parseBody(req, reviewSchema);

  const review = await withContext(auth, async (db) => {
    const existing = await db.query('select id from reviews where id = $1', [id.data]);
    if (!existing.rows[0]) throw notFound('Depoimento não encontrado.');
    if (input.serviceId) {
      const service = await db.query('select 1 from services where id = $1', [input.serviceId]);
      if (service.rowCount === 0) throw unprocessable('Serviço não encontrado.', { fieldErrors: { serviceId: 'Serviço não encontrado.' } });
    }
    await db.query(
      `update reviews set client_name = $1, rating = $2, comment = $3, service_id = $4, approved = $5, featured = $6 where id = $7`,
      [input.clientName, input.rating, input.comment, input.serviceId ?? null, input.approved, input.featured, id.data],
    );
    await writeAudit(db, auth, {
      action: 'review.updated',
      entityType: 'review',
      entityId: id.data,
      metadata: { rating: input.rating, approved: input.approved, featured: input.featured },
    });
    const row = await db.query(`${REVIEW_SELECT} where r.id = $1`, [id.data]);
    return mapReview(row.rows[0]);
  });

  return ok({ review });
});

export const DELETE = route(async (_req, context: RouteParams) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Depoimento não encontrado.');

  await withContext(auth, async (db) => {
    const existing = await db.query('select id from reviews where id = $1', [id.data]);
    if (!existing.rows[0]) throw notFound('Depoimento não encontrado.');
    await db.query('delete from reviews where id = $1', [id.data]);
    await writeAudit(db, auth, { action: 'review.deleted', entityType: 'review', entityId: id.data });
  });

  return ok({ deleted: true, id: id.data });
});
