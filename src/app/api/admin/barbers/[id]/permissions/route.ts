import { ok, parseBody, route, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { notFound } from '@/lib/errors';
import { uuidSchema } from '@/lib/validation';
import {
  PERMISSION_COLUMNS, PERMISSION_LABELS, fetchBarberPermissions, logBarberChange,
  permissionsInputSchema,
} from '@/lib/barber-management';
import type { BarberPermissionKey } from '@/types/barber-management';

export const PATCH = route(async (req, context: RouteContext) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Profissional não encontrado.');
  const input = await parseBody(req, permissionsInputSchema);

  const permissions = await withContext(auth, async (db) => {
    const barberRes = await db.query<{ id: string; name: string }>('select id, name from barbers where id = $1', [id.data]);
    const barber = barberRes.rows[0];
    if (!barber) throw notFound('Profissional não encontrado.');

    const before = await fetchBarberPermissions(db, id.data);
    await db.query(
      `insert into barber_permissions
         (barber_id, can_edit_services, can_edit_prices, can_create_discounts, can_add_photos,
          can_edit_public_profile, can_manage_gallery, can_manage_availability, updated_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (barber_id) do update set
         can_edit_services = excluded.can_edit_services,
         can_edit_prices = excluded.can_edit_prices,
         can_create_discounts = excluded.can_create_discounts,
         can_add_photos = excluded.can_add_photos,
         can_edit_public_profile = excluded.can_edit_public_profile,
         can_manage_gallery = excluded.can_manage_gallery,
         can_manage_availability = excluded.can_manage_availability,
         updated_by = excluded.updated_by,
         updated_at = now()`,
      [
        id.data,
        input.editServices,
        input.editPrices,
        input.createDiscounts,
        input.addPhotos,
        input.editPublicProfile,
        input.manageGallery,
        input.manageAvailability,
        auth.userId,
      ],
    );

    const changedKeys = (Object.keys(PERMISSION_COLUMNS) as BarberPermissionKey[]).filter((key) => before[key] !== input[key]);
    for (const key of changedKeys) {
      await logBarberChange(db, {
        barberId: id.data,
        actorUserId: auth.userId,
        actorRole: 'admin',
        category: 'permissions',
        action: 'permissions.updated',
        entityType: 'barber',
        entityId: id.data,
        field: key,
        oldValue: before[key],
        newValue: input[key],
        description: `Permissão "${PERMISSION_LABELS[key]}" ${input[key] ? 'liberada' : 'bloqueada'} pelo administrador`,
      });
    }

    await writeAudit(db, auth, {
      action: 'barber.permissions_updated',
      entityType: 'barber',
      entityId: id.data,
      metadata: { barberId: id.data, name: barber.name, permissions: input, changed: changedKeys },
    });

    return fetchBarberPermissions(db, id.data);
  });

  return ok({ permissions });
});
