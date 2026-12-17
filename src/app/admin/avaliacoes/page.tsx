import type { Metadata } from 'next';
import { AppointmentReviewsManager } from '@/components/admin/AppointmentReviewsManager';
import { getSettings } from '@/lib/data';
import { DEFAULT_TZ } from '@/lib/format';

export const metadata: Metadata = { title: 'Avaliações' };

export default async function AdminAppointmentReviewsPage() {
  const settings = await getSettings().catch(() => null);
  return <AppointmentReviewsManager timezone={settings?.timezone ?? DEFAULT_TZ} />;
}
