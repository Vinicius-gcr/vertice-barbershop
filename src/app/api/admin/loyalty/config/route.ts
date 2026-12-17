import type { PoolClient } from 'pg';
import { ok, parseBody, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { fetchSettings } from '@/lib/data';
import { loyaltyConfigSchema } from '@/lib/validation';
import type { AdminLoyaltyConfig } from '@/types/expansion';

async function loadConfig(db: PoolClient): Promise<AdminLoyaltyConfig> {
  const settings = await fetchSettings(db);
  const barbersRes = await db.query('select id, name, commission_percent from barbers order by sort_order asc, name asc');
  return {
    loyaltyEnabled: settings.loyaltyEnabled,
    pointsPerReal: settings.loyaltyPointsPerReal,
    expiryDays: settings.loyaltyExpiryDays,
    tierSilverMinCents: settings.tierSilverMinCents,
    tierGoldMinCents: settings.tierGoldMinCents,
    tierBronzeBenefits: settings.tierBronzeBenefits,
    tierSilverBenefits: settings.tierSilverBenefits,
    tierGoldBenefits: settings.tierGoldBenefits,
    defaultCommissionPercent: settings.defaultCommissionPercent,
    barbers: barbersRes.rows.map((row) => {
      const pct = row.commission_percent === null || row.commission_percent === undefined ? null : Number(row.commission_percent);
      return {
        id: row.id,
        name: row.name,
        commissionPercent: pct,
        effectivePercent: pct ?? settings.defaultCommissionPercent,
      };
    }),
  };
}

export const dynamic = 'force-dynamic';

export const GET = route(async () => {
  const auth = await requireAuth(['admin']);
  const config = await withContext(auth, (db) => loadConfig(db));
  return ok({ config });
});

export const PUT = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const input = await parseBody(req, loyaltyConfigSchema);

  const config = await withContext(auth, async (db) => {
    const before = await loadConfig(db);
    await db.query(
      `update settings set
         loyalty_enabled = $1, loyalty_points_per_real = $2, loyalty_expiry_days = $3,
         tier_silver_min_cents = $4, tier_gold_min_cents = $5,
         tier_bronze_benefits = $6, tier_silver_benefits = $7, tier_gold_benefits = $8,
         default_commission_percent = $9, updated_at = now()
       where id = 1`,
      [
        input.loyaltyEnabled, input.loyaltyPointsPerReal, input.loyaltyExpiryDays,
        input.tierSilverMinCents, input.tierGoldMinCents,
        input.tierBronzeBenefits, input.tierSilverBenefits, input.tierGoldBenefits,
        input.defaultCommissionPercent,
      ],
    );
    await writeAudit(db, auth, {
      action: 'loyalty.config_updated',
      entityType: 'settings',
      entityId: '1',
      metadata: {
        before: {
          loyaltyEnabled: before.loyaltyEnabled, pointsPerReal: before.pointsPerReal, expiryDays: before.expiryDays,
          tierSilverMinCents: before.tierSilverMinCents, tierGoldMinCents: before.tierGoldMinCents,
          defaultCommissionPercent: before.defaultCommissionPercent,
        },
        after: {
          loyaltyEnabled: input.loyaltyEnabled, pointsPerReal: input.loyaltyPointsPerReal, expiryDays: input.loyaltyExpiryDays,
          tierSilverMinCents: input.tierSilverMinCents, tierGoldMinCents: input.tierGoldMinCents,
          defaultCommissionPercent: input.defaultCommissionPercent,
        },
      },
    });
    return loadConfig(db);
  });

  return ok({ config });
});
