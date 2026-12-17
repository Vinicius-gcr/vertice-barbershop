import { ok, parseBody, route } from '@/lib/api';
import { barberProfileUpdateSchema } from '@/lib/validation';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { ApiError } from '@/lib/errors';
import { getBarberForUser, requireBarberSelf, type BarberSelf } from '@/lib/barber-data';
import { logBarberChange, requirePermission } from '@/lib/barber-management';

export const dynamic = 'force-dynamic';

export const GET = route(async () => {
  const auth = await requireAuth(['barber']);
  const profile = await withContext(auth, (client) => requireBarberSelf(client, auth));
  return ok({ profile });
});

type ProfileField = 'name' | 'bio' | 'experience' | 'specialties' | 'instagram' | 'facebook' | 'tiktok' | 'website';

const PROFILE_COLUMNS: Record<ProfileField, string> = {
  name: 'name',
  bio: 'bio',
  experience: 'experience',
  specialties: 'specialties',
  instagram: 'instagram',
  facebook: 'facebook',
  tiktok: 'tiktok',
  website: 'website',
};

const SOCIAL_LABELS: Record<string, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  website: 'Site profissional',
};

export const PATCH = route(async (req) => {
  const auth = await requireAuth(['barber']);
  const input = await parseBody(req, barberProfileUpdateSchema);

  const profile = await withContext(auth, async (client) => {
    const barber = await requireBarberSelf(client, auth);

    const nextPhoto = input.photoUrl === undefined ? barber.photoUrl : input.photoUrl ?? null;
    const photoChanged = nextPhoto !== barber.photoUrl;

    const changed: Array<{ field: ProfileField; oldValue: unknown; newValue: unknown }> = [];
    for (const field of Object.keys(PROFILE_COLUMNS) as ProfileField[]) {
      const incoming = input[field];
      if (incoming === undefined) continue;
      const oldValue = barber[field];
      const newValue = field === 'specialties'
        ? (incoming as string[])
        : field === 'name' || field === 'bio' || field === 'experience'
          ? (incoming as string)
          : ((incoming as string | null) ?? null);
      const same = field === 'specialties'
        ? JSON.stringify(oldValue) === JSON.stringify(newValue)
        : oldValue === newValue;
      if (!same) changed.push({ field, oldValue, newValue });
    }

    const profileChanged = changed.length > 0;
    if (profileChanged) requirePermission(barber.permissions, 'editPublicProfile');
    if (photoChanged && !barber.permissions.editPublicProfile && !barber.permissions.manageGallery) {
      throw new ApiError(
        403,
        'PERMISSION_DENIED',
        'Você não tem permissão para alterar a foto do perfil. Solicite ao administrador a liberação de "Editar perfil público" ou "Gerenciar galeria".',
      );
    }
    if (changed.some((c) => c.field === 'name') && barber.nameLocked) {
      throw new ApiError(422, 'NAME_LOCKED', 'O nome profissional está bloqueado pelo administrador e não pode ser alterado.', {
        fieldErrors: { name: 'Nome bloqueado pelo administrador.' },
      });
    }
    if (!profileChanged && !photoChanged) {
      return barber;
    }

    const sets: string[] = [];
    const values: unknown[] = [barber.id];
    const push = (column: string, value: unknown) => {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    };
    for (const change of changed) {
      push(PROFILE_COLUMNS[change.field], change.newValue);
    }
    if (photoChanged) push('photo_url', nextPhoto);
    sets.push('updated_at = now()');
    values.push(auth.userId);

    const updated = await client.query(
      'update barbers set ' + sets.join(', ') + ` where id = $1 and user_id = $${values.length} returning id`,
      values,
    );
    if (!updated.rows[0]) throw new ApiError(409, 'NOT_LINKED', 'Seu usuário não está vinculado a um cadastro de profissional.');

    for (const change of changed) {
      let description: string;
      if (change.field === 'name') description = `Nome profissional alterado de "${String(change.oldValue)}" para "${String(change.newValue)}"`;
      else if (change.field === 'bio') description = 'Apresentação (bio) atualizada';
      else if (change.field === 'experience') description = 'Experiência profissional atualizada';
      else if (change.field === 'specialties') description = 'Especialidades atualizadas';
      else description = `Link de ${SOCIAL_LABELS[change.field]} atualizado`;

      await logBarberChange(client, {
        barberId: barber.id,
        actorUserId: auth.userId,
        actorRole: 'barber',
        category: 'profile',
        action: 'profile.updated',
        entityType: 'barber',
        entityId: barber.id,
        field: change.field,
        oldValue: change.oldValue,
        newValue: change.newValue,
        description,
      });
    }
    if (photoChanged) {
      await logBarberChange(client, {
        barberId: barber.id,
        actorUserId: auth.userId,
        actorRole: 'barber',
        category: 'profile',
        action: 'profile.photo_updated',
        entityType: 'barber',
        entityId: barber.id,
        field: 'photoUrl',
        oldValue: barber.photoUrl,
        newValue: nextPhoto,
        description: nextPhoto ? 'Foto do perfil atualizada' : 'Foto do perfil removida',
      });
    }

    await writeAudit(client, auth, {
      action: 'barber.profile_updated',
      entityType: 'barber',
      entityId: barber.id,
      metadata: { fields: [...changed.map((c) => c.field), ...(photoChanged ? ['photoUrl'] : [])] },
    });

    const fresh: BarberSelf | null = await getBarberForUser(client, auth.userId ?? '');
    return fresh ?? barber;
  });

  return ok({ profile });
});
