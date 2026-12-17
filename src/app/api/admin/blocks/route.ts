import { route, ok, created, parseBody, getSearchParams } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { notFound, unprocessable } from '@/lib/errors';
import { writeAudit } from '@/lib/audit';
import { mapBlockRow } from '@/lib/admin-barbers';
import { blockSchema } from '@/lib/validation';

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const GET = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const params = getSearchParams(req);
  const barberId = params.get('barberId') || '';
  const includePast = params.get('includePast') === '1';

  const data = await withContext(auth, async (client) => {
    const conditions: string[] = [];
    const values: unknown[] = [];
    if (barberId && uuidRe.test(barberId)) {
      values.push(barberId);
      conditions.push(`sb.barber_id = $${values.length}`);
    }
    if (!includePast) conditions.push('sb.end_at >= now()');
    const where = conditions.length ? `where ${conditions.join(' and ')}` : '';
    const result = await client.query(
      `select sb.*, b.name as barber_name
       from schedule_blocks sb join barbers b on b.id = sb.barber_id
       ${where}
       order by sb.start_at asc
       limit 300`,
      values,
    );
    return { items: result.rows.map(mapBlockRow) };
  });

  return ok(data);
});

export const POST = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const input = await parseBody(req, blockSchema);

  const result = await withContext(auth, async (db) => {
    const barberRes = await db.query<{ name: string }>('select name from barbers where id = $1', [input.barberId]);
    if (!barberRes.rows[0]) {
      throw unprocessable('Profissional não encontrado.', { fieldErrors: { barberId: 'Profissional não encontrado.' } });
    }
    if (new Date(input.endAt).getTime() <= Date.now()) {
      throw unprocessable('O período do bloqueio precisa estar no futuro.', { fieldErrors: { endAt: 'Período já encerrado.' } });
    }
    const inserted = await db.query<{ id: string }>(
      `insert into schedule_blocks (barber_id, start_at, end_at, type, reason, created_by)
       values ($1, $2, $3, $4, $5, $6) returning id`,
      [input.barberId, input.startAt, input.endAt, input.type, input.reason || null, auth.user.id],
    );
    const id = inserted.rows[0].id;

    const affected = await db.query<{ count: number }>(
      `select count(*)::int as count from appointments a
       where a.barber_id = $1 and a.status in ('scheduled', 'confirmed')
         and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')`,
      [input.barberId, input.startAt, input.endAt],
    );

    await writeAudit(db, auth, {
      action: 'block.created',
      entityType: 'schedule_block',
      entityId: id,
      metadata: { barberId: input.barberId, type: input.type, startAt: input.startAt, endAt: input.endAt },
    });

    const row = await db.query(
      `select sb.*, b.name as barber_name from schedule_blocks sb join barbers b on b.id = sb.barber_id where sb.id = $1`,
      [id],
    );
    return { block: mapBlockRow(row.rows[0]), affectedAppointments: affected.rows[0]?.count ?? 0 };
  });

  return created(result);
});

export const DELETE = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const id = getSearchParams(req).get('id') || '';
  if (!uuidRe.test(id)) throw notFound('Bloqueio não encontrado.');
  await withContext(auth, async (db) => {
    const existing = await db.query('select id, barber_id, start_at, end_at from schedule_blocks where id = $1', [id]);
    if (!existing.rows[0]) throw notFound('Bloqueio não encontrado.');
    await db.query('delete from schedule_blocks where id = $1', [id]);
    await writeAudit(db, auth, {
      action: 'block.deleted',
      entityType: 'schedule_block',
      entityId: id,
      metadata: { barberId: existing.rows[0].barber_id },
    });
  });
  return ok({ deleted: true, id });
});
