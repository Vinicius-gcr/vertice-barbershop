import { z } from 'zod';
import type { PoolClient } from 'pg';
import { ApiError } from '@/lib/errors';
import type {
  BarberChangeHistoryItem, BarberGalleryItem, BarberPermissions, BarberServiceItem,
  ScheduleChangeRequest,
} from '@/types/barber-management';
import type { BarberSchedule, PublicBarberOffer } from '@/types';
import { dateStrInTz, timeStrInTz, weekdayOfDateStr } from '@/lib/format';

type Row = Record<string, any>;

const iso = (value: unknown) => (value ? new Date(value as string | Date).toISOString() : null);

export const DEFAULT_PERMISSIONS: BarberPermissions = {
  editServices: true,
  editPrices: true,
  createDiscounts: true,
  addPhotos: true,
  editPublicProfile: true,
  manageGallery: true,
  manageAvailability: true,
};

export const PERMISSION_COLUMNS: Record<keyof BarberPermissions, string> = {
  editServices: 'can_edit_services',
  editPrices: 'can_edit_prices',
  createDiscounts: 'can_create_discounts',
  addPhotos: 'can_add_photos',
  editPublicProfile: 'can_edit_public_profile',
  manageGallery: 'can_manage_gallery',
  manageAvailability: 'can_manage_availability',
};

export const PERMISSION_LABELS: Record<keyof BarberPermissions, string> = {
  editServices: 'Editar serviços',
  editPrices: 'Alterar preços',
  createDiscounts: 'Criar descontos',
  addPhotos: 'Adicionar fotografias',
  editPublicProfile: 'Editar perfil público',
  manageGallery: 'Gerenciar galeria',
  manageAvailability: 'Gerenciar disponibilidade',
};

export function mapPermissionsRow(row: Row | undefined): BarberPermissions {
  if (!row) return { ...DEFAULT_PERMISSIONS };
  return {
    editServices: row.can_edit_services !== false,
    editPrices: row.can_edit_prices !== false,
    createDiscounts: row.can_create_discounts !== false,
    addPhotos: row.can_add_photos !== false,
    editPublicProfile: row.can_edit_public_profile !== false,
    manageGallery: row.can_manage_gallery !== false,
    manageAvailability: row.can_manage_availability !== false,
  };
}

export async function fetchBarberPermissions(client: PoolClient, barberId: string): Promise<BarberPermissions> {
  const res = await client.query('select * from barber_permissions where barber_id = $1', [barberId]);
  return mapPermissionsRow(res.rows[0]);
}

export function requirePermission(permissions: BarberPermissions, key: keyof BarberPermissions) {
  if (!permissions[key]) {
    throw new ApiError(
      403,
      'PERMISSION_DENIED',
      `Você não tem permissão para "${PERMISSION_LABELS[key]}". Solicite ao administrador a liberação desta função.`,
    );
  }
}

export const permissionsInputSchema = z.object({
  editServices: z.boolean(),
  editPrices: z.boolean(),
  createDiscounts: z.boolean(),
  addPhotos: z.boolean(),
  editPublicProfile: z.boolean(),
  manageGallery: z.boolean(),
  manageAvailability: z.boolean(),
});

// ---------------------------------------------------------------------------
// Ofertas (barber_services + services)
// ---------------------------------------------------------------------------
export const OFFER_SELECT = `
  select bs.barber_id, bs.service_id, s.slug,
         coalesce(bs.offer_name, s.name) as name,
         coalesce(bs.offer_description, s.description, '') as description,
         coalesce(bs.offer_category, s.category, 'Geral') as category,
         coalesce(bs.offer_image_url, s.image_url) as image_url,
         coalesce(bs.price_cents, s.price_cents) as base_price_cents,
         s.price_cents as catalog_price_cents,
         coalesce(bs.duration_min, s.duration_min) as duration_min,
         s.duration_min as catalog_duration_min,
         s.name as catalog_name,
         bs.visible, bs.active, s.active as catalog_active,
         bs.created_by_barber,
         (s.created_by_barber_id = bs.barber_id) as owned_by_barber,
         bs.promo_enabled, bs.promo_type, bs.promo_value, bs.promo_starts_at, bs.promo_ends_at,
         barber_promo_active(bs.promo_enabled, bs.promo_type, bs.promo_value, bs.promo_starts_at, bs.promo_ends_at, now()) as promo_active,
         barber_effective_price(coalesce(bs.price_cents, s.price_cents), bs.promo_enabled, bs.promo_type, bs.promo_value, bs.promo_starts_at, bs.promo_ends_at, now()) as effective_price_cents,
         bs.updated_at
  from barber_services bs
  join services s on s.id = bs.service_id
`;

