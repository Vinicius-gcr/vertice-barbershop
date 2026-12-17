-- ===========================================================================
-- 003: Módulo de Gerenciamento Personalizado do Barbeiro
--   - Serviços personalizados por profissional (overrides, disponibilidade,
--     visibilidade, preço, duração, promoções)
--   - Permissões individuais definidas pelo administrador
--   - Galeria própria do profissional
--   - Campos extras do perfil público + bloqueio de nome
--   - Histórico de alterações (append-only)
--   - Solicitações de alteração de jornada de trabalho
--   - Guardas de coluna/permuta em triggers + RPCs SECURITY DEFINER
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. services: categoria e autoria
-- ---------------------------------------------------------------------------
alter table services
  add column if not exists category text not null default 'Geral',
  add column if not exists created_by_barber_id uuid references barbers(id) on delete set null;

alter table services drop constraint if exists services_category_check;
alter table services add constraint services_category_check check (char_length(category) between 1 and 60);

create index if not exists services_category_idx on services (category);
create index if not exists services_created_by_idx on services (created_by_barber_id);

-- ---------------------------------------------------------------------------
-- 2. barbers: perfil profissional ampliado + trava de nome
-- ---------------------------------------------------------------------------
alter table barbers
  add column if not exists experience text not null default '',
  add column if not exists facebook text,
  add column if not exists tiktok text,
  add column if not exists website text,
  add column if not exists name_locked boolean not null default false;

alter table barbers drop constraint if exists barbers_experience_check;
alter table barbers add constraint barbers_experience_check check (char_length(experience) <= 2000);

alter table barbers drop constraint if exists barbers_social_links_check;
alter table barbers add constraint barbers_social_links_check check (
  (facebook is null or char_length(facebook) <= 160)
  and (tiktok is null or char_length(tiktok) <= 160)
  and (website is null or char_length(website) <= 200)
);

-- ---------------------------------------------------------------------------
-- 3. barber_permissions: controle administrativo individual
-- ---------------------------------------------------------------------------
create table if not exists barber_permissions (
  barber_id uuid primary key references barbers(id) on delete cascade,
  can_edit_services boolean not null default true,
  can_edit_prices boolean not null default true,
  can_create_discounts boolean not null default true,
  can_add_photos boolean not null default true,
  can_edit_public_profile boolean not null default true,
  can_manage_gallery boolean not null default true,
  can_manage_availability boolean not null default true,
  updated_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists barber_permissions_updated_at on barber_permissions;
create trigger barber_permissions_updated_at before update on barber_permissions for each row execute function set_updated_at();

-- Sem linha = todas as permissões liberadas (comportamento padrão).
create or replace function barber_can(p_barber_id uuid, p_permission text)
returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select case p_permission
        when 'can_edit_services' then can_edit_services
        when 'can_edit_prices' then can_edit_prices
        when 'can_create_discounts' then can_create_discounts
        when 'can_add_photos' then can_add_photos
        when 'can_edit_public_profile' then can_edit_public_profile
        when 'can_manage_gallery' then can_manage_gallery
        when 'can_manage_availability' then can_manage_availability
        else null end
     from barber_permissions where barber_id = p_barber_id),
    p_permission in (
      'can_edit_services', 'can_edit_prices', 'can_create_discounts', 'can_add_photos',
      'can_edit_public_profile', 'can_manage_gallery', 'can_manage_availability'
    )
  )
$$;

-- ---------------------------------------------------------------------------
-- 4. barber_services: oferta personalizada por profissional
-- ---------------------------------------------------------------------------
alter table barber_services
  add column if not exists offer_name text,
  add column if not exists offer_description text,
  add column if not exists offer_category text,
  add column if not exists offer_image_url text,
  add column if not exists price_cents integer,
  add column if not exists duration_min integer,
  add column if not exists visible boolean not null default true,
  add column if not exists active boolean not null default true,
  add column if not exists promo_enabled boolean not null default false,
  add column if not exists promo_type text,
  add column if not exists promo_value integer,
  add column if not exists promo_starts_at timestamptz,
  add column if not exists promo_ends_at timestamptz,
  add column if not exists created_by_barber boolean not null default false,
  add column if not exists updated_at timestamptz not null default now();

