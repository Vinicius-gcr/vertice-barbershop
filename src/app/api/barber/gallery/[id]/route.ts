import { ok, parseBody, route, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { notFound, unprocessable } from '@/lib/errors';
import { barberGalleryUpdateSchema, uuidSchema } from '@/lib/validation';
import { requireBarberSelf } from '@/lib/barber-data';
import {
  fetchBarberGallery, logBarberChange, mapBarberGalleryRow, requirePermission,
} from '@/lib/barber-management';

export const PATCH = route(async (req, context: RouteContext) => {
  const auth = await requireAuth(['barber']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Fotografia não encontrada.');
  const input = await parseBody(req, barberGalleryUpdateSchema);

  const item = await withContext(auth, async (client) => {
    const barber = await requireBarberSelf(client, auth);
    requirePermission(barber.permissions, 'manageGallery');

    const curRes = await client.query('select * from barber_gallery where id = $1 and barber_id = $2', [id.data, barber.id]);
    const current = curRes.rows[0];
    if (!current) throw notFound('Fotografia não encontrada.');

    if (input.imageUrl === null) {
      throw unprocessable('Informe uma URL de imagem válida.', { fieldErrors: { imageUrl: 'Informe uma imagem para a fotografia.' } });
    }

    const imageChanged = input.imageUrl !== undefined && input.imageUrl !== current.image_url;
    const newImageUrl = imageChanged ? (input.imageUrl as string) : (current.image_url as string);
    const descriptionChanged = input.description !== undefined && input.description !== current.description;
    const categoryChanged = input.category !== undefined && input.category !== current.category;
    const featuredChanged = input.featured !== undefined && input.featured !== current.featured;
    const visibleChanged = input.visible !== undefined && input.visible !== current.visible;
    const sortChanged = input.sortOrder !== undefined && input.sortOrder !== current.sort_order;
    const profileChanged = input.isProfilePhoto !== undefined && input.isProfilePhoto !== current.is_profile_photo;
    const makingProfile = profileChanged && input.isProfilePhoto === true;
    const removingProfile = profileChanged && input.isProfilePhoto === false;

    const sets: string[] = [];
    const values: unknown[] = [id.data, barber.id];
    const push = (column: string, value: unknown) => {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    };
    if (imageChanged) push('image_url', newImageUrl);
    if (descriptionChanged) push('description', input.description);
    if (categoryChanged) push('category', input.category);
    if (featuredChanged) push('featured', input.featured);
    if (visibleChanged) push('visible', input.visible);
    if (sortChanged) push('sort_order', input.sortOrder);
    if (profileChanged) push('is_profile_photo', input.isProfilePhoto);

    if (!sets.length) return mapBarberGalleryRow(current);

    if (makingProfile) {
      await client.query(
        'update barber_gallery set is_profile_photo = false where barber_id = $1 and is_profile_photo = true and id <> $2',
        [barber.id, id.data],
      );
    }

    sets.push('updated_at = now()');
    const updatedRes = await client.query(
      `update barber_gallery set ${sets.join(', ')} where id = $1 and barber_id = $2 returning *`,
      values,
    );
    const updated = updatedRes.rows[0];

    if (makingProfile || (imageChanged && current.is_profile_photo)) {
      await client.query('update barbers set photo_url = $1 where id = $2', [newImageUrl, barber.id]);
    } else if (removingProfile && barber.photoUrl === current.image_url) {
      await client.query('update barbers set photo_url = null where id = $1', [barber.id]);
    }

    const logs: Array<{ action?: string; field?: string | null; oldValue?: unknown; newValue?: unknown; description: string }> = [];
    if (imageChanged) logs.push({ field: 'imageUrl', oldValue: current.image_url, newValue: newImageUrl, description: 'Fotografia da galeria substituída.' });
    if (descriptionChanged) logs.push({ field: 'description', oldValue: current.description, newValue: input.description, description: 'Descrição da fotografia atualizada.' });
    if (categoryChanged) logs.push({ field: 'category', oldValue: current.category, newValue: input.category, description: `Categoria da fotografia alterada de "${current.category}" para "${input.category}".` });
    if (featuredChanged) logs.push({ field: 'featured', oldValue: current.featured, newValue: input.featured, description: input.featured ? 'Fotografia marcada como destaque.' : 'Fotografia removida dos destaques.' });
    if (visibleChanged) logs.push({ field: 'visible', oldValue: current.visible, newValue: input.visible, description: input.visible ? 'Fotografia visível no perfil público.' : 'Fotografia ocultada no perfil público.' });
    if (sortChanged) logs.push({ field: 'sortOrder', oldValue: current.sort_order, newValue: input.sortOrder, description: 'Ordem da fotografia na galeria atualizada.' });
    if (makingProfile) logs.push({ action: 'gallery.profile_photo', field: 'isProfilePhoto', oldValue: false, newValue: true, description: 'Fotografia definida como foto principal do perfil.' });
    if (removingProfile) logs.push({ field: 'isProfilePhoto', oldValue: true, newValue: false, description: 'Fotografia deixou de ser a foto principal do perfil.' });

    for (const log of logs) {
      await logBarberChange(client, {
        barberId: barber.id,
        actorUserId: auth.userId,
        actorRole: 'barber',
        category: 'gallery',
        action: log.action ?? 'gallery.updated',
        entityType: 'gallery',
        entityId: id.data,
        field: log.field ?? null,
        oldValue: log.oldValue,
        newValue: log.newValue,
        description: log.description,
      });
    }

    await writeAudit(client, auth, {
      action: 'barber.gallery_updated',
      entityType: 'barber_gallery',
      entityId: id.data,
      metadata: { barberId: barber.id, fields: logs.map((l) => l.field).filter(Boolean) },
    });

    return mapBarberGalleryRow(updated);
  });

  return ok({ item });
});

export const DELETE = route(async (_req, context: RouteContext) => {
  const auth = await requireAuth(['barber']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Fotografia não encontrada.');

  await withContext(auth, async (client) => {
    const barber = await requireBarberSelf(client, auth);
    requirePermission(barber.permissions, 'manageGallery');
    const curRes = await client.query('select * from barber_gallery where id = $1 and barber_id = $2', [id.data, barber.id]);
    const current = curRes.rows[0];
    if (!current) throw notFound('Fotografia não encontrada.');

    await client.query('delete from barber_gallery where id = $1 and barber_id = $2', [id.data, barber.id]);
    if (current.is_profile_photo) {
      await client.query('update barbers set photo_url = null where id = $1 and photo_url is not distinct from $2', [barber.id, current.image_url]);
    }

    await logBarberChange(client, {
      barberId: barber.id,
      actorUserId: auth.userId,
      actorRole: 'barber',
      category: 'gallery',
      action: 'gallery.deleted',
      entityType: 'gallery',
      entityId: id.data,
      oldValue: { imageUrl: current.image_url, description: current.description, category: current.category, isProfilePhoto: current.is_profile_photo },
      description: current.description ? `Fotografia excluída da galeria: ${current.description}` : 'Fotografia excluída da galeria.',
    });
    await writeAudit(client, auth, {
      action: 'barber.gallery_deleted',
      entityType: 'barber_gallery',
      entityId: id.data,
      metadata: { barberId: barber.id, wasProfilePhoto: Boolean(current.is_profile_photo) },
    });
  });

  return ok({ deleted: true, id: id.data });
});
