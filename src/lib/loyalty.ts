import type { PoolClient } from 'pg';
import type { Settings } from '@/types';
import type {
  ClientLoyaltyData, LoyaltyTier, LoyaltyTierInfo, LoyaltyTransaction, RedemptionStatus,
  Reward, RewardDiscountType, RewardRedemption, RewardWithAvailability,
} from '@/types/expansion';

type Row = Record<string, any>;

export const TIER_LABELS: Record<LoyaltyTier, string> = { bronze: 'Bronze', silver: 'Prata', gold: 'Ouro' };

export function buildTiers(settings: Pick<Settings, 'tierSilverMinCents' | 'tierGoldMinCents' | 'tierBronzeBenefits' | 'tierSilverBenefits' | 'tierGoldBenefits'>): LoyaltyTierInfo[] {
  return [
    { key: 'bronze', label: TIER_LABELS.bronze, minCents: 0, benefits: settings.tierBronzeBenefits, reached: false },
    { key: 'silver', label: TIER_LABELS.silver, minCents: settings.tierSilverMinCents, benefits: settings.tierSilverBenefits, reached: false },
    { key: 'gold', label: TIER_LABELS.gold, minCents: settings.tierGoldMinCents, benefits: settings.tierGoldBenefits, reached: false },
  ];
}

export function tierForSpend(spendCents: number, settings: Pick<Settings, 'tierSilverMinCents' | 'tierGoldMinCents'>): LoyaltyTier {
  if (spendCents >= settings.tierGoldMinCents) return 'gold';
  if (spendCents >= settings.tierSilverMinCents) return 'silver';
  return 'bronze';
}

export function tierProgress(netSpentCents: number, settings: Settings) {
  const tier = tierForSpend(netSpentCents, settings);
  const tiers = buildTiers(settings).map((t) => ({ ...t, reached: netSpentCents >= t.minCents }));
  if (tier === 'gold') return { tier, tiers, nextTier: null as ClientLoyaltyData['nextTier'] };
  const next = tier === 'bronze'
    ? { key: 'silver' as LoyaltyTier, label: TIER_LABELS.silver, minCents: settings.tierSilverMinCents }
    : { key: 'gold' as LoyaltyTier, label: TIER_LABELS.gold, minCents: settings.tierGoldMinCents };
  const floor = tier === 'bronze' ? 0 : settings.tierSilverMinCents;
  const span = Math.max(1, next.minCents - floor);
  const progress = Math.max(0, Math.min(100, Math.round(((netSpentCents - floor) / span) * 100)));
  return {
    tier,
    tiers,
    nextTier: { ...next, remainingCents: Math.max(0, next.minCents - netSpentCents), progressPercent: progress },
  };
}

