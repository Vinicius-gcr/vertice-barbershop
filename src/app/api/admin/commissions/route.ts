import { ok, parseBody, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { notFound } from '@/lib/errors';
import { commissionUpdateSchema } from '@/lib/validation';
import { fetchSettings } from '@/lib/data';

export const PUT = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const input = await parseBody(req, commissionUpdateSchema);

  const result = await withContext(auth, async (db) => {
    const prev = await db.query<{ name: string; commission_percent: string | null }>(
      'select name, commission_percent from barbers where id = $1 for update',
      [input.barberId],
    );
    if (!prev.rows[0]) throw notFound('Profissional não encontrado.');
    const updated = await db.query<{ id: string; name: string; commission_percent: string | null }>(
      'update barbers set commission_percent = $1 where id = $2 returning id, name, commission_percent',
      [input.commissionPercent ?? null, input.barberId],
    );
    const settings = await fetchSettings(db);
    const pct = updated.rows[0].commission_percent === null ? null : Number(updated.rows[0].commission_percent);
    await writeAudit(db, auth, {
      action: 'barber.commission_updated',
      entityType: 'barber',
      entityId: input.barberId,
      metadata: {
        from: prev.rows[0].commission_percent === null ? null : Number(prev.rows[0].commission_percent),
        to: pct,
      },
    });
    return {
      barber: {
        id: updated.rows[0].id,
        name: updated.rows[0].name,
        commissionPercent: pct,
        effectivePercent: pct ?? settings.defaultCommissionPercent,
      },
    };
  });

  return ok(result);
});
