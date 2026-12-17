import { route, ok, getSearchParams, paginationFrom } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { badRequest } from '@/lib/errors';
import { fetchSettings } from '@/lib/data';
import { periodRange } from '@/lib/admin';
import { addDaysToDateStr, dateStrInTz } from '@/lib/format';
import { dateStrSchema } from '@/lib/validation';
import type { AdminFinancePayment, AdminFinanceResponse, AdminFinanceUnpaid } from '@/types/admin';
import type { AppointmentStatus, PaymentMethod } from '@/types';

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const GET = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const params = getSearchParams(req);

  const data = await withContext(auth, async (client) => {
    const settings = await fetchSettings(client);
    const tz = settings.timezone;
    const todayStr = dateStrInTz(new Date(), tz);
    const defaultFrom = `${todayStr.slice(0, 8)}01`;

    const fromParsed = params.get('from') ? dateStrSchema.safeParse(params.get('from')) : null;
    const toParsed = params.get('to') ? dateStrSchema.safeParse(params.get('to')) : null;
    if ((params.get('from') && !fromParsed?.success) || (params.get('to') && !toParsed?.success)) {
      throw badRequest('Período inválido.');
    }
    const fromStr = fromParsed?.success ? fromParsed.data : defaultFrom;
    const toStr = toParsed?.success ? toParsed.data : todayStr;
    if (fromStr > toStr) throw badRequest('A data inicial deve ser anterior ou igual à data final.');
    const range = periodRange(fromStr, toStr, tz);

    const methodParam = params.get('method') || '';
    const method = ['pix', 'cash', 'credit_card', 'debit_card', 'other'].includes(methodParam) ? methodParam : null;
    const statusParam = params.get('status') || '';
    const paymentStatus = statusParam === 'paid' || statusParam === 'refunded' ? statusParam : null;
    const barberId = params.get('barberId') || '';
    const q = (params.get('q') || '').trim().slice(0, 80);
    const { page, pageSize, offset } = paginationFrom(req, 20, 100);

    const [summaryRes, methodRes, barberRes, seriesRes, unpaidAggRes, unpaidListRes] = await Promise.all([
      client.query<{ revenue: number; cnt: number }>(
        `select coalesce(sum(amount_cents), 0)::int as revenue, count(*)::int as cnt
         from payments where status = 'paid' and paid_at >= $1 and paid_at < $2`,
        [range.start, range.end],
      ),
      client.query<{ method: PaymentMethod; revenue: number; cnt: number }>(
        `select method::text as method, sum(amount_cents)::int as revenue, count(*)::int as cnt
         from payments where status = 'paid' and paid_at >= $1 and paid_at < $2
         group by method order by revenue desc`,
        [range.start, range.end],
      ),
      client.query<{ barber_id: string; barber_name: string; revenue: number; cnt: number }>(
        `select a.barber_id, b.name as barber_name, sum(p.amount_cents)::int as revenue, count(*)::int as cnt
         from payments p join appointments a on a.id = p.appointment_id join barbers b on b.id = a.barber_id
         where p.status = 'paid' and p.paid_at >= $1 and p.paid_at < $2
         group by a.barber_id, b.name order by revenue desc`,
        [range.start, range.end],
      ),
      client.query<{ date: string; revenue: number; cnt: number }>(
        `select to_char((paid_at at time zone $3)::date, 'YYYY-MM-DD') as date, sum(amount_cents)::int as revenue, count(*)::int as cnt
         from payments where status = 'paid' and paid_at >= $1 and paid_at < $2
         group by 1 order by 1`,
        [range.start, range.end, tz],
      ),
      client.query<{ cnt: number; total: number }>(
        `select count(*)::int as cnt, coalesce(sum(a.price_cents), 0)::int as total
         from appointments a left join payments p on p.appointment_id = a.id
         where a.status = 'completed' and p.id is null and a.starts_at >= $1 and a.starts_at < $2`,
        [range.start, range.end],
      ),
      client.query(
        `select a.id as appointment_id, a.code, a.starts_at, a.price_cents,
                c.name as client_name, b.name as barber_name, s.name as service_name
         from appointments a
         join clients c on c.id = a.client_id
         join barbers b on b.id = a.barber_id
         join services s on s.id = a.service_id
         left join payments p on p.appointment_id = a.id
         where a.status = 'completed' and p.id is null and a.starts_at >= $1 and a.starts_at < $2
         order by a.starts_at desc limit 50`,
        [range.start, range.end],
      ),
    ]);

    const refundedRes = await client.query<{ total: number; cnt: number }>(
      `select coalesce(sum(amount_cents), 0)::int as total, count(*)::int as cnt
       from payments where status = 'refunded' and paid_at >= $1 and paid_at < $2`,
      [range.start, range.end],
    );

    const seriesMap = new Map(seriesRes.rows.map((row) => [row.date, row]));
    const series: AdminFinanceResponse['series'] = [];
    let cursor = fromStr;
    let guard = 0;
    while (cursor <= toStr && guard < 400) {
      const row = seriesMap.get(cursor);
      series.push({ date: cursor, revenueCents: row?.revenue ?? 0, count: row?.cnt ?? 0 });
      cursor = addDaysToDateStr(cursor, 1);
      guard += 1;
    }

    const conditions: string[] = ['p.paid_at >= $1', 'p.paid_at < $2'];
    const values: unknown[] = [range.start, range.end];
    const push = (value: unknown) => {
      values.push(value);
      return `$${values.length}`;
    };
    if (paymentStatus) conditions.push(`p.status = ${push(paymentStatus)}::payment_status`);
    if (method) conditions.push(`p.method = ${push(method)}::payment_method`);
    if (barberId && uuidRe.test(barberId)) conditions.push(`a.barber_id = ${push(barberId)}`);
    if (q) {
      const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
      const ref = push(like);
      conditions.push(`(c.name ilike ${ref} or a.code ilike ${ref} or s.name ilike ${ref})`);
    }
    const where = `where ${conditions.join(' and ')}`;

    const countRes = await client.query<{ count: number }>(
      `select count(*)::int as count
       from payments p
       join appointments a on a.id = p.appointment_id
       join clients c on c.id = a.client_id
       join barbers b on b.id = a.barber_id
       join services s on s.id = a.service_id
       ${where}`,
      values,
    );
    const total = countRes.rows[0]?.count ?? 0;

    const listRes = await client.query(
      `select p.id, p.appointment_id, p.amount_cents, p.method::text as method, p.status::text as status,
              p.paid_at, p.notes, p.refunded_at, p.is_demo,
              a.code as appointment_code, a.starts_at as appointment_starts_at, a.status::text as appointment_status,
              c.name as client_name, a.barber_id, b.name as barber_name, s.name as service_name
       from payments p
       join appointments a on a.id = p.appointment_id
       join clients c on c.id = a.client_id
       join barbers b on b.id = a.barber_id
       join services s on s.id = a.service_id
       ${where}
       order by p.paid_at desc
       limit ${pageSize} offset ${offset}`,
      values,
    );

    const payments: AdminFinancePayment[] = listRes.rows.map((row) => ({
      id: row.id,
      appointmentId: row.appointment_id,
      appointmentCode: row.appointment_code,
      appointmentStartsAt: new Date(row.appointment_starts_at).toISOString(),
      appointmentStatus: row.appointment_status as AppointmentStatus,
      clientName: row.client_name,
      barberId: row.barber_id,
      barberName: row.barber_name,
      serviceName: row.service_name,
      amountCents: row.amount_cents,
      method: row.method as PaymentMethod,
      status: row.status as 'paid' | 'refunded',
      paidAt: new Date(row.paid_at).toISOString(),
      notes: row.notes ?? null,
      refundedAt: row.refunded_at ? new Date(row.refunded_at).toISOString() : null,
      isDemo: row.is_demo,
    }));

    const unpaid: AdminFinanceUnpaid[] = unpaidListRes.rows.map((row) => ({
      appointmentId: row.appointment_id,
      code: row.code,
      startsAt: new Date(row.starts_at).toISOString(),
      priceCents: row.price_cents,
      clientName: row.client_name,
      barberName: row.barber_name,
      serviceName: row.service_name,
    }));

    const revenue = summaryRes.rows[0]?.revenue ?? 0;
    const paidCount = summaryRes.rows[0]?.cnt ?? 0;
    const response: AdminFinanceResponse = {
      period: { from: fromStr, to: toStr, timezone: tz },
      summary: {
        paidRevenueCents: revenue,
        paidCount,
        refundedCents: refundedRes.rows[0]?.total ?? 0,
        refundedCount: refundedRes.rows[0]?.cnt ?? 0,
        averageTicketCents: paidCount > 0 ? Math.round(revenue / paidCount) : 0,
        byMethod: methodRes.rows.map((row) => ({ method: row.method, revenueCents: row.revenue, count: row.cnt })),
        byBarber: barberRes.rows.map((row) => ({ barberId: row.barber_id, barberName: row.barber_name, revenueCents: row.revenue, count: row.cnt })),
      },
      series,
      payments,
      pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      unpaid,
      unpaidCount: unpaidAggRes.rows[0]?.cnt ?? 0,
      unpaidTotalCents: unpaidAggRes.rows[0]?.total ?? 0,
    };
    return response;
  });

  return ok(data);
});
