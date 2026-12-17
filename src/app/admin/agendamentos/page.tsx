import type { Metadata } from 'next';
import { AppointmentsManager } from '@/components/admin/AppointmentsManager';
import { getSettings } from '@/lib/data';
import { DEFAULT_TZ } from '@/lib/format';

export const metadata: Metadata = { title: 'Agendamentos' };

export default async function AdminAppointmentsPage() {
  const settings = await getSettings().catch(() => null);
  return <AppointmentsManager timezone={settings?.timezone ?? DEFAULT_TZ} />;
}
