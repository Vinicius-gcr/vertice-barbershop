import { route, ok, created, parseBody } from '@/lib/api';
import { requireAuth, hashPassword } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { conflict, unprocessable } from '@/lib/errors';
import { writeAudit } from '@/lib/audit';
import { fetchSettings } from '@/lib/data';
import { fetchCurrentEstablishmentId } from '@/lib/establishment';
import { currentMonthRange, uniqueSlug } from '@/lib/admin';
import { fetchAdminBarbers, replaceBarberServices, upsertBarberSchedules } from '@/lib/admin-barbers';
import { logBarberChange } from '@/lib/barber-management';
import { barberSchema } from '@/lib/validation';

export const GET = route(async () => {
  const auth = await requireAuth(['admin']);
  const data = await withContext(auth, async (client) => {
    const settings = await fetchSettings(client);
    const items = await fetchAdminBarbers(client, currentMonthRange(settings.timezone));
    return { items };
  });
  return ok(data);
});

export const POST = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const input = await parseBody(req, barberSchema);

  if (input.email && !input.password) {
    throw unprocessable('Informe a senha de acesso para criar o login do profissional.', {
      fieldErrors: { password: 'Informe a senha de acesso.' },
    });
  }

  try {
    const barber = await withContext(auth, async (db) => {
      let userId: string | null = null;
      if (input.email && input.password) {
        const passwordHash = await hashPassword(input.password);
        const userRes = await db.query<{ id: string }>(
          `insert into users (name, email, phone, password_hash, role, active)
           values ($1, $2, $3, $4, 'barber', $5) returning id`,
          [input.name, input.email, input.phone ?? null, passwordHash, input.active],
        );
        userId = userRes.rows[0].id;
      }

      const establishmentId = await fetchCurrentEstablishmentId(db);
      const slug = await uniqueSlug(db, 'barbers', input.name);
      const inserted = await db.query<{ id: string }>(
        `insert into barbers (establishment_id, user_id, name, slug, bio, experience, photo_url, specialties, instagram, facebook, tiktok, website, active, sort_order, name_locked)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) returning id`,
        [
          establishmentId,
          userId,
          input.name,
          slug,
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
        ],
      );
      const barberId = inserted.rows[0].id;

      const links = await replaceBarberServices(db, barberId, input.serviceIds);
      if (input.schedule) await upsertBarberSchedules(db, barberId, input.schedule);

      await logBarberChange(db, {
        barberId,
        actorUserId: auth.userId,
        actorRole: 'admin',
        category: 'profile',
        action: 'profile.created',
        entityType: 'barber',
        entityId: barberId,
        newValue: { name: input.name, services: links.added.length, nameLocked: input.nameLocked },
        description: `Cadastro profissional criado pelo administrador: ${input.name}`,
      });
      if (input.nameLocked) {
        await logBarberChange(db, {
          barberId,
          actorUserId: auth.userId,
          actorRole: 'admin',
          category: 'profile',
          action: 'profile.name_lock_updated',
          entityType: 'barber',
          entityId: barberId,
          field: 'nameLocked',
          oldValue: false,
          newValue: true,
          description: 'Nome profissional bloqueado pelo administrador.',
        });
      }

      await writeAudit(db, auth, {
        action: 'barber.created',
        entityType: 'barber',
        entityId: barberId,
        metadata: { name: input.name, hasLogin: Boolean(userId), services: input.serviceIds.length, nameLocked: input.nameLocked },
      });

      const settings = await fetchSettings(db);
      const list = await fetchAdminBarbers(db, currentMonthRange(settings.timezone), barberId);
      return list[0];
    });

    return created({ barber });
  } catch (error) {
    const pg = error as { code?: string; constraint?: string };
    if (pg?.code === '23505' && pg.constraint === 'users_email_key') {
      throw conflict('EMAIL_TAKEN', 'Já existe um usuário com este e-mail.');
    }
    throw error;
  }
});