alter table barber_services drop constraint if exists barber_services_offer_check;
alter table barber_services add constraint barber_services_offer_check check (
  (offer_name is null or char_length(offer_name) between 2 and 90)
  and (offer_description is null or char_length(offer_description) <= 800)
  and (offer_category is null or char_length(offer_category) between 1 and 60)
  and (offer_image_url is null or offer_image_url ~* '^(/|https?://)')
  and (price_cents is null or (price_cents >= 0 and price_cents <= 10000000))
  and (duration_min is null or (duration_min >= 10 and duration_min <= 480))
  and (promo_type is null or promo_type in ('percent', 'fixed', 'price'))
  and (promo_value is null or (promo_value >= 0 and promo_value <= 10000000))
  and (promo_ends_at is null or promo_starts_at is null or promo_ends_at > promo_starts_at)
  and (not promo_enabled or (promo_type is not null and promo_value is not null))
);

create index if not exists barber_services_service_idx on barber_services (service_id);

-- Cálculo de preço promocional (função pura)
create or replace function barber_discount_price(p_base integer, p_type text, p_value integer)
returns integer
language sql immutable as $$
  select greatest(case p_type
    when 'percent' then round(p_base * (100 - least(greatest(p_value, 0), 100)) / 100.0)::integer
    when 'fixed' then p_base - p_value
    when 'price' then p_value
    else p_base
  end, 0)
$$;

create or replace function barber_promo_active(
  p_enabled boolean, p_type text, p_value integer, p_starts_at timestamptz, p_ends_at timestamptz, p_at timestamptz
) returns boolean
language sql immutable as $$
  select coalesce(p_enabled, false)
     and p_type in ('percent', 'fixed', 'price')
     and p_value is not null
     and (p_starts_at is null or p_starts_at <= p_at)
     and (p_ends_at is null or p_ends_at > p_at)
$$;

create or replace function barber_effective_price(
  p_base integer, p_enabled boolean, p_type text, p_value integer, p_starts_at timestamptz, p_ends_at timestamptz, p_at timestamptz
) returns integer
language sql immutable as $$
  select case
    when barber_promo_active(p_enabled, p_type, p_value, p_starts_at, p_ends_at, p_at)
      then barber_discount_price(p_base, p_type, p_value)
    else p_base
  end
$$;

create or replace function barber_service_price(p_barber_id uuid, p_service_id uuid, p_at timestamptz default now())
returns table (
  base_price_cents integer,
  effective_price_cents integer,
  promo_applied boolean,
  promo_type text,
  promo_value integer,
  promo_price_cents integer,
  promo_starts_at timestamptz,
  promo_ends_at timestamptz
)
language sql stable security definer set search_path = public, pg_temp as $$
  select
    coalesce(bs.price_cents, s.price_cents),
    barber_effective_price(coalesce(bs.price_cents, s.price_cents), bs.promo_enabled, bs.promo_type, bs.promo_value, bs.promo_starts_at, bs.promo_ends_at, p_at),
    barber_promo_active(bs.promo_enabled, bs.promo_type, bs.promo_value, bs.promo_starts_at, bs.promo_ends_at, p_at),
    bs.promo_type,
    bs.promo_value,
    case when bs.promo_enabled and bs.promo_type is not null and bs.promo_value is not null
      then barber_discount_price(coalesce(bs.price_cents, s.price_cents), bs.promo_type, bs.promo_value)
      else null end,
    bs.promo_starts_at,
    bs.promo_ends_at
  from barber_services bs
  join services s on s.id = bs.service_id
  where bs.barber_id = p_barber_id and bs.service_id = p_service_id
$$;

-- ---------------------------------------------------------------------------
-- 5. Trigger: barbeiro só altera colunas de apresentação do próprio cadastro
-- ---------------------------------------------------------------------------
create or replace function barbers_self_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_role text := coalesce(nullif(current_setting('app.user_role', true), ''), '');
  v_profile_changed boolean;
  v_photo_changed boolean;
