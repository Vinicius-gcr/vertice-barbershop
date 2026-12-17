import type { Metadata } from 'next';
import { FinanceView } from '@/components/admin/FinanceView';
import { getSettings } from '@/lib/data';
import { DEFAULT_TZ } from '@/lib/format';

export const metadata: Metadata = { title: 'Financeiro' };

export default async function AdminFinancePage() {
  const settings = await getSettings().catch(() => null);
  return <FinanceView timezone={settings?.timezone ?? DEFAULT_TZ} />;
}
