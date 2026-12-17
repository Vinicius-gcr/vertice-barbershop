import { route, ok, parseBody, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { notFound } from '@/lib/errors';
import { writeAudit } from '@/lib/audit';
import { SERVICE_LIST_SELECT, mapAdminService } from '@/lib/admin-services';
import { serviceSchema, uuidSchema } from '@/lib/validation';

type RouteParams = RouteContext;

export const PATCH = route(async (req, context: RouteParams) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Serviço não encontrado.');
  const input = await parseBody(req, serviceSchema);

  const service = await withContext(auth, async (db) => {
    const existing = await db.query('select id, name from services where id = $1', [id.data]);
    if (!existing.rows[0]) throw notFound('Serviço não encontrado.');
    await db.query(
      `update services
         set name = $1, description = $2, category = $3, price_cents = $4, duration_min = $5, image_url = $6, active = $7, sort_order = $8
       where id = $9`,
      [input.name, input.description || null, input.category, input.priceCents, input.durationMin, input.imageUrl ?? null, input.active, input.sortOrder, id.data],
    );
    await writeAudit(db, auth, {
      action: 'service.updated',
      entityType: 'service',
      entityId: id.data,
      metadata: { name: input.name, priceCents: input.priceCents, durationMin: input.durationMin, active: input.active },
    });
    const row = await db.query(`${SERVICE_LIST_SELECT} where s.id = $1`, [id.data]);
    return mapAdminService(row.rows[0]);
  });

  return ok({ service });
});

export const DELETE = route(async (_req, context: RouteParams) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Serviço não encontrado.');

  await withContext(auth, async (db) => {
    const existing = await db.query<{ name: string }>('select name from services where id = $1', [id.data]);
    if (!existing.rows[0]) throw notFound('Serviço não encontrado.');
    await db.query('delete from services where id = $1', [id.data]);
    await writeAudit(db, auth, {
      action: 'service.deleted',
      entityType: 'service',
      entityId: id.data,
      metadata: { name: existing.rows[0].name },
    });
  });

  return ok({ deleted: true, id: id.data });
});
