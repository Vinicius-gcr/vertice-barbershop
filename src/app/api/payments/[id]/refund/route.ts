import { route, ok, parseBody, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { conflict, notFound } from '@/lib/errors';
import { writeAudit } from '@/lib/audit';
import { refundSchema, uuidSchema } from '@/lib/validation';

type RouteParams = RouteContext;

export const POST = route(async (req, context: RouteParams) => {
  const auth = await requireAuth(['admin']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Pagamento não encontrado.');
  let input: { reason?: string };
  try {
    input = await parseBody(req, refundSchema);
  } catch {
    input = {};
  }

  const payment = await withContext(auth, async (db) => {
    const existingRes = await db.query(
      `select p.id, p.appointment_id, p.amount_cents, p.status::text as status, p.paid_at, a.code as appointment_code
       from payments p join appointments a on a.id = p.appointment_id
       where p.id = $1 for update of p`,
      [id.data],
    );
    const existing = existingRes.rows[0];
    if (!existing) throw notFound('Pagamento não encontrado.');
    if (existing.status !== 'paid') {
      throw conflict('ALREADY_REFUNDED', 'Este pagamento já foi estornado.');
    }

    const updated = await db.query(
      `update payments set status = 'refunded', refunded_at = now(), refunded_by = $1
       where id = $2
       returning id, status::text as status, refunded_at`,
      [auth.user.id, id.data],
    );

    const loyaltyRes = await db.query<{ points: number }>('select loyalty_reverse_for_payment($1) as points', [id.data]);
    const loyaltyPointsReversed = loyaltyRes.rows[0]?.points ?? 0;

    await writeAudit(db, auth, {
      action: 'payment.refunded',
      entityType: 'payment',
      entityId: id.data,
      metadata: {
        appointmentId: existing.appointment_id,
        code: existing.appointment_code,
        amountCents: existing.amount_cents,
        reason: input.reason || null,
        loyaltyPointsReversed,
      },
    });

    return {
      id: updated.rows[0].id,
      appointmentId: existing.appointment_id,
      appointmentCode: existing.appointment_code,
      status: updated.rows[0].status,
      refundedAt: new Date(updated.rows[0].refunded_at).toISOString(),
      loyaltyPointsReversed,
    };
  });

  return ok({ payment });
});
