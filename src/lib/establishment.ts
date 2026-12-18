import type { PoolClient } from 'pg';
import { withContext } from './db';
import type { AuthContext, Establishment } from '@/types';

type Row = Record<string, any>;

export const DEFAULT_ESTABLISHMENT_SLUG = 'vertice';

export function mapEstablishment(row: Row): Establishment {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    tagline: row.tagline ?? '',
    description: row.description ?? '',
    logoUrl: row.logo_url ?? null,
    coverUrl: row.cover_url ?? null,
    colorPrimary: row.color_primary,
    colorSecondary: row.color_secondary,
    colorDeep: row.color_deep,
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
    publicPageEnabled: Boolean(row.public_page_enabled),
    showAbout: row.show_about ?? true,
    showServices: row.show_services ?? true,
    showGallery: row.show_gallery ?? true,
    showTeam: row.show_team ?? true,
    showReviews: row.show_reviews ?? true,
    showContact: row.show_contact ?? true,
    active: Boolean(row.active),
  };
}

export async function fetchDefaultEstablishment(client: PoolClient): Promise<Establishment> {
  const result = await client.query(
    `select e.* from establishments e join settings s on s.establishment_id = e.id where s.id = 1`,
  );
  if (!result.rows[0]) throw new Error('Estabelecimento não encontrado.');
  return mapEstablishment(result.rows[0]);
}

export async function fetchEstablishmentBySlug(client: PoolClient, slug: string): Promise<Establishment | null> {
  const result = await client.query('select * from establishments where slug = $1 and active = true limit 1', [slug]);
  return result.rows[0] ? mapEstablishment(result.rows[0]) : null;
}

export async function getEstablishment(
  slug: string = DEFAULT_ESTABLISHMENT_SLUG,
  ctx: AuthContext = { userId: null, role: 'anon' },
): Promise<Establishment | null> {
  return withContext(ctx, (client) => fetchEstablishmentBySlug(client, slug));
}

export async function fetchCurrentEstablishmentId(client: PoolClient): Promise<string> {
  const result = await client.query('select establishment_id from settings where id = 1');
  if (!result.rows[0]) throw new Error('Configurações não encontradas.');
  return result.rows[0].establishment_id as string;
}
