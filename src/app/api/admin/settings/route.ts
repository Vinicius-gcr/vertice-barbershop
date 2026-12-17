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
    const [settings, businessHours] = await Promise.all([fetchSettings(client), fetchBusinessHours(client)]);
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
    await db.query(
      `update settings set
         business_name = $1, tagline = $2, logo_url = $3,
         address_street = $4, address_number = $5, address_complement = $6, address_neighborhood = $7,
         address_city = $8, address_state = $9, address_postal_code = $10,
         phone = $11, whatsapp = $12, email = $13,
         instagram = $14, facebook = $15, tiktok = $16,
         timezone = $17, cancellation_hours = $18, reschedule_hours = $19,
         min_lead_minutes = $20, slot_interval_min = $21, max_advance_days = $22,
         auto_confirm = $23, demo_mode = $24, updated_at = now()
       where id = 1`,
      [
        input.businessName, input.tagline, input.logoUrl ?? null,
        input.addressStreet, input.addressNumber, input.addressComplement, input.addressNeighborhood,
        input.addressCity, input.addressState, input.addressPostalCode,
        input.phone, input.whatsapp, input.email,
        input.instagram, input.facebook, input.tiktok,
        input.timezone, input.cancellationHours, input.rescheduleHours,
        input.minLeadMinutes, input.slotIntervalMin, input.maxAdvanceDays,
        input.autoConfirm, input.demoMode,
      ],
    );

    for (let weekday = 0; weekday < 7; weekday += 1) {
      const day = byWeekday.get(weekday)!;
      const closed = day.closed;
      await db.query(
        `insert into business_hours (weekday, closed, open_time, close_time, break_start, break_end)
         values ($1, $2, $3, $4, $5, $6)
         on conflict (weekday) do update set
           closed = excluded.closed,
           open_time = excluded.open_time,
           close_time = excluded.close_time,
           break_start = excluded.break_start,
           break_end = excluded.break_end`,
        [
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
        businessName: input.businessName,
        timezone: input.timezone,
        autoConfirm: input.autoConfirm,
        demoMode: input.demoMode,
        cancellationHours: input.cancellationHours,
        rescheduleHours: input.rescheduleHours,
      },
    });

    const [settings, businessHours] = await Promise.all([fetchSettings(db), fetchBusinessHours(db)]);
    const bundle: AdminSettingsBundle = { settings, businessHours };
    return bundle;
  });

  return ok(data);
});
