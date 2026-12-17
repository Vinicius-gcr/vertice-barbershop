import type { PoolClient } from 'pg';
import type { AdminAppointmentReview, BarberReviewItem, MyReview, PublicBarberRating, PublicReviewComment, PublicReviewSummary, ReviewReportItem } from '@/types/expansion';

type Row = Record<string, any>;

export function mapMyReview(row: Row): MyReview {
  return {
    id: row.id,
    appointmentId: row.appointment_id,
    appointmentCode: row.appointment_code ?? '',
    rating: row.rating,
    barberRating: row.barber_rating,
    comment: row.comment ?? null,
    visible: row.visible,
    hiddenReason: row.hidden_reason ?? null,
    reply: row.reply ?? null,
    repliedAt: row.replied_at ? new Date(row.replied_at).toISOString() : null,
    barberName: row.barber_name ?? 'Profissional',
    serviceName: row.service_name ?? 'Serviço',
    appointmentStartsAt: new Date(row.appointment_starts_at).toISOString(),
    createdAt: new Date(row.created_at).toISOString(),
    isDemo: row.is_demo,
  };
}

export function mapBarberReview(row: Row): BarberReviewItem {
  const name = String(row.client_name ?? 'Cliente');
  const parts = name.trim().split(/\s+/);
  const display = row.pref_public_reviews === false
    ? 'Cliente Vértice'
    : parts.length > 1 ? `${parts[0]} ${parts[1][0].toUpperCase()}.` : parts[0];
  return {
    id: row.id,
    rating: row.rating,
    barberRating: row.barber_rating,
    comment: row.comment ?? null,
    visible: row.visible,
    reply: row.reply ?? null,
    repliedAt: row.replied_at ? new Date(row.replied_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
    serviceName: row.service_name ?? 'Serviço',
    clientDisplay: display,
  };
}

export function mapAdminReview(row: Row): AdminAppointmentReview {
  const reports: ReviewReportItem[] = Array.isArray(row.reports)
    ? row.reports.filter(Boolean).map((rep: Row) => ({
        id: rep.id,
        reason: rep.reason,
        details: rep.details ?? null,
        status: rep.status,
        resolutionNote: rep.resolution_note ?? null,
        resolvedAt: rep.resolved_at ? new Date(rep.resolved_at).toISOString() : null,
        createdAt: new Date(rep.created_at).toISOString(),
        reporterName: rep.reporter_name ?? null,
      }))
    : [];
  return {
    id: row.id,
    appointmentId: row.appointment_id,
    appointmentCode: row.appointment_code ?? '',
    clientId: row.client_id,
    clientName: row.client_name ?? '',
    clientEmail: row.client_email ?? null,
    barberId: row.barber_id,
    barberName: row.barber_name ?? '',
    serviceId: row.service_id,
    serviceName: row.service_name ?? '',
    rating: row.rating,
    barberRating: row.barber_rating,
    comment: row.comment ?? null,
    visible: row.visible,
    hiddenReason: row.hidden_reason ?? null,
    hiddenAt: row.hidden_at ? new Date(row.hidden_at).toISOString() : null,
    reply: row.reply ?? null,
    repliedAt: row.replied_at ? new Date(row.replied_at).toISOString() : null,
    reportedCount: row.reported_count ?? 0,
    openReports: reports.filter((r) => r.status === 'open').length,
    isDemo: row.is_demo,
    createdAt: new Date(row.created_at).toISOString(),
    reports,
  };
}

export async function fetchClientReviews(client: PoolClient) {
  const [reviewsRes, reviewableRes] = await Promise.all([
    client.query(
      `select r.*, a.code as appointment_code, a.starts_at as appointment_starts_at,
              coalesce(b.name, 'Profissional') as barber_name, coalesce(s.name, 'Serviço') as service_name
       from appointment_reviews r
       join appointments a on a.id = r.appointment_id
       left join barbers b on b.id = r.barber_id
       left join services s on s.id = r.service_id
       where r.client_id = app_client_id()
       order by r.created_at desc`,
    ),
    client.query(
      `select a.id, a.code, a.starts_at, a.ends_at,
              coalesce(b.name, 'Profissional') as barber_name, coalesce(s.name, 'Serviço') as service_name, a.price_cents
       from appointments a
       left join barbers b on b.id = a.barber_id
       left join services s on s.id = a.service_id
       where a.client_id = app_client_id() and a.status = 'completed'
         and not exists (select 1 from appointment_reviews r where r.appointment_id = a.id)
       order by a.starts_at desc
       limit 30`,
    ),
  ]);
  const reviews: MyReview[] = reviewsRes.rows.map(mapMyReview);
  const reviewable = reviewableRes.rows.map((row) => ({
    id: row.id,
    code: row.code,
    startsAt: new Date(row.starts_at).toISOString(),
    endsAt: new Date(row.ends_at).toISOString(),
    barberName: row.barber_name,
    serviceName: row.service_name,
    priceCents: row.price_cents,
  }));
  return { reviews, reviewable };
}

export const ADMIN_REVIEW_SELECT = `
  select r.id, r.appointment_id, r.client_id, r.barber_id, r.service_id, r.rating, r.barber_rating,
         r.comment, r.visible, r.hidden_reason, r.hidden_at, r.reply, r.replied_at, r.reported_count,
         r.is_demo, r.created_at, r.updated_at,
         a.code as appointment_code, c.name as client_name, u.email as client_email,
         b.name as barber_name, s.name as service_name,
         (select coalesce(jsonb_agg(jsonb_build_object(
             'id', rr.id, 'reason', rr.reason, 'details', rr.details, 'status', rr.status::text,
             'resolution_note', rr.resolution_note, 'resolved_at', rr.resolved_at,
             'created_at', rr.created_at, 'reporter_name', rc.name) order by rr.created_at desc), '[]'::jsonb)
          from review_reports rr left join clients rc on rc.id = rr.reporter_client_id
          where rr.review_id = r.id) as reports
  from appointment_reviews r
  join appointments a on a.id = r.appointment_id
  join clients c on c.id = r.client_id
  left join users u on u.id = c.user_id
  join barbers b on b.id = r.barber_id
  join services s on s.id = r.service_id
`;

export async function fetchAdminReview(client: PoolClient, id: string) {
  const res = await client.query(`${ADMIN_REVIEW_SELECT} where r.id = $1`, [id]);
  return res.rows[0] ? mapAdminReview(res.rows[0]) : null;
}

export async function fetchPublicReviewSummary(client: PoolClient, limit = 12): Promise<PublicReviewSummary> {
  const [shopRes, barberRes, commentRes] = await Promise.all([
    client.query<{ avg_rating: string; avg_barber_rating: string; total: string }>('select * from public_shop_rating()'),
    client.query<{ barber_id: string; avg_rating: string; avg_barber_rating: string; total: string }>('select * from public_barber_ratings()'),
    client.query('select * from public_review_comments($1, null)', [limit]),
  ]);
  const shop = shopRes.rows[0];
  const byBarber: Record<string, PublicBarberRating> = {};
  for (const row of barberRes.rows) {
    byBarber[row.barber_id] = {
      avgRating: Number(row.avg_rating),
      avgBarberRating: Number(row.avg_barber_rating),
      total: Number(row.total),
    };
  }
  const comments: PublicReviewComment[] = commentRes.rows.map((row) => ({
    id: row.id,
    barberId: row.barber_id,
    barberName: row.barber_name,
    serviceName: row.service_name,
    rating: row.rating,
    barberRating: row.barber_rating,
    comment: row.comment,
    displayName: row.display_name,
    createdAt: new Date(row.created_at).toISOString(),
  }));
  return {
    avgRating: Number(shop?.avg_rating ?? 0),
    avgBarberRating: Number(shop?.avg_barber_rating ?? 0),
    total: Number(shop?.total ?? 0),
    byBarber,
    comments,
  };
}