export function promoDiscountPercent(baseCents: number, effectiveCents: number) {
  if (!baseCents || baseCents <= 0 || effectiveCents >= baseCents) return 0;
  return Math.max(1, Math.round(((baseCents - effectiveCents) / baseCents) * 100));
}

export function mapPublicOffer(row: Row): PublicBarberOffer {
  const base = Number(row.base_price_cents ?? 0);
  const effective = Number(row.effective_price_cents ?? base);
  const promoActive = Boolean(row.promo_active) && effective < base;
  const pct = promoActive ? promoDiscountPercent(base, effective) : 0;
  let promoLabel: string | null = null;
  if (promoActive) {
    promoLabel = row.promo_type === 'percent' ? `${Number(row.promo_value)}% OFF` : `${pct}% OFF`;
  }
  return {
    serviceId: row.service_id,
    slug: row.slug,
    name: row.name,
    description: row.description ?? '',
    category: row.category ?? 'Geral',
    imageUrl: row.image_url ?? null,
    priceCents: base,
    effectivePriceCents: effective,
    promoActive,
    promoLabel,
    durationMin: Number(row.duration_min),
  };
}

export function mapBarberServiceItem(row: Row): BarberServiceItem {
  const base = Number(row.base_price_cents ?? 0);
  const effective = Number(row.effective_price_cents ?? base);
  const promoEnabled = Boolean(row.promo_enabled);
  const promoActiveNow = Boolean(row.promo_active);
  const promoPriceCents = promoEnabled && row.promo_type && row.promo_value !== null && row.promo_value !== undefined
    ? Number(row.effective_price_cents ?? base)
    : null;
  const upcomingCount = Number(row.upcoming_count ?? 0);
  return {
    serviceId: row.service_id,
    slug: row.slug,
    name: row.name,
    catalogName: row.catalog_name,
    description: row.description ?? '',
    category: row.category ?? 'Geral',
    imageUrl: row.image_url ?? null,
    priceCents: base,
    catalogPriceCents: Number(row.catalog_price_cents ?? base),
    durationMin: Number(row.duration_min),
    catalogDurationMin: Number(row.catalog_duration_min ?? row.duration_min),
    visible: Boolean(row.visible),
    active: Boolean(row.active),
    catalogActive: Boolean(row.catalog_active),
    createdByBarber: Boolean(row.created_by_barber),
    ownedByBarber: Boolean(row.owned_by_barber),
    promo: {
      enabled: promoEnabled,
      type: (row.promo_type ?? null) as BarberServiceItem['promo']['type'],
      value: row.promo_value === null || row.promo_value === undefined ? null : Number(row.promo_value),
      startsAt: iso(row.promo_starts_at),
      endsAt: iso(row.promo_ends_at),
      activeNow: promoActiveNow,
      priceCents: promoPriceCents,
    },
    effectivePriceCents: effective,
    discountPercent: promoActiveNow ? promoDiscountPercent(base, effective) : 0,
    upcomingCount,
    canDelete: upcomingCount === 0,
    updatedAt: iso(row.updated_at) ?? new Date().toISOString(),
  };
}

export async function fetchBarberServices(client: PoolClient, barberId: string): Promise<BarberServiceItem[]> {
  const res = await client.query(
    `select o.*,
            (select count(*) from appointments a
              where a.barber_id = o.barber_id and a.service_id = o.service_id
                and a.status in ('scheduled', 'confirmed', 'in_progress') and a.starts_at >= now())::int as upcoming_count
     from (${OFFER_SELECT} where bs.barber_id = $1) o
     order by o.category asc, o.name asc`,
    [barberId],
  );
  return res.rows.map(mapBarberServiceItem);
}