begin
  if v_role <> 'barber' then
    return new;
  end if;

  if new.user_id is distinct from old.user_id
     or new.slug is distinct from old.slug
     or new.active is distinct from old.active
     or new.sort_order is distinct from old.sort_order
     or new.is_demo is distinct from old.is_demo
     or new.commission_percent is distinct from old.commission_percent
     or new.name_locked is distinct from old.name_locked
     or new.created_at is distinct from old.created_at then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;

  if new.name is distinct from old.name and old.name_locked then
    raise exception 'name_locked' using errcode = 'P0001';
  end if;

  v_photo_changed := new.photo_url is distinct from old.photo_url;
  v_profile_changed := new.name is distinct from old.name
    or new.bio is distinct from old.bio
    or new.specialties is distinct from old.specialties
    or new.instagram is distinct from old.instagram
    or new.facebook is distinct from old.facebook
    or new.tiktok is distinct from old.tiktok
    or new.website is distinct from old.website
    or new.experience is distinct from old.experience;

  if v_profile_changed and not barber_can(old.id, 'can_edit_public_profile') then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  if v_photo_changed and not (barber_can(old.id, 'can_edit_public_profile') or barber_can(old.id, 'can_manage_gallery')) then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists barbers_self_guard on barbers;
create trigger barbers_self_guard before update on barbers for each row execute function barbers_self_guard();

-- ---------------------------------------------------------------------------
-- 6. Trigger: guarda de colunas/permutas em barber_services
-- ---------------------------------------------------------------------------
create or replace function barber_services_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_role text := coalesce(nullif(current_setting('app.user_role', true), ''), '');
  v_base integer;
  v_promo_touched boolean := false;
  v_validate boolean := false;
  v_enabling boolean := false;
begin
  if v_role = '' or v_role = 'admin' then
    if tg_op = 'DELETE' then return old; end if;
    if tg_op = 'UPDATE' then new.updated_at := now(); end if;
    return new;
  end if;

  if v_role <> 'barber' then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;

  if tg_op = 'INSERT' then
    if new.barber_id is distinct from app_barber_id() then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    if not barber_can(new.barber_id, 'can_edit_services') then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    if new.price_cents is not null and not barber_can(new.barber_id, 'can_edit_prices') then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    if (new.promo_enabled or new.promo_type is not null or new.promo_value is not null
        or new.promo_starts_at is not null or new.promo_ends_at is not null)
       and not barber_can(new.barber_id, 'can_create_discounts') then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    new.created_by_barber := true;
    new.updated_at := now();
    v_validate := true;
    v_enabling := new.promo_enabled;

  elsif tg_op = 'UPDATE' then
    if old.barber_id is distinct from app_barber_id()
       or new.barber_id is distinct from old.barber_id
       or new.service_id is distinct from old.service_id then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    if new.created_by_barber is distinct from old.created_by_barber then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;

    v_promo_touched := new.promo_enabled is distinct from old.promo_enabled
      or new.promo_type is distinct from old.promo_type
      or new.promo_value is distinct from old.promo_value
      or new.promo_starts_at is distinct from old.promo_starts_at
      or new.promo_ends_at is distinct from old.promo_ends_at;

    if new.price_cents is distinct from old.price_cents and not barber_can(old.barber_id, 'can_edit_prices') then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    if v_promo_touched and not barber_can(old.barber_id, 'can_create_discounts') then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    if (new.offer_name is distinct from old.offer_name
        or new.offer_description is distinct from old.offer_description
        or new.offer_category is distinct from old.offer_category
        or new.offer_image_url is distinct from old.offer_image_url
        or new.duration_min is distinct from old.duration_min
        or new.visible is distinct from old.visible
        or new.active is distinct from old.active)
       and not barber_can(old.barber_id, 'can_edit_services') then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;

    new.updated_at := now();
    v_validate := v_promo_touched or new.price_cents is distinct from old.price_cents;
    v_enabling := new.promo_enabled and (not old.promo_enabled
      or new.promo_ends_at is distinct from old.promo_ends_at
      or new.promo_starts_at is distinct from old.promo_starts_at);

  else -- DELETE
    if old.barber_id is distinct from app_barber_id() then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    if not barber_can(old.barber_id, 'can_edit_services') then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    return old;
  end if;

  if v_validate then
    select coalesce(new.price_cents, s.price_cents) into v_base from services s where s.id = new.service_id;
    if v_base is null then
      raise exception 'service_unavailable' using errcode = 'P0002';
    end if;

    if new.promo_type is not null and new.promo_type not in ('percent', 'fixed', 'price') then
      raise exception 'invalid_promo' using errcode = 'P0001';
    end if;

    if new.promo_enabled then
      if new.promo_type is null or new.promo_value is null then
        raise exception 'invalid_promo' using errcode = 'P0001';
      end if;
      if new.promo_type = 'percent' and (new.promo_value < 1 or new.promo_value > 100) then
        raise exception 'invalid_promo' using errcode = 'P0001';
      end if;
      if new.promo_type = 'fixed' and (new.promo_value < 1 or new.promo_value >= v_base) then
        raise exception 'invalid_promo' using errcode = 'P0001';
      end if;
      if new.promo_type = 'price' and (new.promo_value < 0 or new.promo_value >= v_base) then
        raise exception 'invalid_promo' using errcode = 'P0001';
      end if;
      if new.promo_starts_at is not null and new.promo_ends_at is not null and new.promo_ends_at <= new.promo_starts_at then
        raise exception 'invalid_promo_dates' using errcode = 'P0001';
      end if;
      if v_enabling and new.promo_ends_at is not null and new.promo_ends_at <= now() then
        raise exception 'invalid_promo_dates' using errcode = 'P0001';
      end if;
    elsif new.promo_starts_at is not null and new.promo_ends_at is not null and new.promo_ends_at <= new.promo_starts_at then
      raise exception 'invalid_promo_dates' using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists barber_services_guard on barber_services;
