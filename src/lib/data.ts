import type { PoolClient } from 'pg';
import { withContext } from './db';
import { fetchPublicReviewSummary } from './reviews';
import { fetchOfferingsForBarbers } from './barber-management';
import type {
  AuthContext, Barber, BusinessHour, GalleryItem, Review, Service, Settings,
} from '@/types';
import type { PublicReviewSummary } from '@/types/expansion';

type Row = Record<string, any>;

// Perfil/apresentação vem de establishments; regras operacionais continuam em settings.
const SETTINGS_SELECT = `
  select s.*,
    e.slug, e.name as business_name, e.tagline, e.description, e.logo_url, e.cover_url,
    e.color_primary, e.color_secondary, e.color_deep,
    e.address_street, e.address_number, e.address_complement, e.address_neighborhood,
    e.address_city, e.address_state, e.address_postal_code,
    e.phone, e.whatsapp, e.email, e.instagram, e.facebook, e.tiktok,
    e.public_page_enabled, e.show_about, e.show_services, e.show_gallery, e.show_team,
    e.show_reviews, e.show_contact
  from settings s join establishments e on e.id = s.establishment_id
`;

export function mapSettings(row: Row): Settings {
  return {
    establishmentId: row.establishment_id,
    slug: row.slug,
    businessName: row.business_name,
    tagline: row.tagline ?? '',
    description: row.description ?? '',
    logoUrl: row.logo_url ?? null,
    coverUrl: row.cover_url ?? null,
    colorPrimary: row.color_primary,
    colorSecondary: row.color_secondary,
    colorDeep: row.color_deep,
    publicPageEnabled: Boolean(row.public_page_enabled),
    showAbout: row.show_about ?? true,
    showServices: row.show_services ?? true,
    showGallery: row.show_gallery ?? true,
    showTeam: row.show_team ?? true,
    showReviews: row.show_reviews ?? true,
    showContact: row.show_contact ?? true,
    addressStreet: row.address_street ?? '',
    addressNumber: row.address_number ?? '',
    addressComplement: row.address_complement ?? '',
    addressNeighborhood: row.address_neighborhood ?? '',
    addressCity: row.address_city ?? '',
    addressState: row.address_state ?? '',
    addressPostalCode: row.address_postal_code ?? '',
    phone: row.phone ?? '',
    whatsapp: row.whatsapp ?? '',
    email: row.email ?? '',
    instagram: row.instagram ?? '',
    facebook: row.facebook ?? '',
    tiktok: row.tiktok ?? '',
    timezone: row.timezone || 'America/Sao_Paulo',
    cancellationHours: row.cancellation_hours,
    rescheduleHours: row.reschedule_hours,
    minLeadMinutes: row.min_lead_minutes,
    slotIntervalMin: row.slot_interval_min,
    maxAdvanceDays: row.max_advance_days,
    autoConfirm: row.auto_confirm,
    demoMode: row.demo_mode,
    loyaltyEnabled: row.loyalty_enabled ?? true,
    loyaltyPointsPerReal: Number(row.loyalty_points_per_real ?? 1),
    loyaltyExpiryDays: row.loyalty_expiry_days ?? 365,
    tierSilverMinCents: row.tier_silver_min_cents ?? 100000,
    tierGoldMinCents: row.tier_gold_min_cents ?? 300000,
    tierBronzeBenefits: row.tier_bronze_benefits ?? '',
    tierSilverBenefits: row.tier_silver_benefits ?? '',
    tierGoldBenefits: row.tier_gold_benefits ?? '',
    defaultCommissionPercent: Number(row.default_commission_percent ?? 40),
  };
}

export function mapService(row: Row): Service {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description ?? '',
    category: row.category ?? 'Geral',
    priceCents: row.price_cents,
    durationMin: row.duration_min,
    imageUrl: row.image_url,
    active: row.active,
    sortOrder: row.sort_order,
    isDemo: row.is_demo,
  };
}

export function mapBarber(row: Row, serviceIds: string[] = []): Barber {
  return {
    id: row.id,
    userId: row.user_id ?? null,
    name: row.name,
    slug: row.slug,
    bio: row.bio ?? '',
    experience: row.experience ?? '',
    photoUrl: row.photo_url,
    specialties: row.specialties ?? [],
    instagram: row.instagram,
    facebook: row.facebook ?? null,
    tiktok: row.tiktok ?? null,
    website: row.website ?? null,
    active: row.active,
    sortOrder: row.sort_order,
    isDemo: row.is_demo,
    serviceIds,
  };
}