export async function fetchBarberServiceItem(client: PoolClient, barberId: string, serviceId: string): Promise<BarberServiceItem | null> {
  const res = await client.query(
    `select o.*,
            (select count(*) from appointments a
              where a.barber_id = o.barber_id and a.service_id = o.service_id
                and a.status in ('scheduled', 'confirmed', 'in_progress') and a.starts_at >= now())::int as upcoming_count
     from (${OFFER_SELECT} where bs.barber_id = $1 and bs.service_id = $2) o`,
    [barberId, serviceId],
  );
  return res.rows[0] ? mapBarberServiceItem(res.rows[0]) : null;
}

export async function fetchOfferingsForBarbers(client: PoolClient, barberIds: string[]): Promise<Map<string, PublicBarberOffer[]>> {
  const map = new Map<string, PublicBarberOffer[]>();
  if (!barberIds.length) return map;
  const res = await client.query(
    `${OFFER_SELECT}
     where bs.barber_id = any($1::uuid[]) and bs.visible = true and bs.active = true and s.active = true
     order by category asc, name asc`,
    [barberIds],
  );
  for (const row of res.rows) {
    const list = map.get(row.barber_id) ?? [];
    list.push(mapPublicOffer(row));
    map.set(row.barber_id, list);
  }
  return map;
}

// ---------------------------------------------------------------------------
// Galeria do profissional
// ---------------------------------------------------------------------------
export const BARBER_GALLERY_LIMIT = 24;

export function mapBarberGalleryRow(row: Row): BarberGalleryItem {
  return {
    id: row.id,
    barberId: row.barber_id,
    imageUrl: row.image_url,
    description: row.description ?? '',
    category: row.category ?? 'Geral',
    featured: Boolean(row.featured),
    visible: Boolean(row.visible),
    isProfilePhoto: Boolean(row.is_profile_photo),
    sortOrder: Number(row.sort_order ?? 0),
    isDemo: Boolean(row.is_demo),
    createdAt: iso(row.created_at) ?? new Date().toISOString(),
    updatedAt: iso(row.updated_at) ?? new Date().toISOString(),
  };
}

export async function fetchBarberGallery(client: PoolClient, barberId: string): Promise<BarberGalleryItem[]> {
  const res = await client.query(
    `select * from barber_gallery where barber_id = $1
     order by is_profile_photo desc, featured desc, sort_order asc, created_at desc`,
    [barberId],
  );
  return res.rows.map(mapBarberGalleryRow);
}

// ---------------------------------------------------------------------------
// Histórico de alterações
// ---------------------------------------------------------------------------
export function mapHistoryRow(row: Row): BarberChangeHistoryItem {
  return {
    id: Number(row.id),
    barberId: row.barber_id,
    barberName: row.barber_name ?? null,
    actorUserId: row.actor_user_id ?? null,
    actorName: row.actor_name ?? null,
    actorEmail: row.actor_email ?? null,
    actorRole: row.actor_role ?? 'barber',
    category: row.category,
    action: row.action,
    entityType: row.entity_type ?? null,
    entityId: row.entity_id ?? null,
    serviceId: row.service_id ?? null,
    serviceName: row.service_name ?? null,
    field: row.field ?? null,
    oldValue: row.old_value ?? null,
    newValue: row.new_value ?? null,
    description: row.description ?? '',
    createdAt: iso(row.created_at) ?? new Date().toISOString(),
  };
}

export type HistoryEntry = {
  barberId: string;
  actorUserId: string | null;
  actorRole: 'barber' | 'admin' | 'system';
  category: 'service' | 'price' | 'discount' | 'gallery' | 'profile' | 'availability' | 'schedule' | 'permissions';
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  serviceId?: string | null;
  field?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  description: string;
};

export async function logBarberChange(client: PoolClient, entry: HistoryEntry) {
  await client.query(
    `insert into barber_change_history
       (barber_id, actor_user_id, actor_role, category, action, entity_type, entity_id, service_id, field, old_value, new_value, description)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12)`,
    [
      entry.barberId,
      entry.actorUserId,
      entry.actorRole,
      entry.category,
      entry.action,
      entry.entityType ?? null,
      entry.entityId ?? null,
      entry.serviceId ?? null,
      entry.field ?? null,
      entry.oldValue === undefined ? null : JSON.stringify(entry.oldValue),
      entry.newValue === undefined ? null : JSON.stringify(entry.newValue),
      entry.description,
    ],
  );
}