export function mapReward(row: Row): Reward {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? '',
    imageUrl: row.image_url ?? null,
    pointsCost: row.points_cost,
    discountType: row.discount_type as RewardDiscountType,
    discountValue: row.discount_value,
    serviceId: row.service_id ?? null,
    serviceName: row.service_name ?? null,
    rules: row.rules ?? '',
    validityDays: row.validity_days ?? null,
    availableFrom: row.available_from ? new Date(row.available_from).toISOString().slice(0, 10) : null,
    availableUntil: row.available_until ? new Date(row.available_until).toISOString().slice(0, 10) : null,
    active: row.active,
    sortOrder: row.sort_order,
    isDemo: row.is_demo,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export function effectiveRedemptionStatus(status: RedemptionStatus, expiresAt: string | null, now = new Date()): RedemptionStatus {
  if (status === 'active' && expiresAt && new Date(expiresAt).getTime() < now.getTime()) return 'expired';
  return status;
}

export function mapRedemption(row: Row): RewardRedemption {
  const expiresAt = row.expires_at ? new Date(row.expires_at).toISOString() : null;
  return {
    id: row.id,
    clientId: row.client_id,
    clientName: row.client_name ?? null,
    rewardId: row.reward_id,
    rewardName: row.snapshot_name,
    pointsSpent: row.points_spent,
    code: row.code,
    status: effectiveRedemptionStatus(row.status as RedemptionStatus, expiresAt),
    expiresAt,
    usedAt: row.used_at ? new Date(row.used_at).toISOString() : null,
    cancelledAt: row.cancelled_at ? new Date(row.cancelled_at).toISOString() : null,
    discountType: row.discount_type as RewardDiscountType,
    discountValue: row.discount_value,
    serviceId: row.service_id ?? null,
    serviceName: row.service_name ?? null,
    rules: row.rules ?? '',
    isDemo: row.is_demo,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export function mapTransaction(row: Row): LoyaltyTransaction {
  return {
    id: row.id,
    clientId: row.client_id,
    clientName: row.client_name ?? null,
    type: row.type,
    points: row.points,
    description: row.description ?? '',
    appointmentId: row.appointment_id ?? null,
    paymentId: row.payment_id ?? null,
    redemptionId: row.redemption_id ?? null,
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    isDemo: row.is_demo,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export function rewardAvailability(reward: Reward, balance: number, now = new Date()) {
  if (!reward.active) return { available: false, reason: 'Recompensa indisponível.' };
  const today = now.toISOString().slice(0, 10);
  if (reward.availableFrom && today < reward.availableFrom) return { available: false, reason: 'Ainda não está disponível.' };
  if (reward.availableUntil && today > reward.availableUntil) return { available: false, reason: 'Disponibilidade encerrada.' };
  if (balance < reward.pointsCost) return { available: false, reason: `Faltam ${reward.pointsCost - balance} pontos.` };
  return { available: true, reason: null };
}

export function describeReward(reward: Pick<Reward, 'discountType' | 'discountValue' | 'serviceName' | 'name'>): string {
  if (reward.discountType === 'fixed') return `${(reward.discountValue / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} de desconto`;
  if (reward.discountType === 'percent') return `${reward.discountValue}% de desconto${reward.serviceName ? ` em ${reward.serviceName}` : ''}`;
  return reward.serviceName ? `${reward.serviceName} grátis` : 'Serviço gratuito';
}

export async function fetchClientLoyalty(client: PoolClient, settings: Settings, clientId: string): Promise<ClientLoyaltyData> {
  await client.query('select loyalty_expire_points($1)', [clientId]);
  const [sumsRes, spentRes, txRes, redRes, rewardsRes, expiringRes] = await Promise.all([
    client.query<{ balance: number; earned: number; redeemed: number; expired: number }>(
      `select coalesce(sum(points), 0)::int as balance,
              coalesce(sum(points) filter (where type = 'earn'), 0)::int as earned,
              coalesce(-sum(points) filter (where type = 'redeem'), 0)::int as redeemed,
              coalesce(-sum(points) filter (where type = 'expire'), 0)::int as expired
       from loyalty_transactions where client_id = $1`,
      [clientId],
    ),
    client.query<{ spent: number }>(
      'select coalesce(loyalty_client_spent($1), 0)::int as spent',
      [clientId],
    ),
    client.query(
      `select * from loyalty_transactions where client_id = $1 order by created_at desc, id desc limit 120`,
      [clientId],
    ),
    client.query(
      `select r.*, s.name as service_name from reward_redemptions r
       left join services s on s.id = r.service_id
       where r.client_id = $1 order by r.created_at desc`,
      [clientId],
    ),
    client.query(
      `select rw.*, s.name as service_name from rewards rw
       left join services s on s.id = rw.service_id
       where rw.active = true order by rw.sort_order asc, rw.name asc`,
    ),
    client.query<{ points: number; expires_at: Date | null }>(
      `select coalesce(sum(points), 0)::int as points, min(expires_at) as expires_at
       from loyalty_transactions
       where client_id = $1 and type = 'earn' and expires_at is not null
         and expires_at > now() and expires_at <= now() + interval '30 days'
         and not exists (select 1 from loyalty_transactions e where e.type = 'expire' and e.source_tx_id = loyalty_transactions.id)`,
      [clientId],
    ),
  ]);

  const sums = sumsRes.rows[0] ?? { balance: 0, earned: 0, redeemed: 0, expired: 0 };
  const netSpentCents = spentRes.rows[0]?.spent ?? 0;
  const progress = tierProgress(netSpentCents, settings);
  const rewards: RewardWithAvailability[] = rewardsRes.rows.map((row) => {
    const reward = mapReward(row);
    const availability = rewardAvailability(reward, sums.balance);
    return {
      ...reward,
      canRedeem: settings.loyaltyEnabled && availability.available,
      missingPoints: Math.max(0, reward.pointsCost - sums.balance),
      unavailableReason: settings.loyaltyEnabled ? availability.reason : 'Programa de fidelidade desativado.',
    };
  });
  const expiring = expiringRes.rows[0];

  return {
    enabled: settings.loyaltyEnabled,
    pointsPerReal: settings.loyaltyPointsPerReal,
    expiryDays: settings.loyaltyExpiryDays,
    balance: sums.balance,
    totalEarned: sums.earned,
    totalRedeemed: sums.redeemed,
    totalExpired: sums.expired,
    netSpentCents,
    tier: progress.tier,
    tiers: progress.tiers,
    nextTier: progress.nextTier,
    expiringSoon: expiring && expiring.points > 0 && expiring.expires_at
      ? { points: expiring.points, expiresAt: new Date(expiring.expires_at).toISOString() }
      : null,
    transactions: txRes.rows.map(mapTransaction),
    redemptions: redRes.rows.map(mapRedemption),
    rewards,
  };
}
