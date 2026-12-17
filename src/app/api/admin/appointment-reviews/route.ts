import { getSearchParams, ok, paginationFrom, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { fetchSettings } from '@/lib/data';
import { periodRange } from '@/lib/admin';
import { ADMIN_REVIEW_SELECT, mapAdminReview } from '@/lib/reviews';
import { dateStrSchema, uuidSchema } from '@/lib/validation';
import type { AdminListResponse } from '@/types/admin';
import type { AdminAppointmentReview } from '@/types/expansion';

export const dynamic = 'force-dynamic';

export const GET = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const params = getSearchParams(req);
  const fromParsed = dateStrSchema.safeParse(params.get('from') ?? '');
  const toParsed = dateStrSchema.safeParse(params.get('to') ?? '');
  const barberId = uuidSchema.safeParse(params.get('barberId') ?? '');
  const ratingRaw = Number.parseInt(params.get('rating') ?? '', 10);
  const rating = Number.isFinite(ratingRaw) && ratingRaw >= 1 && ratingRaw <= 5 ? ratingRaw : null;
  const visibility = params.get('visibility') || '';
  const reported = params.get('reported') === '1';
  const q = (params.get('q') || '').trim().slice(0, 80);
  const { page, pageSize, offset } = paginationFrom(req, 15, 100);

  const data = await withContext(auth, async (db) => {
    const settings = await fetchSettings(db);
    const conditions: string[] = [];
    const values: unknown[] = [];
    if (fromParsed.success && toParsed.success) {
      const range = periodRange(fromParsed.data, toParsed.data, settings.timezone);
      values.push(range.start, range.end);
      conditions.push(`r.created_at >= $${values.length - 1} and r.created_at < $${values.length}`);
    }
    if (barberId.success) {
      values.push(barberId.data);
      conditions.push(`r.barber_id = $${values.length}`);
    }
    if (rating) {
      values.push(rating);
      conditions.push(`r.rating = $${values.length}`);
    }
    if (visibility === 'visible') conditions.push('r.visible = true');
    if (visibility === 'hidden') conditions.push('r.visible = false');
    if (reported) conditions.push(`exists (select 1 from review_reports rr where rr.review_id = r.id and rr.status = 'open')`);
    if (q) {
      const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
      values.push(like);
      conditions.push(`(c.name ilike $${values.length} or a.code ilike $${values.length} or coalesce(r.comment, '') ilike $${values.length})`);
    }
    const where = conditions.length ? `where ${conditions.join(' and ')}` : '';

    const fromJoin = `from appointment_reviews r
      join appointments a on a.id = r.appointment_id
      join clients c on c.id = r.client_id
      join barbers b on b.id = r.barber_id
      join services s on s.id = r.service_id`;

    const summaryRes = await db.query(
      `select count(*)::int as total,
              coalesce(round(avg(r.rating)::numeric, 2), 0) as avg_rating,
              coalesce(round(avg(r.barber_rating)::numeric, 2), 0) as avg_barber_rating,
              count(*) filter (where r.visible = false)::int as hidden,
              count(*) filter (where exists (select 1 from review_reports rr where rr.review_id = r.id and rr.status = 'open'))::int as reported_open,
              coalesce(sum((select count(*) from review_reports rr where rr.review_id = r.id and rr.status = 'open')), 0)::int as open_reports
       ${fromJoin} ${where}`,
      values,
    );
    const summaryRow = summaryRes.rows[0] ?? {};

    const listRes = await db.query(
      `${ADMIN_REVIEW_SELECT} ${where} order by r.created_at desc limit ${pageSize} offset ${offset}`,
      values,
    );

    const response: AdminListResponse<AdminAppointmentReview> & {
      summary: { total: number; avgRating: number; avgBarberRating: number; hidden: number; reportedOpen: number; openReports: number };
    } = {
      items: listRes.rows.map(mapAdminReview),
      pagination: { page, pageSize, total: summaryRow.total ?? 0, totalPages: Math.max(1, Math.ceil((summaryRow.total ?? 0) / pageSize)) },
      summary: {
        total: summaryRow.total ?? 0,
        avgRating: Number(summaryRow.avg_rating ?? 0),
        avgBarberRating: Number(summaryRow.avg_barber_rating ?? 0),
        hidden: summaryRow.hidden ?? 0,
        reportedOpen: summaryRow.reported_open ?? 0,
        openReports: summaryRow.open_reports ?? 0,
      },
    };
    return response;
  });

  return ok(data);
});
