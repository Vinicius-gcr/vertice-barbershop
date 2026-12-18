-- 007_establishments.sql
-- Estrutura multiestabelecimento (preparação para páginas públicas individuais).
--
-- O estabelecimento passa a ser a raiz de identidade, catálogo, equipe, fotos e
-- apresentação. O Vértice, que hoje opera como plataforma única, vira o
-- estabelecimento padrão: os dados de perfil que estavam em settings são
-- copiados para a nova linha e settings passa a guardar apenas as regras
-- operacionais (horários, agendamento, fidelidade), ligada 1:1 ao estabelecimento.
--
-- Nada muda no comportamento público atual: o site continua lendo settings (id = 1)
-- e agora faz join com o estabelecimento vinculado a ela.

-- ---------------------------------------------------------------------------
-- 1. Estabelecimentos
-- ---------------------------------------------------------------------------
create table establishments (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (slug = lower(slug) and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 60),
  -- Identidade
  name text not null check (char_length(btrim(name)) between 2 and 80),
  tagline text not null default '',
  description text not null default '' check (char_length(description) <= 2000),
  logo_url text,
  cover_url text,
  color_primary text not null default '#c47a4a' check (color_primary ~ '^#[0-9a-f]{6}$'),
  color_secondary text not null default '#dda27b' check (color_secondary ~ '^#[0-9a-f]{6}$'),
  color_deep text not null default '#96552f' check (color_deep ~ '^#[0-9a-f]{6}$'),
  -- Endereço
  address_street text not null default '',
  address_number text not null default '',
  address_complement text not null default '',
  address_neighborhood text not null default '',
  address_city text not null default '',
  address_state text not null default '',
  address_postal_code text not null default '',
  -- Contato
  phone text not null default '',
  whatsapp text not null default '',
  email text not null default '',
  instagram text not null default '',
  facebook text not null default '',
  tiktok text not null default '',
  -- Configurações de apresentação (consumidas pela página pública individual na próxima etapa)
  public_page_enabled boolean not null default false,
  show_about boolean not null default true,
  show_services boolean not null default true,
  show_gallery boolean not null default true,
  show_team boolean not null default true,
  show_reviews boolean not null default true,
  show_contact boolean not null default true,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger establishments_updated_at before update on establishments for each row execute function set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Estabelecimento padrão (Vértice) a partir da configuração vigente
-- ---------------------------------------------------------------------------
insert into establishments (
  slug, name, tagline, logo_url,
  address_street, address_number, address_complement, address_neighborhood,
  address_city, address_state, address_postal_code,
  phone, whatsapp, email, instagram, facebook, tiktok,
  public_page_enabled
)
select
  'vertice', business_name, tagline, logo_url,
  address_street, address_number, address_complement, address_neighborhood,
  address_city, address_state, address_postal_code,
  phone, whatsapp, email, instagram, facebook, tiktok,
  true
from settings
where id = 1;

do $$
begin
  if not exists (select 1 from establishments where slug = 'vertice') then
    insert into establishments (slug, name, tagline, public_page_enabled)
    values ('vertice', 'Vértice Barbearia', 'Seu estilo, no ponto exato.', true);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. settings: regras operacionais do estabelecimento (1:1)
-- ---------------------------------------------------------------------------
alter table settings add column establishment_id uuid references establishments(id) on delete cascade;
update settings set establishment_id = (select id from establishments where slug = 'vertice') where establishment_id is null;
alter table settings alter column establishment_id set not null;
alter table settings add constraint settings_establishment_id_key unique (establishment_id);

-- Perfil, endereço e contato agora vivem em establishments.
alter table settings
  drop column business_name,
  drop column tagline,
  drop column logo_url,
  drop column address_street,
  drop column address_number,
  drop column address_complement,
  drop column address_neighborhood,
  drop column address_city,
  drop column address_state,
  drop column address_postal_code,
  drop column phone,
  drop column whatsapp,
  drop column email,
  drop column instagram,
  drop column facebook,
  drop column tiktok;

-- Libera a tabela para mais de uma linha (uma por estabelecimento) sem quebrar
-- as consultas atuais por id = 1.
alter table settings drop constraint settings_id_check;
alter table settings alter column id drop default;
alter table settings alter column id add generated by default as identity;
select setval(pg_get_serial_sequence('settings', 'id'), (select coalesce(max(id), 1) from settings));

-- ---------------------------------------------------------------------------
-- 4. Vínculo dos dados do estabelecimento
-- ---------------------------------------------------------------------------
alter table services add column establishment_id uuid;
update services set establishment_id = (select establishment_id from settings where id = 1);
alter table services alter column establishment_id set not null;
alter table services add constraint services_establishment_id_fkey foreign key (establishment_id) references establishments(id) on delete cascade;
create index services_establishment_idx on services (establishment_id);

alter table barbers add column establishment_id uuid;
update barbers set establishment_id = (select establishment_id from settings where id = 1);
alter table barbers alter column establishment_id set not null;
alter table barbers add constraint barbers_establishment_id_fkey foreign key (establishment_id) references establishments(id) on delete cascade;
create index barbers_establishment_idx on barbers (establishment_id);

alter table gallery_items add column establishment_id uuid;
update gallery_items set establishment_id = (select establishment_id from settings where id = 1);
alter table gallery_items alter column establishment_id set not null;
alter table gallery_items add constraint gallery_items_establishment_id_fkey foreign key (establishment_id) references establishments(id) on delete cascade;
create index gallery_items_establishment_idx on gallery_items (establishment_id);

alter table reviews add column establishment_id uuid;
update reviews set establishment_id = (select establishment_id from settings where id = 1);
alter table reviews alter column establishment_id set not null;
alter table reviews add constraint reviews_establishment_id_fkey foreign key (establishment_id) references establishments(id) on delete cascade;
create index reviews_establishment_idx on reviews (establishment_id);

alter table rewards add column establishment_id uuid;
update rewards set establishment_id = (select establishment_id from settings where id = 1);
alter table rewards alter column establishment_id set not null;
alter table rewards add constraint rewards_establishment_id_fkey foreign key (establishment_id) references establishments(id) on delete cascade;
create index rewards_establishment_idx on rewards (establishment_id);

alter table barber_gallery add column establishment_id uuid;
update barber_gallery bg set establishment_id = b.establishment_id from barbers b where b.id = bg.barber_id;
update barber_gallery set establishment_id = (select establishment_id from settings where id = 1) where establishment_id is null;
alter table barber_gallery alter column establishment_id set not null;
alter table barber_gallery add constraint barber_gallery_establishment_id_fkey foreign key (establishment_id) references establishments(id) on delete cascade;
create index barber_gallery_establishment_idx on barber_gallery (establishment_id);

-- Horário de funcionamento passa a ser por estabelecimento (uma linha por dia da semana).
alter table business_hours add column establishment_id uuid;
update business_hours set establishment_id = (select establishment_id from settings where id = 1);
alter table business_hours alter column establishment_id set not null;
alter table business_hours add constraint business_hours_establishment_id_fkey foreign key (establishment_id) references establishments(id) on delete cascade;
alter table business_hours drop constraint business_hours_pkey;
alter table business_hours add primary key (establishment_id, weekday);

-- ---------------------------------------------------------------------------
-- 5. RLS e privilégios
-- ---------------------------------------------------------------------------
alter table establishments enable row level security;
alter table establishments force row level security;

create policy establishments_public_select on establishments for select to vertice_app
  using (active or app_role() = 'admin');
create policy establishments_admin_all on establishments for all to vertice_app
  using (app_role() = 'admin') with check (app_role() = 'admin');

grant select, update on establishments to vertice_app;
grant usage, select on sequence settings_id_seq to vertice_app;

-- ---------------------------------------------------------------------------
-- 6. barber_create_service: serviço criado pelo profissional nasce no
--    estabelecimento do próprio profissional.
-- ---------------------------------------------------------------------------
create or replace function barber_create_service(
  p_name text,
  p_description text,
  p_category text,
  p_price_cents integer,
  p_duration_min integer,
  p_image_url text default null
) returns table (
  service_id uuid, name text, slug text, description text, price_cents integer,
  duration_min integer, category text, image_url text, active boolean
)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_barber_id uuid := app_barber_id();
  v_establishment_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
  v_desc text := btrim(coalesce(p_description, ''));
  v_cat text := coalesce(nullif(btrim(coalesce(p_category, '')), ''), 'Geral');
  v_image text := nullif(btrim(coalesce(p_image_url, '')), '');
  v_base_slug text;
  v_slug text;
  v_suffix integer := 1;
  v_id uuid;
  v_sort integer;
begin
  if app_role() <> 'barber' or v_barber_id is null then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  if not barber_can(v_barber_id, 'can_edit_services') then
    raise exception 'permission_denied' using errcode = 'P0001';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 90 then
    raise exception 'invalid_data' using errcode = 'P0001';
  end if;
  if char_length(v_desc) > 800 then
    raise exception 'invalid_data' using errcode = 'P0001';
  end if;
  if char_length(v_cat) < 1 or char_length(v_cat) > 60 then
    raise exception 'invalid_data' using errcode = 'P0001';
  end if;
  if p_price_cents is null or p_price_cents < 0 or p_price_cents > 10000000 then
    raise exception 'invalid_data' using errcode = 'P0001';
  end if;
  if p_duration_min is null or p_duration_min < 10 or p_duration_min > 480 then
    raise exception 'invalid_data' using errcode = 'P0001';
  end if;
  if v_image is not null and v_image !~* '^(/|https?://)' then
    raise exception 'invalid_data' using errcode = 'P0001';
  end if;

  select b.establishment_id into v_establishment_id from barbers b where b.id = v_barber_id;
  if v_establishment_id is null then
    raise exception 'invalid_data' using errcode = 'P0001';
  end if;

  v_base_slug := left(trim(both '-' from regexp_replace(
    lower(translate(v_name, 'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÌÍÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN')),
    '[^a-z0-9]+', '-', 'g')), 60);
  if v_base_slug = '' then v_base_slug := 'servico'; end if;
  v_slug := v_base_slug;
  while exists (select 1 from services s where s.slug = v_slug) loop
    v_suffix := v_suffix + 1;
    v_slug := left(v_base_slug, 60 - char_length(v_suffix::text) - 1) || '-' || v_suffix;
  end loop;

  select coalesce(max(s.sort_order), 0) + 1 into v_sort from services s;

  insert into services (establishment_id, name, slug, description, price_cents, duration_min, image_url, category, active, sort_order, created_by_barber_id)
    values (v_establishment_id, v_name, v_slug, v_desc, p_price_cents, p_duration_min, v_image, v_cat, true, v_sort, v_barber_id)
    returning id into v_id;

  insert into barber_services (barber_id, service_id, created_by_barber)
    values (v_barber_id, v_id, true);

  insert into barber_change_history (barber_id, actor_user_id, actor_role, category, action, entity_type, entity_id, service_id, new_value, description)
    values (
      v_barber_id, app_user_id(), 'barber', 'service', 'service.created', 'service', v_id::text, v_id,
      jsonb_build_object('name', v_name, 'description', v_desc, 'category', v_cat, 'priceCents', p_price_cents, 'durationMin', p_duration_min, 'imageUrl', v_image),
      'Serviço criado: ' || v_name
    );

  return query
    select s.id, s.name, s.slug, coalesce(s.description, ''), s.price_cents, s.duration_min, s.category, s.image_url, s.active
    from services s where s.id = v_id;
end;
$$;
