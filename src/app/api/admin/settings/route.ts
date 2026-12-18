import { route, ok, parseBody } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { unprocessable } from '@/lib/errors';
import { writeAudit } from '@/lib/audit';
import { fetchSettings, fetchBusinessHours } from '@/lib/data';
import { settingsSchema } from '@/lib/validation';
import type { AdminSettingsBundle } from '@/types/admin';

export const GET = route(async () => {
  const auth = await requireAuth(['admin']);
  const data = await withContext(auth, async (client) => {
    const settings = await fetchSettings(client);
    const businessHours = await fetchBusinessHours(client, settings.establishmentId);
    const bundle: AdminSettingsBundle = { settings, businessHours };
    return bundle;
  });
  return ok(data);
});

export const PUT = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const input = await parseBody(req, settingsSchema);

  const byWeekday = new Map(input.businessHours.map((day) => [day.weekday, day]));
  if (byWeekday.size !== 7) {
    throw unprocessable('Envie exatamente um registro para cada dia da semana.', {
      fieldErrors: { businessHours: 'Dias da semana incompletos.' },
    });
  }

  const data = await withContext(auth, async (db) => {
    const current = await fetchSettings(db);
    const establishmentId = current.establishmentId;
    const description = input.description ?? current.description;
    const coverUrl = input.coverUrl === undefined ? current.coverUrl : input.coverUrl;
    const colorPrimary = input.colorPrimary ?? current.colorPrimary;
    const colorSecondary = input.colorSecondary ?? current.colorSecondary;
    const colorDeep = input.colorDeep ?? current.colorDeep;
    const publicPageEnabled = input.publicPageEnabled ?? current.publicPageEnabled;
    const showAbout = input.showAbout ?? current.showAbout;
    const showServices = input.showServices ?? current.showServices;
    const showGallery = input.showGallery ?? current.showGallery;
    const showTeam = input.showTeam ?? current.showTeam;
    const showReviews = input.showReviews ?? current.showReviews;
    const showContact = input.showContact ?? current.showContact;

    await db.query(
      `update establishments set
         name = $1, tagline = $2, logo_url = $3, description = $4, cover_url = $5,
         color_primary = $6, color_secondary = $7, color_deep = $8,
         address_street = $9, address_number = $10, address_complement = $11, address_neighborhood = $12,
         address_city = $13, address_state = $14, address_postal_code = $15,
         phone = $16, whatsapp = $17, email = $18,
         instagram = $19, facebook = $20, tiktok = $21,
         public_page_enabled = $22,
         show_about = $23, show_services = $24, show_gallery = $25,
         show_team = $26, show_reviews = $27, show_contact = $28,
         updated_at = now()
       where id = $29`,
      [
        input.businessName, input.tagline, input.logoUrl ?? null, description, coverUrl ?? null,
        colorPrimary, colorSecondary, colorDeep,
        input.addressStreet, input.addressNumber, input.addressComplement, input.addressNeighborhood,
        input.addressCity, input.addressState, input.addressPostalCode,
        input.phone, input.whatsapp, input.email,
        input.instagram, input.facebook, input.tiktok,
        publicPageEnabled,
        showAbout, showServices, showGallery, showTeam, showReviews, showContact,
        establishmentId,
      ],
    );

    await db.query(
      `update settings set
         timezone = $1, cancellation_hours = $2, reschedule_hours = $3,
         min_lead_minutes = $4, slot_interval_min = $5, max_advance_days = $6,
         auto_confirm = $7, demo_mode = $8, updated_at = now()
       where id = 1`,
      [
        input.timezone, input.cancellationHours, input.rescheduleHours,
        input.minLeadMinutes, input.slotIntervalMin, input.maxAdvanceDays,
        input.autoConfirm, input.demoMode,
      ],
    );

    for (let weekday = 0; weekday < 7; weekday += 1) {
      const day = byWeekday.get(weekday)!;
      const closed = day.closed;
      await db.query(
        `insert into business_hours (establishment_id, weekday, closed, open_time, close_time, break_start, break_end)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (establishment_id, weekday) do update set
           closed = excluded.closed,
           open_time = excluded.open_time,
           close_time = excluded.close_time,
           break_start = excluded.break_start,
           break_end = excluded.break_end`,
        [
          establishmentId,
          weekday,
          closed,
          closed ? null : day.openTime,
          closed ? null : day.closeTime,
          closed ? null : (day.breakStart ?? null),
          closed ? null : (day.breakEnd ?? null),
        ],
      );
    }

    await writeAudit(db, auth, {
      action: 'settings.updated',
      entityType: 'settings',
      entityId: '1',
      metadata: {
        establishmentId,
        establishmentSlug: current.slug,
        businessName: input.businessName,
        timezone: input.timezone,
        autoConfirm: input.autoConfirm,
        demoMode: input.demoMode,
        cancellationHours: input.cancellationHours,
        rescheduleHours: input.rescheduleHours,
        publicPageEnabled,
        colorPrimary,
      },
    });

    const settings = await fetchSettings(db);
    const businessHours = await fetchBusinessHours(db, establishmentId);
    const bundle: AdminSettingsBundle = { settings, businessHours };
    return bundle;
  });

  return ok(data);
});
