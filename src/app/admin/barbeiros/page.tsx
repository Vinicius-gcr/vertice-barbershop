import type { Metadata } from 'next';
import { BarbersManager } from '@/components/admin/BarbersManager';
import { getSettings } from '@/lib/data';
import { DEFAULT_TZ } from '@/lib/format';

export const metadata: Metadata = { title: 'Barbeiros' };

export default async function AdminBarbersPage() {
  const settings = await getSettings().catch(() => null);
  return <BarbersManager timezone={settings?.timezone ?? DEFAULT_TZ} />;
}
