import type { Metadata } from 'next';
import { ClientsManager } from '@/components/admin/ClientsManager';
import { getSettings } from '@/lib/data';
import { DEFAULT_TZ } from '@/lib/format';

export const metadata: Metadata = { title: 'Clientes' };

export default async function AdminClientsPage() {
  const settings = await getSettings().catch(() => null);
  return <ClientsManager timezone={settings?.timezone ?? DEFAULT_TZ} />;
}
