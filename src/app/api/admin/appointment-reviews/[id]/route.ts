import { ok, parseBody, route, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { notFound } from '@/lib/errors';
import { adminReviewUpdateSchema, uuidSchema } from '@/lib/validation';
import { fetchAdminReview } from '@/lib/reviews';

export const PATCH = route(async (req, context: RouteContext) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Avaliação não encontrada.');
  const input = await parseBody(req, adminReviewUpdateSchema);

  const review = await withContext(auth, async (db) => {
    // A moderação nunca altera notas ou comentário (protegidos por trigger no banco).
    if (input.action === 'hide') {
      const res = await db.query(
        `update appointment_reviews
           set visible = false, hidden_reason = $2, hidden_by = $3, hidden_at = now()
         where id = $1 returning id`,
        [id.data, input.reason, auth.user.id],
      );
      if (!res.rows[0]) throw notFound('Avaliação não encontrada.');
      await writeAudit(db, auth, {
        action: 'review.hidden',
        entityType: 'appointment_review',
        entityId: id.data,
        metadata: { reason: input.reason },
      });
    } else if (input.action === 'unhide') {
      const res = await db.query(
        `update appointment_reviews
           set visible = true, hidden_reason = null, hidden_by = null, hidden_at = null
         where id = $1 returning id`,
        [id.data],
      );
      if (!res.rows[0]) throw notFound('Avaliação não encontrada.');
      await writeAudit(db, auth, { action: 'review.unhidden', entityType: 'appointment_review', entityId: id.data });
    } else if (input.action === 'reply') {
      const res = await db.query(
        `update appointment_reviews
           set reply = $2, replied_by = $3, replied_at = now()
         where id = $1 returning id`,
        [id.data, input.reply, auth.user.id],
      );
      if (!res.rows[0]) throw notFound('Avaliação não encontrada.');
      await writeAudit(db, auth, {
        action: 'review.replied',
        entityType: 'appointment_review',
        entityId: id.data,
      });
    } else {
      const reportRes = await db.query<{ id: string; status: string }>(
        `select id, status::text as status from review_reports where id = $1 and review_id = $2 for update`,
        [input.reportId, id.data],
      );
      if (!reportRes.rows[0]) throw notFound('Denúncia não encontrada.');
      if (reportRes.rows[0].status !== 'open') throw notFound('Esta denúncia já foi analisada.');
      await db.query(
        `update review_reports
           set status = $2::report_status, resolution_note = $3, resolved_by = $4, resolved_at = now()
         where id = $1`,
        [input.reportId, input.status, input.note || null, auth.user.id],
      );
      await writeAudit(db, auth, {
        action: 'review.report_resolved',
        entityType: 'appointment_review',
        entityId: id.data,
        metadata: { reportId: input.reportId, status: input.status, note: input.note || null },
      });
    }
    const updated = await fetchAdminReview(db, id.data);
    if (!updated) throw notFound('Avaliação não encontrada.');
    return updated;
  });

  return ok({ review });
});
