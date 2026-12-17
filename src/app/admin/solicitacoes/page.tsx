import type { Metadata } from 'next';
import { AvailabilityRequestsManager } from '@/components/admin/AvailabilityRequestsManager';
import { ScheduleChangeRequestsManager } from '@/components/admin/ScheduleChangeRequestsManager';
import { getSettings } from '@/lib/data';
import { DEFAULT_TZ } from '@/lib/format';

export const metadata: Metadata = { title: 'Solicitações' };

export default async function AdminAvailabilityRequestsPage() {
  const settings = await getSettings().catch(() => null);
  const timezone = settings?.timezone ?? DEFAULT_TZ;
  return (
    <>
      <AvailabilityRequestsManager timezone={timezone} />
      <ScheduleChangeRequestsManager timezone={timezone} />
    </>
  );
}
