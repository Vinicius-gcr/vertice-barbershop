import { ok, parseBody, route, type RouteContext } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { ApiError, notFound } from '@/lib/errors';
import { barberServiceUpdateSchema, uuidSchema } from '@/lib/validation';
import { requireBarberSelf } from '@/lib/barber-data';
import {
  fetchBarberServiceItem, logBarberChange, requirePermission,
} from '@/lib/barber-management';
import { formatBRL, formatDuration } from '@/lib/format';

export const dynamic = 'force-dynamic';

export const PATCH = route(async (req, context: RouteContext) => {
  const auth = await requireAuth(['barber']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Serviço não encontrado na sua lista.');
  const input = await parseBody(req, barberServiceUpdateSchema);

  const service = await withContext(auth, async (client) => {
    const barber = await requireBarberSelf(client, auth);
    const current = await fetchBarberServiceItem(client, barber.id, id.data);
    if (!current) throw notFound('Serviço não encontrado na sua lista.');

    const newImage = input.imageUrl ?? null;
    const priceChanged = input.priceCents !== current.priceCents;
    const fields = {
      name: input.name !== current.name,
      description: input.description !== current.description,
      category: input.category !== current.category,
      imageUrl: newImage !== current.imageUrl,
      durationMin: input.durationMin !== current.durationMin,
      visible: input.visible !== current.visible,
      active: input.active !== current.active,
    };
    const serviceChanged = Object.values(fields).some(Boolean);

    if (priceChanged) requirePermission(barber.permissions, 'editPrices');
    if (serviceChanged) requirePermission(barber.permissions, 'editServices');
    if (!priceChanged && !serviceChanged) return current;

    const newBase = priceChanged ? input.priceCents : current.priceCents;
    if (current.promo.enabled && current.promo.value !== null) {
      if (current.promo.type === 'fixed' && current.promo.value >= newBase) {
        throw new ApiError(
          422,
          'INVALID_PROMO',
          `O desconto fixo configurado (${formatBRL(current.promo.value)}) precisa ser menor que o novo preço. Ajuste ou desative a promoção antes de alterar o preço.`,
          { fieldErrors: { priceCents: 'O preço deve ser maior que o desconto fixo da promoção ativa.' } },
        );
      }
      if (current.promo.type === 'price' && current.promo.value >= newBase) {
        throw new ApiError(
          422,
          'INVALID_PROMO',
          `O preço promocional (${formatBRL(current.promo.value)}) precisa ser menor que o novo preço original. Ajuste ou desative a promoção antes de alterar o preço.`,
          { fieldErrors: { priceCents: 'O preço deve ser maior que o preço promocional configurado.' } },
        );
      }
    }

    const sets: string[] = [];
    const values: unknown[] = [barber.id, id.data];
    const push = (column: string, value: unknown) => {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    };

    if (priceChanged) push('price_cents', input.priceCents === current.catalogPriceCents ? null : input.priceCents);
    if (fields.name) push('offer_name', input.name === current.catalogName ? null : input.name);
    if (fields.description) push('offer_description', input.description);
    if (fields.category) push('offer_category', input.category);
    if (fields.imageUrl) push('offer_image_url', newImage);
    if (fields.durationMin) push('duration_min', input.durationMin);
    if (fields.visible) push('visible', input.visible);
    if (fields.active) push('active', input.active);

    sets.push('updated_at = now()');
    await client.query(
      `update barber_services set ${sets.join(', ')} where barber_id = $1 and service_id = $2`,
      values,
    );

    const label = input.name || current.name;
    if (priceChanged) {
      await logBarberChange(client, {
        barberId: barber.id,
        actorUserId: auth.userId,
        actorRole: 'barber',
        category: 'price',
        action: 'price.updated',
        entityType: 'service',
        entityId: id.data,
        serviceId: id.data,
        field: 'priceCents',
        oldValue: current.priceCents,
        newValue: input.priceCents,
        description: `Preço de "${label}" alterado de ${formatBRL(current.priceCents)} para ${formatBRL(input.priceCents)}`,
      });
    }
    const serviceLogs: Array<{ field: string; oldValue: unknown; newValue: unknown; description: string }> = [];
    if (fields.name) serviceLogs.push({ field: 'name', oldValue: current.name, newValue: input.name, description: `Nome do serviço alterado de "${current.name}" para "${input.name}"` });
    if (fields.description) serviceLogs.push({ field: 'description', oldValue: current.description, newValue: input.description, description: `Descrição de "${label}" atualizada` });
    if (fields.category) serviceLogs.push({ field: 'category', oldValue: current.category, newValue: input.category, description: `Categoria de "${label}" alterada de "${current.category}" para "${input.category}"` });
    if (fields.imageUrl) serviceLogs.push({ field: 'imageUrl', oldValue: current.imageUrl, newValue: newImage, description: newImage ? `Fotografia de "${label}" atualizada` : `Fotografia de "${label}" removida` });
    if (fields.durationMin) serviceLogs.push({ field: 'durationMin', oldValue: current.durationMin, newValue: input.durationMin, description: `Duração de "${label}" alterada de ${formatDuration(current.durationMin)} para ${formatDuration(input.durationMin)}` });
    if (fields.visible) serviceLogs.push({ field: 'visible', oldValue: current.visible, newValue: input.visible, description: `Serviço "${label}" ${input.visible ? 'exibido' : 'ocultado'} no perfil público` });
    if (fields.active) serviceLogs.push({ field: 'active', oldValue: current.active, newValue: input.active, description: `Serviço "${label}" ${input.active ? 'reativado' : 'desativado temporariamente'}` });
    for (const log of serviceLogs) {
      await logBarberChange(client, {
        barberId: barber.id,
        actorUserId: auth.userId,
        actorRole: 'barber',
        category: 'service',
        action: 'service.updated',
        entityType: 'service',
        entityId: id.data,
        serviceId: id.data,
        field: log.field,
        oldValue: log.oldValue,
        newValue: log.newValue,
        description: log.description,
      });
    }

    await writeAudit(client, auth, {
      action: 'barber.service_updated',
      entityType: 'service',
      entityId: id.data,
      metadata: {
        barberId: barber.id,
        fields: [...(priceChanged ? ['priceCents'] : []), ...serviceLogs.map((l) => l.field)],
      },
    });

    const updated = await fetchBarberServiceItem(client, barber.id, id.data);
    if (!updated) throw notFound('Serviço não encontrado na sua lista.');
    return updated;
  });

  return ok({ service });
});

export const DELETE = route(async (_req, context: RouteContext) => {
  const auth = await requireAuth(['barber']);
  const params = await context.params;
  const id = uuidSchema.safeParse(params?.id);
  if (!id.success) throw notFound('Serviço não encontrado na sua lista.');

  await withContext(auth, async (client) => {
    const barber = await requireBarberSelf(client, auth);
    requirePermission(barber.permissions, 'editServices');
    const item = await fetchBarberServiceItem(client, barber.id, id.data);
    if (!item) throw notFound('Serviço não encontrado na sua lista.');
    await client.query('select barber_delete_service($1)', [id.data]);
    await writeAudit(client, auth, {
      action: 'barber.service_deleted',
      entityType: 'service',
      entityId: id.data,
      metadata: { barberId: barber.id, name: item.name, removedFromCatalog: item.ownedByBarber },
    });
  });

  return ok({ deleted: true, serviceId: id.data });
});
