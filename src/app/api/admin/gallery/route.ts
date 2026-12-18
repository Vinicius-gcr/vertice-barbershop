import { route, ok, created, parseBody } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { mapGalleryItem } from '@/lib/data';
import { fetchCurrentEstablishmentId } from '@/lib/establishment';
import { galleryItemSchema } from '@/lib/validation';

const SELECT = 'select * from gallery_items';

export const GET = route(async () => {
  const auth = await requireAuth(['admin']);
  const data = await withContext(auth, async (client) => {
    const result = await client.query(`${SELECT} order by sort_order asc, title asc`);
    return { items: result.rows.map(mapGalleryItem) };
  });
  return ok(data);
});

export const POST = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const input = await parseBody(req, galleryItemSchema);

  const item = await withContext(auth, async (db) => {
    const establishmentId = await fetchCurrentEstablishmentId(db);
    const inserted = await db.query<{ id: string }>(
      `insert into gallery_items (establishment_id, image_url, title, caption, sort_order, active, is_demo)
       values ($1, $2, $3, $4, $5, $6, false) returning id`,
      [establishmentId, input.imageUrl, input.title, input.caption || null, input.sortOrder, input.active],
    );
    const id = inserted.rows[0].id;
    await writeAudit(db, auth, {
      action: 'gallery.created',
      entityType: 'gallery_item',
      entityId: id,
      metadata: { title: input.title },
    });
    const row = await db.query(`${SELECT} where id = $1`, [id]);
    return mapGalleryItem(row.rows[0]);
  });

  return created({ item });
});
