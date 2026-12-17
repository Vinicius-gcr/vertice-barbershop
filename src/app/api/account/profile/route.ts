import type { NextRequest } from 'next/server';
import { ok, parseBody, route } from '@/lib/api';
import { clientProfileSchema } from '@/lib/validation';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { conflict } from '@/lib/errors';

export const PATCH = route(async (req: NextRequest) => {
  const auth = await requireAuth(['client']);
  const body = await parseBody(req, clientProfileSchema);
  const ctx = { userId: auth.userId, role: auth.role };

  try {
    const user = await withContext(ctx, async (client) => {
      const currentRes = await client.query<{
        email: string; pref_email_reminders: boolean; pref_whatsapp_reminders: boolean; pref_promotions: boolean; pref_public_reviews: boolean;
      }>(
        'select email, pref_email_reminders, pref_whatsapp_reminders, pref_promotions, pref_public_reviews from users where id = $1 for update',
        [auth.userId],
      );
      const current = currentRes.rows[0];
      const prefs = {
        prefEmailReminders: body.prefEmailReminders ?? current?.pref_email_reminders ?? true,
        prefWhatsappReminders: body.prefWhatsappReminders ?? current?.pref_whatsapp_reminders ?? true,
        prefPromotions: body.prefPromotions ?? current?.pref_promotions ?? true,
        prefPublicReviews: body.prefPublicReviews ?? current?.pref_public_reviews ?? true,
      };
      const res = await client.query<{
        id: string; name: string; email: string; phone: string | null;
        pref_email_reminders: boolean; pref_whatsapp_reminders: boolean; pref_promotions: boolean; pref_public_reviews: boolean;
      }>(
        `update users
         set name = $1, email = $2, phone = $3,
             pref_email_reminders = $4, pref_whatsapp_reminders = $5, pref_promotions = $6, pref_public_reviews = $7
         where id = $8
         returning id, name, email, phone, pref_email_reminders, pref_whatsapp_reminders, pref_promotions, pref_public_reviews`,
        [body.name, body.email, body.phone, prefs.prefEmailReminders, prefs.prefWhatsappReminders, prefs.prefPromotions, prefs.prefPublicReviews, auth.userId],
      );
      await client.query('update clients set name = $1, email = $2, phone = $3 where user_id = $4', [
        body.name,
        body.email,
        body.phone,
        auth.userId,
      ]);
      await writeAudit(client, ctx, {
        action: 'account.profile_updated',
        entityType: 'user',
        entityId: auth.userId ?? undefined,
        metadata: { emailChanged: current?.email !== body.email, prefs },
      });
      const row = res.rows[0];
      return {
        id: row.id,
        name: row.name,
        email: row.email,
        phone: row.phone,
        prefs: {
          emailReminders: row.pref_email_reminders,
          whatsappReminders: row.pref_whatsapp_reminders,
          promotions: row.pref_promotions,
          publicReviews: row.pref_public_reviews,
        },
      };
    });
    return ok({ user: { ...user, role: auth.role } });
  } catch (error) {
    const pg = error as { code?: string; constraint?: string };
    if (pg.code === '23505') {
      const constraint = pg.constraint ?? '';
      if (constraint.includes('email')) {
        throw conflict('EMAIL_TAKEN', 'Este e-mail já está vinculado a outro cadastro.', { fieldErrors: { email: 'E-mail já cadastrado.' } });
      }
      throw conflict('PHONE_TAKEN', 'Este telefone já está vinculado a outro cadastro.', { fieldErrors: { phone: 'Telefone já cadastrado.' } });
    }
    throw error;
  }
});
