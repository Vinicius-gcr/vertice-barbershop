import type { Metadata } from 'next';
import { LoyaltyManager } from '@/components/admin/LoyaltyManager';
import { getSettings } from '@/lib/data';
import { DEFAULT_TZ } from '@/lib/format';

export const metadata: Metadata = { title: 'Fidelidade' };

export default async function AdminLoyaltyPage() {
  const settings = await getSettings().catch(() => null);
  return <LoyaltyManager timezone={settings?.timezone ?? DEFAULT_TZ} />;
}
