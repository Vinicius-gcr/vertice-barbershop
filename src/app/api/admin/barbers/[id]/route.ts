import { route, ok, parseBody, type RouteContext } from '@/lib/api';
import { requireAuth, hashPassword } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { conflict, notFound, unprocessable } from '@/lib/errors';
import { writeAudit } from '@/lib/audit';
import { fetchSettings } from '@/lib/data';
import { currentMonthRange } from '@/lib/admin';
import { fetchAdminBarbers, replaceBarberServices, upsertBarberSchedules } from '@/lib/admin-barbers';
import { logBarberChange } from '@/lib/barber-management';
import { barberSchema, uuidSchema } from '@/lib/validation';

type RouteParams = RouteContext;

export const PATCH = route(async (req, context: RouteParams) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Profissional não encontrado.');
  const input = await parseBody(req, barberSchema);

  try {
    const barber = await withContext(auth, async (db) => {
      const existingRes = await db.query(
        `select b.*, u.email as user_email, u.phone as user_phone, u.role as user_role
         from barbers b left join users u on u.id = b.user_id
         where b.id = $1
         for update of b`,
        [id.data],
      );
      const existing = existingRes.rows[0];
      if (!existing) throw notFound('Profissional não encontrado.');

      if (existing.user_id) {
        const userRole = existing.user_role as string;
        if (userRole !== 'barber') throw unprocessable('Este profissional está vinculado a um usuário que não pode ser alterado por aqui.');

        const sets: string[] = ['name = $1'];
        const vals: unknown[] = [input.name];
        const push = (value: unknown) => {
          vals.push(value);
          return `$${vals.length}`;
        };
        sets.push(`active = ${push(input.active)}`);
        if (input.email && input.email !== existing.user_email) {
          sets.push(`email = ${push(input.email)}`);
        }
        if (input.password) {
          sets.push(`password_hash = ${push(await hashPassword(input.password))}`);
        }
        if (input.phone !== undefined && input.phone !== null && input.phone !== existing.user_phone) {
          sets.push(`phone = ${push(input.phone)}`);
        }
        vals.push(existing.user_id);
        await db.query(`update users set ${sets.join(', ')} where id = $${vals.length}`, vals);
      } else if (input.email || input.password) {
        if (!input.email || !input.password) {
          throw unprocessable('Para criar o acesso do profissional, informe e-mail e senha.', {
            fieldErrors: input.email ? { password: 'Informe a senha de acesso.' } : { email: 'Informe o e-mail de acesso.' },
          });
        }
        const passwordHash = await hashPassword(input.password);
        const userRes = await db.query<{ id: string }>(
          `insert into users (name, email, phone, password_hash, role, active)
           values ($1, $2, $3, $4, 'barber', $5) returning id`,
          [input.name, input.email, input.phone ?? null, passwordHash, input.active],
        );
        await db.query('update barbers set user_id = $1 where id = $2', [userRes.rows[0].id, id.data]);
      }

      await db.query(
        `update barbers
           set name = $1, bio = $2, experience = $3, photo_url = $4, specialties = $5, instagram = $6,
               facebook = $7, tiktok = $8, website = $9, active = $10, sort_order = $11, name_locked = $12
         where id = $13`,
        [
          input.name,
          input.bio || null,
          input.experience || '',
          input.photoUrl ?? null,
          input.specialties,
          input.instagram ?? null,
          input.facebook ?? null,
          input.tiktok ?? null,
          input.website ?? null,
          input.active,
          input.sortOrder,
          input.nameLocked,
          id.data,
        ],
      );

      // Histórico das mudanças administrativas no perfil profissional.
      const profileDiffs: Array<{ field: string; oldValue: unknown; newValue: unknown; description: string }> = [];
      if (existing.name !== input.name) profileDiffs.push({ field: 'name', oldValue: existing.name, newValue: input.name, description: `Nome profissional alterado pelo administrador de "${existing.name}" para "${input.name}"` });
      if ((existing.bio ?? '') !== (input.bio || '')) profileDiffs.push({ field: 'bio', oldValue: existing.bio ?? '', newValue: input.bio || '', description: 'Apresentação (bio) atualizada pelo administrador' });
      if ((existing.experience ?? '') !== (input.experience || '')) profileDiffs.push({ field: 'experience', oldValue: existing.experience ?? '', newValue: input.experience || '', description: 'Experiência profissional atualizada pelo administrador' });
      if ((existing.photo_url ?? null) !== (input.photoUrl ?? null)) profileDiffs.push({ field: 'photoUrl', oldValue: existing.photo_url ?? null, newValue: input.photoUrl ?? null, description: 'Foto do perfil atualizada pelo administrador' });
      if (JSON.stringify(existing.specialties ?? []) !== JSON.stringify(input.specialties)) profileDiffs.push({ field: 'specialties', oldValue: existing.specialties ?? [], newValue: input.specialties, description: 'Especialidades atualizadas pelo administrador' });
      for (const [field, column] of [['instagram', 'instagram'], ['facebook', 'facebook'], ['tiktok', 'tiktok'], ['website', 'website']] as const) {
        const before = existing[column] ?? null;
        const after = input[field] ?? null;
        if (before !== after) profileDiffs.push({ field, oldValue: before, newValue: after, description: `Link de ${field} atualizado pelo administrador` });
      }
      for (const diff of profileDiffs) {
        await logBarberChange(db, {
          barberId: id.data,
          actorUserId: auth.userId,
          actorRole: 'admin',
          category: 'profile',
          action: 'profile.updated',
          entityType: 'barber',
          entityId: id.data,
          field: diff.field,
          oldValue: diff.oldValue,
          newValue: diff.newValue,
          description: diff.description,
        });
      }
      if (Boolean(existing.name_locked) !== input.nameLocked) {
        await logBarberChange(db, {
          barberId: id.data,
          actorUserId: auth.userId,
          actorRole: 'admin',
          category: 'profile',
          action: 'profile.name_lock_updated',
          entityType: 'barber',
          entityId: id.data,
          field: 'nameLocked',
          oldValue: Boolean(existing.name_locked),
          newValue: input.nameLocked,
          description: input.nameLocked ? 'Nome profissional bloqueado pelo administrador' : 'Nome profissional desbloqueado pelo administrador',
        });
      }

      const links = await replaceBarberServices(db, id.data, input.serviceIds);
      if (links.added.length || links.removed.length) {
        const namesRes = await db.query<{ id: string; name: string }>(
          'select id, name from services where id = any($1::uuid[])',
          [[...links.added, ...links.removed]],
        );
        const names = new Map(namesRes.rows.map((row) => [row.id, row.name]));
        for (const serviceId of links.added) {
          await logBarberChange(db, {
            barberId: id.data,
            actorUserId: auth.userId,
            actorRole: 'admin',
            category: 'service',
            action: 'service.added',
            entityType: 'service',
            entityId: serviceId,
            serviceId,
            newValue: { name: names.get(serviceId) ?? '' },
            description: `Serviço "${names.get(serviceId) ?? 'serviço'}" vinculado ao profissional pelo administrador`,
          });
        }
        for (const serviceId of links.removed) {
          await logBarberChange(db, {
            barberId: id.data,
            actorUserId: auth.userId,
            actorRole: 'admin',
            category: 'service',
            action: 'service.removed',
            entityType: 'service',
            entityId: serviceId,
            oldValue: { name: names.get(serviceId) ?? '' },
            description: `Serviço "${names.get(serviceId) ?? 'serviço'}" desvinculado do profissional pelo administrador`,
          });
        }
      }
      if (input.schedule) await upsertBarberSchedules(db, id.data, input.schedule);

      await writeAudit(db, auth, {
        action: 'barber.updated',
        entityType: 'barber',
        entityId: id.data,
        metadata: {
          name: input.name,
          active: input.active,
          nameLocked: input.nameLocked,
          services: input.serviceIds.length,
          credentialsChanged: Boolean(input.password || (input.email && input.email !== existing.user_email)),
        },
      });

      const settings = await fetchSettings(db);
      const list = await fetchAdminBarbers(db, currentMonthRange(settings.timezone), id.data);
      return list[0];
    });

    return ok({ barber });
  } catch (error) {
    const pg = error as { code?: string; constraint?: string };
    if (pg?.code === '23505' && pg.constraint === 'users_email_key') {
      throw conflict('EMAIL_TAKEN', 'Já existe um usuário com este e-mail.');
    }
    throw error;
  }
});

export const DELETE = route(async (_req, context: RouteParams) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Profissional não encontrado.');

  await withContext(auth, async (db) => {
    const existingRes = await db.query<{ id: string; user_id: string | null; name: string }>(
      'select id, user_id, name from barbers where id = $1',
      [id.data],
    );
    const target = existingRes.rows[0];
    if (!target) throw notFound('Profissional não encontrado.');
    await db.query('delete from barbers where id = $1', [id.data]);
    if (target.user_id) {
      await db.query(`delete from users where id = $1 and role = 'barber'`, [target.user_id]);
    }
    await writeAudit(db, auth, {
      action: 'barber.deleted',
      entityType: 'barber',
      entityId: id.data,
      metadata: { name: target.name, removedLogin: Boolean(target.user_id) },
    });
  });

  return ok({ deleted: true, id: id.data });
});
