import { route, ok, created, parseBody } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { uniqueSlug } from '@/lib/admin';
import { SERVICE_LIST_SELECT, mapAdminService } from '@/lib/admin-services';
import { fetchCurrentEstablishmentId } from '@/lib/establishment';
import { serviceSchema } from '@/lib/validation';

export const GET = route(async () => {
  const auth = await requireAuth(['admin']);
  const data = await withContext(auth, async (client) => {
    const result = await client.query(`${SERVICE_LIST_SELECT} order by s.sort_order asc, s.name asc`);
    return { items: result.rows.map(mapAdminService) };
  });
  return ok(data);
});

export const POST = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const input = await parseBody(req, serviceSchema);

  const service = await withContext(auth, async (db) => {
    const establishmentId = await fetchCurrentEstablishmentId(db);
    const slug = await uniqueSlug(db, 'services', input.name);
    const inserted = await db.query<{ id: string }>(
      `insert into services (establishment_id, name, slug, description, category, price_cents, duration_min, image_url, active, sort_order)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
      [establishmentId, input.name, slug, input.description || null, input.category, input.priceCents, input.durationMin, input.imageUrl ?? null, input.active, input.sortOrder],
    );
    const id = inserted.rows[0].id;
    await writeAudit(db, auth, {
      action: 'service.created',
      entityType: 'service',
      entityId: id,
      metadata: { name: input.name, priceCents: input.priceCents, durationMin: input.durationMin },
    });
    const row = await db.query(`${SERVICE_LIST_SELECT} where s.id = $1`, [id]);
    return mapAdminService(row.rows[0]);
  });

  return created({ service });
});
