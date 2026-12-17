import { mapService } from './data';
import type { AdminService } from '@/types/admin';

export const SERVICE_LIST_SELECT = `
  select s.*,
         (select count(*) from barber_services bs where bs.service_id = s.id)::int as barbers_count,
         (select count(*) from appointments a where a.service_id = s.id
            and a.status in ('scheduled', 'confirmed') and a.starts_at >= now())::int as upcoming_count
  from services s
`;

export function mapAdminService(row: Record<string, any>): AdminService {
  return {
    ...mapService(row),
    upcomingCount: row.upcoming_count ?? 0,
    barbersCount: row.barbers_count ?? 0,
  };
}
