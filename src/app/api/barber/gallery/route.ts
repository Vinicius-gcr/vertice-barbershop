import { created, ok, parseBody, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { enforceRateLimit } from '@/lib/rate-limit';
import { conflict } from '@/lib/errors';
import { barberGalleryCreateSchema } from '@/lib/validation';
import { requireBarberSelf } from '@/lib/barber-data';
import { fetchCurrentEstablishmentId } from '@/lib/establishment';
import {
  BARBER_GALLERY_LIMIT, fetchBarberGallery, logBarberChange, mapBarberGalleryRow,
  requirePermission,
} from '@/lib/barber-management';

export const dynamic = 'force-dynamic';

export const GET = route(async () => {
  const auth = await requireAuth(['barber']);
  const data = await withContext(auth, async (client) => {
    const barber = await requireBarberSelf(client, auth);
    const items = await fetchBarberGallery(client, barber.id);
    return {
      items,
      limit: BARBER_GALLERY_LIMIT,
      permissions: barber.permissions,
      profilePhotoUrl: barber.photoUrl,
    };
  });
  return ok(data);
});

export const POST = route(async (req) => {
  const auth = await requireAuth(['barber']);
  await enforceRateLimit(`barber-gallery:user:${auth.userId}`, 60, 3600);
  const input = await parseBody(req, barberGalleryCreateSchema);

  const item = await withContext(auth, async (client) => {
    const barber = await requireBarberSelf(client, auth);
    requirePermission(barber.permissions, 'addPhotos');

    const countRes = await client.query<{ count: number; next_order: number }>(
      'select count(*)::int as count, coalesce(max(sort_order), 0)::int + 1 as next_order from barber_gallery where barber_id = $1',
      [barber.id],
    );
    if ((countRes.rows[0]?.count ?? 0) >= BARBER_GALLERY_LIMIT) {
      throw conflict('GALLERY_LIMIT_REACHED', `Limite de ${BARBER_GALLERY_LIMIT} fotografias na galeria atingido. Exclua uma imagem antes de adicionar outra.`);
    }

    const establishmentId = await fetchCurrentEstablishmentId(client);
    const inserted = await client.query(
      `insert into barber_gallery (establishment_id, barber_id, image_url, description, category, featured, visible, sort_order)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning *`,
      [establishmentId, barber.id, input.imageUrl, input.description, input.category, input.featured, input.visible, countRes.rows[0]?.next_order ?? 1],
    );
    const row = inserted.rows[0];

    await logBarberChange(client, {
      barberId: barber.id,
      actorUserId: auth.userId,
      actorRole: 'barber',
      category: 'gallery',
      action: 'gallery.added',
      entityType: 'gallery',
      entityId: row.id,
      newValue: {
        imageUrl: row.image_url,
        description: row.description,
        category: row.category,
        featured: row.featured,
        visible: row.visible,
      },
      description: input.description
        ? `Fotografia adicionada à galeria: ${input.description}`
        : 'Fotografia adicionada à galeria.',
    });
    await writeAudit(client, auth, {
      action: 'barber.gallery_added',
      entityType: 'barber_gallery',
      entityId: row.id,
      metadata: { barberId: barber.id, category: row.category, featured: row.featured },
    });

    return mapBarberGalleryRow(row);
  });

  return created({ item });
});