export async function fetchBarberHistory(
  client: PoolClient,
  barberId: string,
  options: { category?: string | null; limit?: number } = {},
): Promise<BarberChangeHistoryItem[]> {
  const limit = Math.min(300, Math.max(1, options.limit ?? 150));
  const params: unknown[] = [barberId];
  let filter = '';
  if (options.category && options.category !== 'all') {
    params.push(options.category);
    filter = `and h.category = $${params.length}`;
  }
  params.push(limit);
  const res = await client.query(
    `select h.*, u.name as actor_name, u.email as actor_email, b.name as barber_name, s.name as service_name
     from barber_change_history h
     left join users u on u.id = h.actor_user_id
     left join barbers b on b.id = h.barber_id
     left join services s on s.id = h.service_id
     where h.barber_id = $1 ${filter}
     order by h.created_at desc, h.id desc
     limit $${params.length}`,
    params,
  );
  return res.rows.map(mapHistoryRow);
}

// ---------------------------------------------------------------------------
// Solicitações de alteração de jornada
// ---------------------------------------------------------------------------
export function mapScheduleChangeRequest(row: Row): ScheduleChangeRequest {
  return {
    id: row.id,
    barberId: row.barber_id,
    barberName: row.barber_name ?? null,
    changes: (row.changes ?? []) as BarberSchedule[],
    reason: row.reason ?? '',
    status: row.status,
    reviewNote: row.review_note ?? null,
    reviewedAt: iso(row.reviewed_at),
    isDemo: Boolean(row.is_demo),
    createdAt: iso(row.created_at) ?? new Date().toISOString(),
  };
}

export function formatScheduleSummary(days: BarberSchedule[]) {
  return [...days]
    .sort((a, b) => a.weekday - b.weekday)
    .map((d) => {
      if (d.isDayOff || !d.startTime || !d.endTime) return `dia ${d.weekday}: folga`;
      const brk = d.breakStart && d.breakEnd ? ` (intervalo ${d.breakStart}-${d.breakEnd})` : '';
      return `dia ${d.weekday}: ${d.startTime}-${d.endTime}${brk}`;
    })
    .join('; ');
}

export type ScheduleConflict = {
  appointmentId: string;
  code: string;
  startsAt: string;
  endsAt: string;
  serviceName: string;
  weekday: number;
  localStart: string;
  localEnd: string;
};

/** Agendamentos futuros ativos que deixariam de caber na jornada proposta. */
export async function findScheduleConflicts(
  client: PoolClient,
  barberId: string,
  days: BarberSchedule[],
  timezone: string,
): Promise<ScheduleConflict[]> {
  const res = await client.query(
    `select a.id, a.code, a.starts_at, a.ends_at, coalesce(s.name, 'Serviço') as service_name
     from appointments a left join services s on s.id = a.service_id
     where a.barber_id = $1 and a.status in ('scheduled', 'confirmed', 'in_progress') and a.starts_at >= now()
     order by a.starts_at asc limit 500`,
    [barberId],
  );
  const conflicts: ScheduleConflict[] = [];
  for (const row of res.rows) {
    const localStart = timeStrInTz(row.starts_at, timezone);
    const localEnd = timeStrInTz(row.ends_at, timezone);
    const weekday = weekdayOfDateStr(dateStrInTz(row.starts_at, timezone));
    const day = days.find((d) => d.weekday === weekday);
    let fits = false;
    if (day && !day.isDayOff && day.startTime && day.endTime) {
      const insideWindow = localStart >= day.startTime && localEnd <= day.endTime && localEnd > localStart;
      const insideBreak = Boolean(day.breakStart && day.breakEnd && localStart >= day.breakStart && localEnd <= day.breakEnd);
      fits = insideWindow && !insideBreak;
    }
    if (!fits) {
      conflicts.push({
        appointmentId: row.id,
        code: row.code,
        startsAt: new Date(row.starts_at).toISOString(),
        endsAt: new Date(row.ends_at).toISOString(),
        serviceName: row.service_name,
        weekday,
        localStart,
        localEnd,
      });
    }
  }
  return conflicts;
}
