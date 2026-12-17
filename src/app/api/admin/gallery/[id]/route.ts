import { route, ok, parseBody, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { notFound } from '@/lib/errors';
import { writeAudit } from '@/lib/audit';
import { mapGalleryItem } from '@/lib/data';
import { galleryItemSchema, uuidSchema } from '@/lib/validation';

type RouteParams = RouteContext;

export const PATCH = route(async (req, context: RouteParams) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Imagem não encontrada.');
  const input = await parseBody(req, galleryItemSchema);

  const item = await withContext(auth, async (db) => {
    const existing = await db.query('select id from gallery_items where id = $1', [id.data]);
    if (!existing.rows[0]) throw notFound('Imagem não encontrada.');
    await db.query(
      `update gallery_items set image_url = $1, title = $2, caption = $3, sort_order = $4, active = $5 where id = $6`,
      [input.imageUrl, input.title, input.caption || null, input.sortOrder, input.active, id.data],
    );
    await writeAudit(db, auth, {
      action: 'gallery.updated',
      entityType: 'gallery_item',
      entityId: id.data,
      metadata: { title: input.title, active: input.active },
    });
    const row = await db.query('select * from gallery_items where id = $1', [id.data]);
    return mapGalleryItem(row.rows[0]);
  });

  return ok({ item });
});

export const DELETE = route(async (_req, context: RouteParams) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Imagem não encontrada.');

  await withContext(auth, async (db) => {
    const existing = await db.query('select id, title from gallery_items where id = $1', [id.data]);
    if (!existing.rows[0]) throw notFound('Imagem não encontrada.');
    await db.query('delete from gallery_items where id = $1', [id.data]);
    await writeAudit(db, auth, {
      action: 'gallery.deleted',
      entityType: 'gallery_item',
      entityId: id.data,
      metadata: { title: existing.rows[0].title },
    });
  });

  return ok({ deleted: true, id: id.data });
});
