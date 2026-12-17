import type { PoolClient } from 'pg';
import type { AdminAppointment } from '@/types/admin';
import type { AppointmentStatus, PaymentMethod } from '@/types';

export const ADMIN_APPOINTMENT_SELECT = `
  select a.id, a.code, a.client_id, a.barber_id, a.service_id, a.starts_at, a.ends_at, a.status::text as status,
         a.price_cents, a.duration_min, a.notes, a.internal_notes, a.source::text as source,
         a.cancellation_reason, a.reschedule_count, a.created_at,
         c.name as client_name, c.phone as client_phone, c.email as client_email,
         coalesce(b.name, 'Profissional') as barber_name, coalesce(s.name, 'Serviço') as service_name,
         p.id as payment_id, p.status::text as payment_status, p.amount_cents as payment_amount_cents,
         p.method::text as payment_method, p.paid_at as payment_paid_at
  from appointments a
  join clients c on c.id = a.client_id
  left join barbers b on b.id = a.barber_id
  left join services s on s.id = a.service_id
  left join payments p on p.appointment_id = a.id
`;

export function mapAdminAppointment(row: Record<string, any>): AdminAppointment {
  return {
    id: row.id,
    code: row.code,
    clientId: row.client_id,
    barberId: row.barber_id,
    serviceId: row.service_id,
    startsAt: new Date(row.starts_at).toISOString(),
    endsAt: new Date(row.ends_at).toISOString(),
    status: row.status as AppointmentStatus,
    priceCents: row.price_cents,
    durationMin: row.duration_min,
    notes: row.notes ?? null,
    internalNotes: row.internal_notes ?? null,
    source: row.source,
    cancellationReason: row.cancellation_reason ?? null,
    rescheduleCount: row.reschedule_count ?? 0,
    createdAt: new Date(row.created_at).toISOString(),
    clientName: row.client_name,
    clientPhone: row.client_phone ?? null,
    clientEmail: row.client_email ?? null,
    barberName: row.barber_name,
    serviceName: row.service_name,
    paymentId: row.payment_id ?? null,
    paymentStatus: (row.payment_status as 'paid' | 'refunded' | null) ?? null,
    paymentAmountCents: row.payment_amount_cents ?? null,
    paymentMethod: (row.payment_method as PaymentMethod | null) ?? null,
    paymentPaidAt: row.payment_paid_at ? new Date(row.payment_paid_at).toISOString() : null,
  };
}

export async function fetchAdminAppointment(client: PoolClient, id: string): Promise<AdminAppointment | null> {
  const result = await client.query(`${ADMIN_APPOINTMENT_SELECT} where a.id = $1`, [id]);
  return result.rows[0] ? mapAdminAppointment(result.rows[0]) : null;
}
