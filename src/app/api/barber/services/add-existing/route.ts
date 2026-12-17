import { created, ok, parseBody, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { enforceRateLimit } from '@/lib/rate-limit';
import { conflict, notFound } from '@/lib/errors';
import { barberServiceAddSchema } from '@/lib/validation';
import { requireBarberSelf } from '@/lib/barber-data';
import {
  fetchBarberServiceItem, logBarberChange, requirePermission,
} from '@/lib/barber-management';

export const POST = route(async (req) => {
  const auth = await requireAuth(['barber']);
  await enforceRateLimit(`barber-service:user:${auth.userId}`, 30, 3600);
  const input = await parseBody(req, barberServiceAddSchema);

  const service = await withContext(auth, async (client) => {
    const barber = await requireBarberSelf(client, auth);
    requirePermission(barber.permissions, 'editServices');

    const serviceRes = await client.query<{ id: string; name: string }>(
      'select id, name from services where id = $1 and active = true',
      [input.serviceId],
    );
    const catalogService = serviceRes.rows[0];
    if (!catalogService) throw notFound('Serviço não encontrado ou inativo no catálogo.');

    const existing = await client.query(
      'select 1 from barber_services where barber_id = $1 and service_id = $2',
      [barber.id, input.serviceId],
    );
    if (existing.rows[0]) throw conflict('ALREADY_LINKED', 'Este serviço já faz parte da sua lista de serviços.');

    await client.query(
      'insert into barber_services (barber_id, service_id) values ($1, $2)',
      [barber.id, input.serviceId],
    );

    await writeAudit(client, auth, {
      action: 'barber.service_added',
      entityType: 'service',
      entityId: input.serviceId,
      metadata: { barberId: barber.id, name: catalogService.name },
    });
    await logBarberChange(client, {
      barberId: barber.id,
      actorUserId: auth.userId,
      actorRole: 'barber',
      category: 'service',
      action: 'service.added',
      entityType: 'service',
      entityId: input.serviceId,
      serviceId: input.serviceId,
      newValue: { name: catalogService.name },
      description: `Serviço adicionado ao seu perfil: ${catalogService.name}`,
    });

    const item = await fetchBarberServiceItem(client, barber.id, input.serviceId);
    if (!item) throw notFound('Serviço não encontrado.');
    return item;
  });

  return created({ service });
});
