import { route, created, parseBody } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { conflict, notFound, unprocessable } from '@/lib/errors';
import { writeAudit } from '@/lib/audit';
import { paymentSchema } from '@/lib/validation';

export const POST = route(async (req) => {
  const auth = await requireAuth(['admin', 'barber']);
  const input = await parseBody(req, paymentSchema);

  const payment = await withContext(auth, async (db) => {
    const apptRes = await db.query<{ id: string; code: string; status: string; price_cents: number; barber_id: string; starts_at: Date }>(
      'select id, code, status::text as status, price_cents, barber_id, starts_at from appointments where id = $1 for update',
      [input.appointmentId],
    );
    const appointment = apptRes.rows[0];
    if (!appointment) throw notFound('Agendamento não encontrado.');
    if (appointment.status !== 'completed') {
      throw unprocessable('O pagamento só pode ser registrado depois que o atendimento for concluído.', {
        fieldErrors: { appointmentId: 'Conclua o atendimento antes de registrar o pagamento.' },
      });
    }

    const existing = await db.query<{ id: string; status: string }>('select id, status::text as status from payments where appointment_id = $1', [appointment.id]);
    if (existing.rows[0]) {
      throw conflict(
        'ALREADY_PAID',
        existing.rows[0].status === 'refunded'
          ? 'Este agendamento já possui um pagamento estornado registrado.'
          : 'Este agendamento já possui um pagamento registrado.',
      );
    }

    if (input.paidAt && new Date(input.paidAt).getTime() > Date.now() + 5 * 60_000) {
      throw unprocessable('A data do pagamento não pode estar no futuro.', { fieldErrors: { paidAt: 'Data no futuro.' } });
    }

    const inserted = await db.query(
      `insert into payments (appointment_id, amount_cents, method, status, paid_at, notes, created_by, is_demo)
       values ($1, $2, $3::payment_method, 'paid', coalesce($4::timestamptz, now()), $5, $6, false)
       returning id, appointment_id, amount_cents, method::text as method, status::text as status, paid_at, notes, refunded_at, created_at`,
      [appointment.id, input.amountCents, input.method, input.paidAt ?? null, input.notes ?? null, auth.user.id],
    );
    const row = inserted.rows[0];

    const loyaltyRes = await db.query<{ points: number }>('select loyalty_earn_for_payment($1) as points', [row.id]);
    const loyaltyPointsEarned = loyaltyRes.rows[0]?.points ?? 0;

    await writeAudit(db, auth, {
      action: 'payment.registered',
      entityType: 'payment',
      entityId: row.id,
      metadata: {
        appointmentId: appointment.id,
        code: appointment.code,
        amountCents: input.amountCents,
        method: input.method,
        amountDiffersFromPrice: input.amountCents !== appointment.price_cents,
        loyaltyPointsEarned,
      },
    });

    return {
      id: row.id,
      appointmentId: row.appointment_id,
      appointmentCode: appointment.code,
      amountCents: row.amount_cents,
      method: row.method,
      status: row.status,
      paidAt: new Date(row.paid_at).toISOString(),
      notes: row.notes ?? null,
      refundedAt: row.refunded_at ? new Date(row.refunded_at).toISOString() : null,
      loyaltyPointsEarned,
    };
  });

  return created({ payment });
});