export function mapBusinessHour(row: Row): BusinessHour {
  const trimTime = (value: string | null) => (value ? value.slice(0, 5) : null);
  return {
    weekday: row.weekday,
    closed: row.closed,
    openTime: trimTime(row.open_time),
    closeTime: trimTime(row.close_time),
    breakStart: trimTime(row.break_start),
    breakEnd: trimTime(row.break_end),
  };
}

export function mapReview(row: Row): Review {
  return {
    id: row.id,
    clientName: row.client_name,
    rating: row.rating,
    comment: row.comment,
    serviceId: row.service_id ?? null,
    serviceName: row.service_name ?? null,
    approved: row.approved,
    featured: row.featured,
    isDemo: row.is_demo,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export function mapGalleryItem(row: Row): GalleryItem {
  return {
    id: row.id,
    imageUrl: row.image_url,
    title: row.title,
    caption: row.caption ?? '',
    sortOrder: row.sort_order,
    active: row.active,
    isDemo: row.is_demo,
  };
}

export async function fetchSettings(client: PoolClient): Promise<Settings> {
  const result = await client.query(`${SETTINGS_SELECT} where s.id = 1`);
  if (!result.rows[0]) throw new Error('Configurações não encontradas.');
  return mapSettings(result.rows[0]);
}

export async function fetchSettingsBySlug(client: PoolClient, slug: string): Promise<Settings | null> {
  const result = await client.query(`${SETTINGS_SELECT} where e.slug = $1 and e.active = true limit 1`, [slug]);
  return result.rows[0] ? mapSettings(result.rows[0]) : null;
}

export async function getSettings(ctx: AuthContext = { userId: null, role: 'anon' }): Promise<Settings> {
  return withContext(ctx, fetchSettings);
}

export async function fetchBusinessHours(client: PoolClient, establishmentId: string): Promise<BusinessHour[]> {
  const result = await client.query(
    'select * from business_hours where establishment_id = $1 order by weekday',
    [establishmentId],
  );
  return result.rows.map(mapBusinessHour);
}

async function fetchServices(client: PoolClient, includeInactive: boolean, establishmentId: string) {
  const result = await client.query(
    `select * from services where establishment_id = $1 ${includeInactive ? '' : 'and active = true'} order by sort_order asc, name asc`,
    [establishmentId],
  );
  return result.rows.map(mapService);
}

async function fetchBarbers(client: PoolClient, includeInactive: boolean, establishmentId: string) {
  const barberRows = await client.query(
    `select * from barbers where establishment_id = $1 ${includeInactive ? '' : 'and active = true'} order by sort_order asc, name asc`,
    [establishmentId],
  );
  const ids = barberRows.rows.map((row) => row.id as string);
  const offers = await fetchOfferingsForBarbers(client, ids);
  return barberRows.rows.map((row) => {
    const list = offers.get(row.id) ?? [];
    return { ...mapBarber(row, list.map((offer) => offer.serviceId)), offers: list };
  });
}

export async function getBarberPublicProfileBySlug(slug: string, establishmentSlug?: string) {
  return withContext({ userId: null, role: 'anon' }, async (client) => {
    const res = establishmentSlug
      ? await client.query(
        `select b.* from barbers b join establishments e on e.id = b.establishment_id
         where b.slug = $1 and b.active = true and e.slug = $2 and e.active = true limit 1`,
        [slug, establishmentSlug],
      )
      : await client.query('select * from barbers where slug = $1 and active = true limit 1', [slug]);
    const row = res.rows[0];
    if (!row) return null;
    const [offersMap, galleryRes, ratingRes, scheduleRes] = await Promise.all([
      fetchOfferingsForBarbers(client, [row.id]),
      client.query(
        `select * from barber_gallery
         where barber_id = $1 and visible = true
         order by is_profile_photo desc, featured desc, sort_order asc, created_at desc`,
        [row.id],
      ),
      client.query<{ barber_id: string; avg_rating: string; avg_barber_rating: string; total: string }>('select * from public_barber_ratings()'),
      client.query('select * from barber_schedules where barber_id = $1 order by weekday asc', [row.id]),
    ]);
    const ratingRow = ratingRes.rows.find((r) => r.barber_id === row.id);
    return {
      barber: {
        id: row.id as string,
        name: row.name as string,
        slug: row.slug as string,
        bio: (row.bio ?? '') as string,
        experience: (row.experience ?? '') as string,
        photoUrl: (row.photo_url ?? null) as string | null,
        specialties: (row.specialties ?? []) as string[],
        instagram: (row.instagram ?? null) as string | null,
        facebook: (row.facebook ?? null) as string | null,
        tiktok: (row.tiktok ?? null) as string | null,
        website: (row.website ?? null) as string | null,
        active: Boolean(row.active),
      },
      offers: offersMap.get(row.id) ?? [],
      gallery: galleryRes.rows.map((g) => ({
        id: g.id as string,
        imageUrl: g.image_url as string,
        description: (g.description ?? '') as string,
        category: (g.category ?? 'Geral') as string,
        featured: Boolean(g.featured),
        isProfilePhoto: Boolean(g.is_profile_photo),
      })),
      rating: {
        avgRating: Number(ratingRow?.avg_rating ?? 0),
        avgBarberRating: Number(ratingRow?.avg_barber_rating ?? 0),
        total: Number(ratingRow?.total ?? 0),
      },
      schedule: scheduleRes.rows.map((s) => ({
        weekday: s.weekday as number,
        isDayOff: Boolean(s.is_day_off),
        startTime: s.start_time ? String(s.start_time).slice(0, 5) : null,
        endTime: s.end_time ? String(s.end_time).slice(0, 5) : null,
        breakStart: s.break_start ? String(s.break_start).slice(0, 5) : null,
        breakEnd: s.break_end ? String(s.break_end).slice(0, 5) : null,
      })),
    };
  });
}

export type PublicSiteData = {
  settings: Settings;
  services: Service[];
  barbers: Barber[];
  reviews: Review[];
  gallery: GalleryItem[];
  hours: BusinessHour[];
  reviewSummary: PublicReviewSummary;
};

async function resolveSettings(client: PoolClient, establishmentSlug?: string): Promise<Settings> {
  if (!establishmentSlug) return fetchSettings(client);
  const settings = await fetchSettingsBySlug(client, establishmentSlug);
  if (!settings) throw new Error('Estabelecimento não encontrado.');
  return settings;
}

// O slug é o gancho para a futura página pública individual; sem ele, resolve o
// estabelecimento padrão da plataforma (settings.id = 1).
export async function getSiteData(establishmentSlug?: string): Promise<PublicSiteData> {
  return withContext({ userId: null, role: 'anon' }, async (client) => {
    const settings = await resolveSettings(client, establishmentSlug);
    const establishmentId = settings.establishmentId;
    const services = await fetchServices(client, false, establishmentId);
    const barbers = await fetchBarbers(client, false, establishmentId);
    const [reviewRows, galleryRows, hours, reviewSummary] = await Promise.all([
      client.query(
        `select r.*, s.name as service_name from reviews r left join services s on s.id = r.service_id
         where r.approved = true and r.establishment_id = $1 order by r.featured desc, r.created_at desc limit 24`,
        [establishmentId],
      ),
      client.query(
        'select * from gallery_items where active = true and establishment_id = $1 order by sort_order asc, created_at asc',
        [establishmentId],
      ),
      fetchBusinessHours(client, establishmentId),
      fetchPublicReviewSummary(client, 9),
    ]);
    return {
      settings,
      services,
      barbers,
      reviews: reviewRows.rows.map(mapReview),
      gallery: galleryRows.rows.map(mapGalleryItem),
      hours,
      reviewSummary,
    };
  });
}

export async function getBookingData(
  establishmentSlug?: string,
): Promise<{ settings: Settings; services: Service[]; barbers: Barber[]; hours: BusinessHour[] }> {
  return withContext({ userId: null, role: 'anon' }, async (client) => {
    const settings = await resolveSettings(client, establishmentSlug);
    const services = await fetchServices(client, false, settings.establishmentId);
    const barbers = await fetchBarbers(client, false, settings.establishmentId);
    const hours = await fetchBusinessHours(client, settings.establishmentId);
    return { settings, services, barbers, hours };
  });
}
