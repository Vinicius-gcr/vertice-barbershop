import { ok, parseBody, route, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { ApiError, notFound } from '@/lib/errors';
import { barberPromotionSchema, uuidSchema } from '@/lib/validation';
import { requireBarberSelf } from '@/lib/barber-data';
import {
  fetchBarberServiceItem, logBarberChange, requirePermission,
} from '@/lib/barber-management';
import { formatBRL } from '@/lib/format';

export const PUT = route(async (req, context: RouteContext) => {
  const auth = await requireAuth(['barber']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Serviço não encontrado na sua lista.');
  const input = await parseBody(req, barberPromotionSchema);

  const service = await withContext(auth, async (client) => {
    const barber = await requireBarberSelf(client, auth);
    requirePermission(barber.permissions, 'createDiscounts');
    const current = await fetchBarberServiceItem(client, barber.id, id.data);
    if (!current) throw notFound('Serviço não encontrado na sua lista.');

    const type = input.type ?? null;
    const value = input.value ?? null;
    const startsAt = input.startsAt ?? null;
    const endsAt = input.endsAt ?? null;
    const base = current.priceCents;

    if (input.enabled) {
      if (type === 'fixed' && value !== null && (value < 1 || value >= base)) {
        throw new ApiError(
          422,
          'INVALID_PROMO',
          base > 0
            ? `O desconto fixo deve ser maior que zero e menor que o preço do serviço (${formatBRL(base)}).`
            : 'Serviço sem preço base para aplicar desconto fixo.',
          { fieldErrors: { value: 'Desconto fixo inválido para o preço atual do serviço.' } },
        );
      }
      if (type === 'price' && value !== null && (value < 0 || value >= base)) {
        throw new ApiError(
          422,
          'INVALID_PROMO',
          `O preço promocional deve ser menor que o preço original (${formatBRL(base)}).`,
          { fieldErrors: { value: 'Informe um preço promocional menor que o preço original.' } },
        );
      }
    }

    await client.query(
      `update barber_services
          set promo_enabled = $3, promo_type = $4, promo_value = $5,
              promo_starts_at = $6::timestamptz, promo_ends_at = $7::timestamptz, updated_at = now()
        where barber_id = $1 and service_id = $2`,
      [barber.id, id.data, input.enabled, type, value, startsAt, endsAt],
    );

    const updated = await fetchBarberServiceItem(client, barber.id, id.data);
    if (!updated) throw notFound('Serviço não encontrado na sua lista.');

    const oldValue = {
      enabled: current.promo.enabled,
      type: current.promo.type,
      value: current.promo.value,
      startsAt: current.promo.startsAt,
      endsAt: current.promo.endsAt,
      effectivePriceCents: current.effectivePriceCents,
    };
    const newValue = {
      enabled: updated.promo.enabled,
      type: updated.promo.type,
      value: updated.promo.value,
      startsAt: updated.promo.startsAt,
      endsAt: updated.promo.endsAt,
      effectivePriceCents: updated.effectivePriceCents,
    };

    let description: string;
    if (!input.enabled) {
      description = `Promoção de "${current.name}" desativada. Preço volta a ${formatBRL(updated.effectivePriceCents)}.`;
    } else if (type === 'percent') {
      description = `Promoção de "${current.name}" ativada: ${value}% de desconto (de ${formatBRL(base)} por ${formatBRL(updated.effectivePriceCents)}).`;
    } else if (type === 'fixed') {
      description = `Promoção de "${current.name}" ativada: ${formatBRL(value ?? 0)} de desconto (de ${formatBRL(base)} por ${formatBRL(updated.effectivePriceCents)}).`;
    } else {
      description = `Promoção de "${current.name}" ativada: preço promocional ${formatBRL(updated.effectivePriceCents)} (original ${formatBRL(base)}).`;
    }

    await logBarberChange(client, {
      barberId: barber.id,
      actorUserId: auth.userId,
      actorRole: 'barber',
      category: 'discount',
      action: 'discount.updated',
      entityType: 'service',
      entityId: id.data,
      serviceId: id.data,
      oldValue,
      newValue,
      description,
    });

    await writeAudit(client, auth, {
      action: 'barber.promotion_updated',
      entityType: 'service',
      entityId: id.data,
      metadata: {
        barberId: barber.id,
        enabled: input.enabled,
        type,
        value,
        basePriceCents: base,
        effectivePriceCents: updated.effectivePriceCents,
      },
    });

    return updated;
  });

  return ok({ service });
});