create trigger barber_services_guard before insert or update or delete on barber_services for each row execute function barber_services_guard();

-- ---------------------------------------------------------------------------
-- 7. appointments: barbeiro não altera valores/escopo do agendamento
-- ---------------------------------------------------------------------------
create or replace function appointments_barber_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_role text := coalesce(nullif(current_setting('app.user_role', true), ''), '');
begin
  if v_role <> 'barber' then
    return new;
  end if;
  if new.price_cents is distinct from old.price_cents
     or new.duration_min is distinct from old.duration_min
     or new.service_id is distinct from old.service_id
     or new.barber_id is distinct from old.barber_id
     or new.client_id is distinct from old.client_id
     or new.code is distinct from old.code
     or new.source is distinct from old.source
     or new.created_by is distinct from old.created_by
     or new.starts_at is distinct from old.starts_at
     or new.notes is distinct from old.notes
     or new.internal_notes is distinct from old.internal_notes
     or new.is_demo is distinct from old.is_demo
     or new.reschedule_count is distinct from old.reschedule_count
     or new.created_at is distinct from old.created_at then
    raise exception 'appointment_immutable' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists appointments_barber_guard on appointments;
create trigger appointments_barber_guard before update on appointments for each row execute function appointments_barber_guard();

-- ---------------------------------------------------------------------------
-- 8. Galeria própria do profissional
-- ---------------------------------------------------------------------------
create table if not exists barber_gallery (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid not null references barbers(id) on delete cascade,
  image_url text not null check (image_url ~* '^(/|https?://)'),
  description text not null default '' check (char_length(description) <= 300),
  category text not null default 'Geral' check (char_length(category) between 1 and 60),
  featured boolean not null default false,
  visible boolean not null default true,
  is_profile_photo boolean not null default false,
  sort_order integer not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists barber_gallery_barber_idx on barber_gallery (barber_id, sort_order, created_at);
create unique index if not exists barber_gallery_profile_photo_idx on barber_gallery (barber_id) where is_profile_photo;

create or replace function barber_gallery_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_role text := coalesce(nullif(current_setting('app.user_role', true), ''), '');
  v_barber_id uuid := app_barber_id();
begin
  if v_role = '' or v_role = 'admin' then
    if tg_op = 'DELETE' then return old; end if;
    if tg_op = 'UPDATE' then new.updated_at := now(); end if;
    return new;
  end if;

  if v_role <> 'barber' then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;

  if tg_op = 'INSERT' then
    if new.barber_id is distinct from v_barber_id then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    if not barber_can(v_barber_id, 'can_add_photos') then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    if (select count(*) from barber_gallery g where g.barber_id = v_barber_id) >= 24 then
      raise exception 'gallery_limit_reached' using errcode = 'P0001';
    end if;
    new.is_demo := false;
    new.updated_at := now();
    return new;
  elsif tg_op = 'UPDATE' then
    if old.barber_id is distinct from v_barber_id or new.barber_id is distinct from old.barber_id then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    if not barber_can(v_barber_id, 'can_manage_gallery') then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    new.is_demo := old.is_demo;
    new.updated_at := now();
    return new;
  else
    if old.barber_id is distinct from v_barber_id then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    if not barber_can(v_barber_id, 'can_manage_gallery') then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    return old;
  end if;
end;
$$;

drop trigger if exists barber_gallery_guard on barber_gallery;
create trigger barber_gallery_guard before insert or update or delete on barber_gallery for each row execute function barber_gallery_guard();

-- ---------------------------------------------------------------------------
-- 9. Histórico de alterações do profissional (append-only)
-- ---------------------------------------------------------------------------
create table if not exists barber_change_history (
  id bigserial primary key,
  barber_id uuid not null references barbers(id) on delete cascade,
  actor_user_id uuid references users(id) on delete set null,
  actor_role text not null default 'barber',
  category text not null,
  action text not null,
  entity_type text,
  entity_id text,
  service_id uuid references services(id) on delete set null,
  field text,
  old_value jsonb,
  new_value jsonb,
  description text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists barber_change_history_barber_idx on barber_change_history (barber_id, created_at desc);
create index if not exists barber_change_history_category_idx on barber_change_history (barber_id, category);

-- ---------------------------------------------------------------------------
-- 10. Solicitações de alteração de jornada de trabalho
-- ---------------------------------------------------------------------------
create table if not exists schedule_change_requests (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid not null references barbers(id) on delete cascade,
  changes jsonb not null check (jsonb_typeof(changes) = 'array' and jsonb_array_length(changes) between 1 and 7),
  reason text not null default '' check (char_length(reason) <= 500),
  status request_status not null default 'pending',
  reviewed_by uuid references users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists schedule_change_requests_barber_idx on schedule_change_requests (barber_id, created_at desc);
create index if not exists schedule_change_requests_status_idx on schedule_change_requests (status, created_at desc);

drop trigger if exists schedule_change_requests_updated_at on schedule_change_requests;
create trigger schedule_change_requests_updated_at before update on schedule_change_requests for each row execute function set_updated_at();

create or replace function schedule_change_requests_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_role text := coalesce(nullif(current_setting('app.user_role', true), ''), '');
  v_barber_id uuid := app_barber_id();
begin
  if v_role = '' or v_role = 'admin' then
    return new;
  end if;
  if v_role <> 'barber' then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;

  if tg_op = 'INSERT' then
    if new.barber_id is distinct from v_barber_id then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    if not barber_can(v_barber_id, 'can_manage_availability') then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    if new.status <> 'pending' or new.reviewed_by is not null or new.reviewed_at is not null or new.review_note is not null then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    new.is_demo := false;
    return new;
  elsif tg_op = 'UPDATE' then
    if old.barber_id is distinct from v_barber_id
       or new.barber_id is distinct from old.barber_id
       or new.changes is distinct from old.changes
       or new.reason is distinct from old.reason then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    if old.status <> 'pending' or new.status <> 'cancelled' then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    if new.reviewed_by is not null or new.reviewed_at is not null or new.review_note is not null then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
    return new;
  end if;
  raise exception 'forbidden' using errcode = 'P0001';
end;
$$;

drop trigger if exists schedule_change_requests_guard on schedule_change_requests;
create trigger schedule_change_requests_guard before insert or update on schedule_change_requests for each row execute function schedule_change_requests_guard();

-- ---------------------------------------------------------------------------
-- 11. RLS das novas tabelas
-- ---------------------------------------------------------------------------
alter table barber_permissions enable row level security;
alter table barber_permissions force row level security;
alter table barber_gallery enable row level security;
alter table barber_gallery force row level security;
alter table barber_change_history enable row level security;
alter table barber_change_history force row level security;
alter table schedule_change_requests enable row level security;
alter table schedule_change_requests force row level security;

-- barber_permissions: barbeiro lê as próprias; somente admin altera
drop policy if exists barber_permissions_barber_select on barber_permissions;
create policy barber_permissions_barber_select on barber_permissions for select to vertice_app
  using (barber_id = app_barber_id());
drop policy if exists barber_permissions_admin_all on barber_permissions;
create policy barber_permissions_admin_all on barber_permissions for all to vertice_app
  using (app_role() = 'admin') with check (app_role() = 'admin');

-- barber_services: barbeiro gerencia apenas os próprios vínculos
drop policy if exists barber_services_self_insert on barber_services;
create policy barber_services_self_insert on barber_services for insert to vertice_app
  with check (barber_id = app_barber_id());
drop policy if exists barber_services_self_update on barber_services;
create policy barber_services_self_update on barber_services for update to vertice_app
  using (barber_id = app_barber_id()) with check (barber_id = app_barber_id());
drop policy if exists barber_services_self_delete on barber_services;
create policy barber_services_self_delete on barber_services for delete to vertice_app
  using (barber_id = app_barber_id());

-- barber_gallery
drop policy if exists barber_gallery_public_select on barber_gallery;
create policy barber_gallery_public_select on barber_gallery for select to vertice_app
  using (visible = true and exists (select 1 from barbers b where b.id = barber_gallery.barber_id and b.active));
drop policy if exists barber_gallery_self_all on barber_gallery;
create policy barber_gallery_self_all on barber_gallery for all to vertice_app
  using (barber_id = app_barber_id()) with check (barber_id = app_barber_id());
drop policy if exists barber_gallery_admin_all on barber_gallery;
create policy barber_gallery_admin_all on barber_gallery for all to vertice_app
  using (app_role() = 'admin') with check (app_role() = 'admin');

-- barber_change_history: append-only; barbeiro vê o próprio, admin vê todos
drop policy if exists barber_change_history_barber_select on barber_change_history;
create policy barber_change_history_barber_select on barber_change_history for select to vertice_app
  using (barber_id = app_barber_id());
drop policy if exists barber_change_history_admin_select on barber_change_history;
create policy barber_change_history_admin_select on barber_change_history for select to vertice_app
  using (app_role() = 'admin');
drop policy if exists barber_change_history_insert on barber_change_history;
create policy barber_change_history_insert on barber_change_history for insert to vertice_app
  with check (app_role() = 'admin' or (app_role() = 'barber' and barber_id = app_barber_id()));

-- schedule_change_requests: espelha availability_requests
drop policy if exists schedule_change_requests_barber_select on schedule_change_requests;
create policy schedule_change_requests_barber_select on schedule_change_requests for select to vertice_app
  using (barber_id = app_barber_id());
drop policy if exists schedule_change_requests_barber_insert on schedule_change_requests;
create policy schedule_change_requests_barber_insert on schedule_change_requests for insert to vertice_app
  with check (app_role() = 'barber' and barber_id = app_barber_id() and status = 'pending');
drop policy if exists schedule_change_requests_barber_update on schedule_change_requests;
create policy schedule_change_requests_barber_update on schedule_change_requests for update to vertice_app
  using (app_role() = 'barber' and barber_id = app_barber_id() and status = 'pending')
  with check (app_role() = 'barber' and barber_id = app_barber_id());
drop policy if exists schedule_change_requests_admin_all on schedule_change_requests;
create policy schedule_change_requests_admin_all on schedule_change_requests for all to vertice_app
  using (app_role() = 'admin') with check (app_role() = 'admin');

-- ---------------------------------------------------------------------------
-- 12. Privilégios das novas tabelas
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on barber_permissions, barber_gallery, schedule_change_requests to vertice_app;
grant select, insert on barber_change_history to vertice_app;
grant usage, select on sequence barber_change_history_id_seq to vertice_app;

-- ---------------------------------------------------------------------------
-- 13. RPCs SECURITY DEFINER para criação/exclusão de serviço pelo barbeiro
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

  v_base_slug := left(trim(both '-' from regexp_replace(
    lower(translate(v_name, 'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN')),
    '[^a-z0-9]+', '-', 'g')), 60);
  if v_base_slug = '' then v_base_slug := 'servico'; end if;
  v_slug := v_base_slug;
  while exists (select 1 from services s where s.slug = v_slug) loop
    v_suffix := v_suffix + 1;
    v_slug := left(v_base_slug, 60 - char_length(v_suffix::text) - 1) || '-' || v_suffix;
  end loop;

  select coalesce(max(s.sort_order), 0) + 1 into v_sort from services s;

  insert into services (name, slug, description, price_cents, duration_min, image_url, category, active, sort_order, created_by_barber_id)
    values (v_name, v_slug, v_desc, p_price_cents, p_duration_min, v_image, v_cat, true, v_sort, v_barber_id)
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

create or replace function barber_delete_service(p_service_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_barber_id uuid := app_barber_id();
  v_service services%rowtype;
  v_link barber_services%rowtype;
begin
  if app_role() <> 'barber' or v_barber_id is null then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  if not barber_can(v_barber_id, 'can_edit_services') then
    raise exception 'permission_denied' using errcode = 'P0001';
  end if;

  select * into v_service from services s where s.id = p_service_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  select * into v_link from barber_services bs where bs.barber_id = v_barber_id and bs.service_id = p_service_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from appointments a
    where a.barber_id = v_barber_id and a.service_id = p_service_id
      and a.status in ('scheduled', 'confirmed', 'in_progress') and a.starts_at >= now()
  ) then
    raise exception 'service_has_appointments' using errcode = 'P0001';
  end if;

  delete from barber_services bs where bs.barber_id = v_barber_id and bs.service_id = p_service_id;

  -- Remove do catálogo somente se foi criado por este barbeiro, não há outros vínculos e nunca houve agendamentos.
  if v_service.created_by_barber_id = v_barber_id then
    delete from services s
     where s.id = p_service_id
       and s.created_by_barber_id = v_barber_id
       and not exists (select 1 from barber_services bs where bs.service_id = p_service_id)
       and not exists (select 1 from appointments a where a.service_id = p_service_id);
  end if;

  insert into barber_change_history (barber_id, actor_user_id, actor_role, category, action, entity_type, entity_id, service_id, old_value, description)
    values (
      v_barber_id, app_user_id(), 'barber', 'service', 'service.removed', 'service', p_service_id::text, null,
      jsonb_build_object('name', coalesce(v_link.offer_name, v_service.name), 'priceCents', coalesce(v_link.price_cents, v_service.price_cents), 'durationMin', coalesce(v_link.duration_min, v_service.duration_min)),
      'Serviço removido do seu perfil: ' || coalesce(v_link.offer_name, v_service.name)
    );
end;
$$;

-- ---------------------------------------------------------------------------
-- 14. create_public_booking: usa preço/duração efetivos da oferta do barbeiro
--     (inclui promoção ativa) e exige oferta ativa e visível. Snapshot fica
--     registrado em appointments.price_cents / duration_min.
-- ---------------------------------------------------------------------------
create or replace function create_public_booking(
  p_service_id uuid,
  p_barber_id uuid,
  p_starts_at timestamptz,
  p_name text,
  p_email text,
  p_phone text,
  p_notes text default null,
  p_user_id uuid default null,
  p_client_id uuid default null,
  p_source text default 'online',
  p_created_by uuid default null,
  p_force_confirm boolean default null
) returns table (
  id uuid, code text, client_id uuid, barber_id uuid, service_id uuid,
  starts_at timestamptz, ends_at timestamptz, status text, price_cents integer, duration_min integer
)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_service services%rowtype;
  v_barber barbers%rowtype;
  v_link barber_services%rowtype;
  v_client_id uuid := p_client_id;
  v_client_name text := btrim(coalesce(p_name, ''));
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone text := nullif(normalize_digits(coalesce(p_phone, '')), '');
  v_start timestamptz := date_trunc('minute', p_starts_at);
  v_end timestamptz;
  v_code text;
  v_status appointment_status;
  v_id uuid;
  v_auto_confirm boolean;
  v_base_price integer;
  v_price integer;
  v_duration integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_barber_id::text, 0));

  select sv.* into v_service from services sv where sv.id = p_service_id and sv.active = true;
  if not found then raise exception 'service_unavailable' using errcode = 'P0002'; end if;

  select br.* into v_barber from barbers br where br.id = p_barber_id and br.active = true;
  if not found then raise exception 'barber_unavailable' using errcode = 'P0002'; end if;

  select bs.* into v_link from barber_services bs
    where bs.barber_id = p_barber_id and bs.service_id = p_service_id
      and bs.active = true and bs.visible = true;
  if not found then raise exception 'service_not_offered' using errcode = 'P0002'; end if;

  v_base_price := coalesce(v_link.price_cents, v_service.price_cents);
  v_price := barber_effective_price(
    v_base_price, v_link.promo_enabled, v_link.promo_type, v_link.promo_value,
    v_link.promo_starts_at, v_link.promo_ends_at, now()
  );
  v_duration := coalesce(v_link.duration_min, v_service.duration_min);

  if v_start <= now() then raise exception 'past_slot' using errcode = 'P0001'; end if;
  v_end := v_start + make_interval(mins => v_duration);

  if not is_within_schedule(p_barber_id, v_start, v_end) then
    raise exception 'out_of_hours' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from appointments a
    where a.barber_id = p_barber_id
      and a.status in ('scheduled', 'confirmed', 'in_progress')
      and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(v_start, v_end, '[)')
  ) then
    raise exception 'slot_conflict' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from schedule_blocks b
    where b.barber_id = p_barber_id
      and tstzrange(b.start_at, b.end_at, '[)') && tstzrange(v_start, v_end, '[)')
  ) then
    raise exception 'slot_blocked' using errcode = 'P0001';
  end if;

  if v_client_id is not null then
    select c.id into v_client_id from clients c where c.id = p_client_id;
    if not found then raise exception 'client_not_found' using errcode = 'P0002'; end if;
  else
    if v_client_name = '' or (v_email is null and v_phone is null) then
      raise exception 'client_contact_required' using errcode = '22023';
    end if;
    select c.id into v_client_id from clients c
      where (v_email is not null and c.email = v_email) or (v_phone is not null and c.phone = v_phone)
      order by (v_email is not null and c.email = v_email) desc nulls last
      limit 1;
    if v_client_id is null then
      insert into clients (name, email, phone) values (v_client_name, v_email, v_phone)
        returning clients.id into v_client_id;
    else
      update clients set
        name = coalesce(nullif(v_client_name, ''), name),
        email = coalesce(v_email, email),
        phone = coalesce(v_phone, phone),
        updated_at = now()
      where clients.id = v_client_id;
    end if;
  end if;

  if p_user_id is not null then
    update clients set user_id = p_user_id where clients.id = v_client_id and clients.user_id is null;
  end if;

  select coalesce(p_force_confirm, s.auto_confirm) into v_auto_confirm from settings s where s.id = 1;
  v_status := case when v_auto_confirm then 'confirmed'::appointment_status else 'scheduled'::appointment_status end;

  loop
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    exit when not exists (select 1 from appointments a where a.code = v_code);
  end loop;

  insert into appointments (
    code, client_id, barber_id, service_id, starts_at, ends_at, status,
    price_cents, duration_min, notes, source, created_by
  ) values (
    v_code, v_client_id, p_barber_id, p_service_id, v_start, v_end, v_status,
    v_price, v_duration, nullif(left(btrim(coalesce(p_notes, '')), 1000), ''),
    p_source::appointment_source, p_created_by
  ) returning appointments.id into v_id;

  insert into audit_logs (user_id, actor_role, action, entity_type, entity_id, metadata)
    values (
      p_created_by,
      case when p_source = 'online' then 'system' else 'admin' end,
      'appointment.created', 'appointment', v_id::text,
      jsonb_build_object('code', v_code, 'barber_id', p_barber_id, 'service_id', p_service_id, 'starts_at', v_start, 'source', p_source, 'price_cents', v_price)
    );

  return query select a.id, a.code, a.client_id, a.barber_id, a.service_id, a.starts_at, a.ends_at, a.status::text, a.price_cents, a.duration_min
    from appointments a where a.id = v_id;
