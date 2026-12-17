import { route, ok, parseBody, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { notFound } from '@/lib/errors';
import { writeAudit } from '@/lib/audit';
import { clientSchema, uuidSchema } from '@/lib/validation';
import { CLIENT_LIST_SELECT, mapClient, clientConflict } from '@/lib/admin-clients';
import type { AdminClientDetail, AdminClientHistoryItem } from '@/types/admin';
import type { AppointmentStatus, PaymentMethod } from '@/types';

type RouteParams = RouteContext;

async function loadClient(ctx: { userId: string | null; role: 'admin' | 'barber' | 'client' | 'anon' }, id: string, withHistory: boolean) {
  return withContext(ctx, async (client) => {
    const rowRes = await client.query(`${CLIENT_LIST_SELECT} where c.id = $1`, [id]);
    if (!rowRes.rows[0]) throw notFound('Cliente não encontrado.');
    const base = mapClient(rowRes.rows[0]);
    if (!withHistory) return base;
    const historyRes = await client.query(
      `select a.id, a.code, a.starts_at, a.status::text as status, a.price_cents, a.barber_id, a.service_id,
              coalesce(b.name, 'Profissional') as barber_name, coalesce(s.name, 'Serviço') as service_name,
              p.status::text as payment_status, p.amount_cents as payment_amount_cents, p.method::text as payment_method
       from appointments a
       left join barbers b on b.id = a.barber_id
       left join services s on s.id = a.service_id
       left join payments p on p.appointment_id = a.id
       where a.client_id = $1
       order by a.starts_at desc
       limit 100`,
      [id],
    );
    const history: AdminClientHistoryItem[] = historyRes.rows.map((row) => ({
      id: row.id,
      code: row.code,
      startsAt: new Date(row.starts_at).toISOString(),
      status: row.status as AppointmentStatus,
      priceCents: row.price_cents,
      serviceName: row.service_name,
      barberName: row.barber_name,
      paymentStatus: (row.payment_status as 'paid' | 'refunded' | null) ?? null,
      paymentAmountCents: row.payment_amount_cents ?? null,
      paymentMethod: (row.payment_method as PaymentMethod | null) ?? null,
    }));
    const detail: AdminClientDetail = { ...base, history };
    return detail;
  });
}

export const GET = route(async (_req, context: RouteParams) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Cliente não encontrado.');
  const client = await loadClient(auth, id.data, true);
  return ok({ client });
});

export const PATCH = route(async (req, context: RouteParams) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Cliente não encontrado.');
  const input = await parseBody(req, clientSchema);

  try {
    const client = await withContext(auth, async (db) => {
      const existing = await db.query('select id, name, email, phone from clients where id = $1', [id.data]);
      if (!existing.rows[0]) throw notFound('Cliente não encontrado.');
      await db.query(
        `update clients set name = $1, email = $2, phone = $3, notes = $4 where id = $5`,
        [input.name, input.email ?? null, input.phone ?? null, input.notes ?? null, id.data],
      );
      await writeAudit(db, auth, {
        action: 'client.updated',
        entityType: 'client',
        entityId: id.data,
        metadata: { name: input.name },
      });
      const row = await db.query(`${CLIENT_LIST_SELECT} where c.id = $1`, [id.data]);
      return mapClient(row.rows[0]);
    });
    return ok({ client });
  } catch (error) {
    const mapped = clientConflict(error);
    if (mapped) throw mapped;
    throw error;
  }
});

export const DELETE = route(async (_req, context: RouteParams) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Cliente não encontrado.');

  await withContext(auth, async (db) => {
    const existing = await db.query<{ id: string; user_id: string | null; name: string }>(
      'select id, user_id, name from clients where id = $1',
      [id.data],
    );
    const target = existing.rows[0];
    if (!target) throw notFound('Cliente não encontrado.');
    await db.query('delete from clients where id = $1', [id.data]);
    if (target.user_id) {
      await db.query(`delete from users where id = $1 and role = 'client'`, [target.user_id]);
    }
    await writeAudit(db, auth, {
      action: 'client.deleted',
      entityType: 'client',
      entityId: id.data,
      metadata: { name: target.name, removedLogin: Boolean(target.user_id) },
    });
  });

  return ok({ deleted: true, id: id.data });
});
