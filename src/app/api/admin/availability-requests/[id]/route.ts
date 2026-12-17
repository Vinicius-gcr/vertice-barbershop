import { ok, parseBody, route, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { conflict, notFound } from '@/lib/errors';
import { mapAvailabilityRequest } from '@/lib/barber-data';
import { availabilityDecisionSchema, uuidSchema } from '@/lib/validation';

export const PATCH = route(async (req, context: RouteContext) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Solicitação não encontrada.');
  const input = await parseBody(req, availabilityDecisionSchema);

  const result = await withContext(auth, async (db) => {
    const curRes = await db.query('select * from availability_requests where id = $1 for update', [id.data]);
    const current = curRes.rows[0];
    if (!current) throw notFound('Solicitação não encontrada.');
    if (current.status !== 'pending') {
      throw conflict('ALREADY_REVIEWED', 'Esta solicitação já foi analisada.');
    }

    let blockId: string | null = null;
    let affectedAppointments = 0;

    if (input.action === 'approve') {
      if (new Date(current.end_at).getTime() <= Date.now()) {
        throw conflict('PERIOD_ENDED', 'O período solicitado já terminou e não pode ser aprovado.');
      }
      const blockRes = await db.query<{ id: string }>(
        `insert into schedule_blocks (barber_id, start_at, end_at, type, reason, created_by)
         values ($1, $2, $3, $4::block_type, $5, $6) returning id`,
        [current.barber_id, current.start_at, current.end_at, current.type, `Solicitação aprovada: ${current.reason}`.slice(0, 300), auth.user.id],
      );
      blockId = blockRes.rows[0].id;
      const affected = await db.query<{ count: number }>(
        `select count(*)::int as count from appointments a
         where a.barber_id = $1 and a.status in ('scheduled', 'confirmed')
           and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')`,
        [current.barber_id, current.start_at, current.end_at],
      );
      affectedAppointments = affected.rows[0]?.count ?? 0;
    }

    const updated = await db.query(
      `update availability_requests
         set status = $2::request_status, reviewed_by = $3, reviewed_at = now(), review_note = $4, schedule_block_id = $5
       where id = $1 returning *`,
      [id.data, input.action === 'approve' ? 'approved' : 'rejected', auth.user.id, input.note || null, blockId],
    );

    await writeAudit(db, auth, {
      action: input.action === 'approve' ? 'availability.approved' : 'availability.rejected',
      entityType: 'availability_request',
      entityId: id.data,
      metadata: {
        barberId: current.barber_id,
        type: current.type,
        startAt: new Date(current.start_at).toISOString(),
        endAt: new Date(current.end_at).toISOString(),
        note: input.note || null,
        scheduleBlockId: blockId,
      },
    });

    const joined = await db.query(
      `select ar.*, b.name as barber_name from availability_requests ar join barbers b on b.id = ar.barber_id where ar.id = $1`,
      [id.data],
    );
    return { request: mapAvailabilityRequest(joined.rows[0] ?? updated.rows[0]), affectedAppointments };
  });

  return ok(result);
});