exception
  when exclusion_violation then
    raise exception 'slot_conflict' using errcode = 'P0001';
end;
$$;

-- ---------------------------------------------------------------------------
-- 15. Privilégios das funções
-- ---------------------------------------------------------------------------
revoke all on function barber_can(uuid, text) from public;
revoke all on function barber_discount_price(integer, text, integer) from public;
revoke all on function barber_promo_active(boolean, text, integer, timestamptz, timestamptz, timestamptz) from public;
revoke all on function barber_effective_price(integer, boolean, text, integer, timestamptz, timestamptz, timestamptz) from public;
revoke all on function barber_service_price(uuid, uuid, timestamptz) from public;
revoke all on function barber_create_service(text, text, text, integer, integer, text) from public;
revoke all on function barber_delete_service(uuid) from public;

grant execute on function barber_can(uuid, text) to vertice_app;
grant execute on function barber_discount_price(integer, text, integer) to vertice_app;
grant execute on function barber_promo_active(boolean, text, integer, timestamptz, timestamptz, timestamptz) to vertice_app;
grant execute on function barber_effective_price(integer, boolean, text, integer, timestamptz, timestamptz, timestamptz) to vertice_app;
grant execute on function barber_service_price(uuid, uuid, timestamptz) to vertice_app;
grant execute on function barber_create_service(text, text, text, integer, integer, text) to vertice_app;
grant execute on function barber_delete_service(uuid) to vertice_app;
