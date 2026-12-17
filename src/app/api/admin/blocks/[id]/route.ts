import { route, ok, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { notFound } from '@/lib/errors';
import { writeAudit } from '@/lib/audit';
import { uuidSchema } from '@/lib/validation';

type RouteParams = RouteContext;

export const DELETE = route(async (_req, context: RouteParams) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Bloqueio não encontrado.');

  await withContext(auth, async (db) => {
    const existing = await db.query<{ id: string; barber_id: string }>('select id, barber_id from schedule_blocks where id = $1', [id.data]);
    if (!existing.rows[0]) throw notFound('Bloqueio não encontrado.');
    await db.query('delete from schedule_blocks where id = $1', [id.data]);
    await writeAudit(db, auth, {
      action: 'block.deleted',
      entityType: 'schedule_block',
      entityId: id.data,
      metadata: { barberId: existing.rows[0].barber_id },
    });
  });
  return ok({ deleted: true, id: id.data });
});
