import type { PoolClient } from 'pg';
import { withContext } from './db';
import { fetchSettings } from './data';
import { formatPhone, onlyDigits } from './format';
import { notFound } from './errors';
import type { AppointmentStatus, AuthContext, PublicBooking, Settings } from '@/types';

type Row = Record<string, any>;

export function mapPublicBooking(row: Row): PublicBooking {
  return {
    id: row.id,
    code: row.code,
    clientId: row.client_id,
    clientName: row.client_name,
    clientEmail: row.client_email ?? null,
    clientPhone: row.client_phone ?? null,
    barberId: row.barber_id,
    barberName: row.barber_name,
    barberPhotoUrl: row.barber_photo_url ?? null,
    serviceId: row.service_id,
    serviceName: row.service_name,
    serviceDurationMin: row.service_duration_min ?? row.duration_min,
    startsAt: new Date(row.starts_at).toISOString(),
    endsAt: new Date(row.ends_at).toISOString(),
    status: row.status as AppointmentStatus,
    priceCents: row.price_cents,
    notes: row.notes ?? null,
    source: row.source,
    rescheduleCount: row.reschedule_count ?? 0,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export function normalizeContact(contact: string) {
  const trimmed = contact.trim();
  if (trimmed.includes('@')) return trimmed.toLowerCase();
  let digits = onlyDigits(trimmed);
  if (digits.length > 11 && digits.startsWith('55')) digits = digits.slice(2);
  return digits;
}

export function contactMatches(booking: Pick<PublicBooking, 'clientEmail' | 'clientPhone'>, contact: string) {
  const normalized = normalizeContact(contact);
  if (!normalized) return false;
  if (normalized.includes('@')) return (booking.clientEmail ?? '').toLowerCase() === normalized;
  let phone = onlyDigits(booking.clientPhone ?? '');
  if (phone.length > 11 && phone.startsWith('55')) phone = phone.slice(2);
  return phone.length >= 10 && phone === normalized;
}

export type BookingPolicy = {
  canCancel: boolean;
  canReschedule: boolean;
  cancelDeadline: string;
  rescheduleDeadline: string;
};

export function evaluateBookingPolicy(
  booking: Pick<PublicBooking, 'status' | 'startsAt'>,
  settings: Pick<Settings, 'cancellationHours' | 'rescheduleHours'>,
  now = new Date(),
): BookingPolicy {
  const startMs = new Date(booking.startsAt).getTime();
  const cancelDeadline = new Date(startMs - settings.cancellationHours * 3600_000).toISOString();
  const rescheduleDeadline = new Date(startMs - settings.rescheduleHours * 3600_000).toISOString();
  const active = booking.status === 'scheduled' || booking.status === 'confirmed';
  return {
    canCancel: active && now.getTime() <= new Date(cancelDeadline).getTime(),
    canReschedule: active && now.getTime() <= new Date(rescheduleDeadline).getTime(),
    cancelDeadline,
    rescheduleDeadline,
  };
}

export async function lookupBookingByCode(code: string): Promise<PublicBooking | null> {
  return withContext({ userId: null, role: 'anon' }, async (client) => {
    const result = await client.query('select * from lookup_booking($1)', [code.trim().toUpperCase()]);
    return result.rows[0] ? mapPublicBooking(result.rows[0]) : null;
  });
}

export async function requireBookingByContact(code: string, contact: string) {
  const booking = await lookupBookingByCode(code);
  // Mensagem genérica evita enumeração de códigos e contatos.
  if (!booking || !contactMatches(booking, contact)) {
    throw notFound('Não encontramos uma reserva com esse código e contato.');
  }
  return booking;
}

export async function fetchAppointmentById(client: PoolClient, id: string, ctx: AuthContext): Promise<PublicBooking | null> {
  void ctx;
  const result = await client.query(
    `select a.*, c.name as client_name, c.email as client_email, c.phone as client_phone,
            coalesce(b.name, 'Profissional') as barber_name, b.photo_url as barber_photo_url,
            coalesce(s.name, 'Serviço') as service_name, coalesce(s.duration_min, a.duration_min) as service_duration_min,
            s.image_url as service_image_url
     from appointments a
     join clients c on c.id = a.client_id
     left join barbers b on b.id = a.barber_id
     left join services s on s.id = a.service_id
     where a.id = $1`,
    [id],
  );
  return result.rows[0] ? mapPublicBooking(result.rows[0]) : null;
}

export async function getBookingForContactWithPolicy(code: string, contact: string) {
  const booking = await requireBookingByContact(code, contact);
  const settings = await withContext({ userId: null, role: 'anon' }, fetchSettings);
  return { booking, policy: evaluateBookingPolicy(booking, settings), settings };
}

export async function getBookingForAccount(ctx: AuthContext, id: string) {
  const booking = await withContext(ctx, (client) => fetchAppointmentById(client, id, ctx));
  if (!booking) throw notFound('Agendamento não encontrado.');
  const settings = await withContext(ctx, fetchSettings);
  return { booking, policy: evaluateBookingPolicy(booking, settings), settings };
}

export function bookingContactSummary(booking: Pick<PublicBooking, 'clientPhone' | 'clientEmail'>) {
  return booking.clientPhone ? formatPhone(booking.clientPhone) : (booking.clientEmail ?? '');
}
