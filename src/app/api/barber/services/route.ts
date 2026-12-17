import { created, ok, parseBody, route } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { enforceRateLimit } from '@/lib/rate-limit';
import { ApiError } from '@/lib/errors';
import { barberServiceCreateSchema } from '@/lib/validation';
import { requireBarberSelf } from '@/lib/barber-data';
import {
  fetchBarberServiceItem, fetchBarberServices, requirePermission,
} from '@/lib/barber-management';

export const dynamic = 'force-dynamic';

export const GET = route(async () => {
  const auth = await requireAuth(['barber']);
  const data = await withContext(auth, async (client) => {
    const barber = await requireBarberSelf(client, auth);
    const [services, catalogRes] = await Promise.all([
      fetchBarberServices(client, barber.id),
      client.query(
        `select s.id, s.name, s.slug, s.category, s.price_cents, s.duration_min, s.image_url
         from services s
         where s.active = true
           and not exists (select 1 from barber_services bs where bs.barber_id = $1 and bs.service_id = s.id)
         order by s.sort_order asc, s.name asc`,
        [barber.id],
      ),
    ]);
    const catalog = catalogRes.rows.map((row) => ({
      id: row.id as string,
      name: row.name as string,
      slug: row.slug as string,
      category: (row.category ?? 'Geral') as string,
      priceCents: Number(row.price_cents),
      durationMin: Number(row.duration_min),
      imageUrl: (row.image_url ?? null) as string | null,
    }));
    return { services, permissions: barber.permissions, catalog };
  });
  return ok(data);
});

export const POST = route(async (req) => {
  const auth = await requireAuth(['barber']);
  await enforceRateLimit(`barber-service:user:${auth.userId}`, 30, 3600);
  const input = await parseBody(req, barberServiceCreateSchema);

  const service = await withContext(auth, async (client) => {
    const barber = await requireBarberSelf(client, auth);
    requirePermission(barber.permissions, 'editServices');
    if (input.priceCents !== 0 && !barber.permissions.editPrices) {
      // Criar serviço com preço próprio exige também a permissão de preços.
      requirePermission(barber.permissions, 'editPrices');
    }
    const res = await client.query<{ service_id: string }>(
      'select * from barber_create_service($1, $2, $3, $4, $5, $6)',
      [input.name, input.description, input.category, input.priceCents, input.durationMin, input.imageUrl ?? null],
    );
    const serviceId = res.rows[0]?.service_id;
    if (!serviceId) throw new ApiError(500, 'INTERNAL_ERROR', 'Não foi possível criar o serviço.');
    await writeAudit(client, auth, {
      action: 'barber.service_created',
      entityType: 'service',
      entityId: serviceId,
      metadata: { barberId: barber.id, name: input.name, priceCents: input.priceCents, durationMin: input.durationMin },
    });
    const item = await fetchBarberServiceItem(client, barber.id, serviceId);
    if (!item) throw new ApiError(500, 'INTERNAL_ERROR', 'Não foi possível carregar o serviço criado.');
    return item;
  });

  return created({ service });
});
