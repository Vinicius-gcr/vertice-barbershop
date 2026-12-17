-- Vértice Barbearia — esquema inicial
-- Banco: PostgreSQL 15+ (testado no PostgreSQL 17)
-- O runtime da aplicação conecta com a role vertice_app (NOBYPASSRLS).
-- Todas as tabelas têm RLS forçada; funções SECURITY DEFINER cobrem apenas
-- operações públicas controladas (login, sessão, agendamento por código etc.).

create extension if not exists btree_gist;

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------
create type user_role as enum ('admin', 'barber', 'client');
create type appointment_status as enum ('scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled', 'no_show');
create type appointment_source as enum ('online', 'admin', 'barber', 'client');
create type payment_method as enum ('pix', 'cash', 'credit_card', 'debit_card', 'other');
create type payment_status as enum ('paid', 'refunded');
create type block_type as enum ('day_off', 'vacation', 'block');

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------
create table users (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  email text not null check (email = lower(btrim(email)) and position('@' in email) > 1),
  phone text check (phone is null or phone ~ '^[0-9]{10,13}$'),
  password_hash text not null,
  role user_role not null default 'client',
  active boolean not null default true,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index users_email_key on users (email);

create table clients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references users(id) on delete set null,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  email text check (email is null or (email = lower(btrim(email)) and position('@' in email) > 1)),
  phone text check (phone is null or phone ~ '^[0-9]{10,13}$'),
  notes text check (notes is null or char_length(notes) <= 2000),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint clients_contact_check check (email is not null or phone is not null)
);
create unique index clients_email_key on clients (email) where email is not null;
create unique index clients_phone_key on clients (phone) where phone is not null;
create index clients_name_idx on clients (lower(name));
create index clients_user_idx on clients (user_id);

create table barbers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references users(id) on delete set null,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  slug text not null check (slug ~ '^[a-z0-9-]+$'),
  bio text not null default '' check (char_length(bio) <= 1200),
  photo_url text,
  specialties text[] not null default '{}',
  instagram text,
  active boolean not null default true,
  sort_order integer not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index barbers_slug_key on barbers (slug);
create index barbers_active_idx on barbers (active, sort_order);

create table services (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 90),
  slug text not null check (slug ~ '^[a-z0-9-]+$'),
  description text not null default '' check (char_length(description) <= 800),
  price_cents integer not null check (price_cents >= 0 and price_cents <= 10000000),
  duration_min integer not null check (duration_min between 10 and 480),
  image_url text,
  active boolean not null default true,
  sort_order integer not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index services_slug_key on services (slug);
create index services_active_idx on services (active, sort_order);

create table barber_services (
  barber_id uuid not null references barbers(id) on delete cascade,
  service_id uuid not null references services(id) on delete cascade,
  primary key (barber_id, service_id)
);
create index barber_services_service_idx on barber_services (service_id);

create table business_hours (
  weekday smallint primary key check (weekday between 0 and 6),
  closed boolean not null default false,
  open_time time,
  close_time time,
  break_start time,
  break_end time,
  constraint business_hours_times_check check (
    (closed and open_time is null and close_time is null and break_start is null and break_end is null)
    or
    (not closed and open_time is not null and close_time is not null and close_time > open_time
      and ((break_start is null and break_end is null)
        or (break_start is not null and break_end is not null and break_end > break_start
            and break_start >= open_time and break_end <= close_time)))
  )
);

create table barber_schedules (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid not null references barbers(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  is_day_off boolean not null default false,
  start_time time,
  end_time time,
  break_start time,
  break_end time,
  constraint barber_schedules_unique unique (barber_id, weekday),
  constraint barber_schedules_times_check check (
    (is_day_off and start_time is null and end_time is null and break_start is null and break_end is null)
    or
    (not is_day_off and start_time is not null and end_time is not null and end_time > start_time
      and ((break_start is null and break_end is null)
        or (break_start is not null and break_end is not null and break_end > break_start
            and break_start >= start_time and break_end <= end_time)))
  )
);

create table schedule_blocks (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid not null references barbers(id) on delete cascade,
  start_at timestamptz not null,
  end_at timestamptz not null,
  type block_type not null default 'block',
  reason text check (reason is null or char_length(reason) <= 300),
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint schedule_blocks_range_check check (end_at > start_at)
);
create index schedule_blocks_barber_range_idx on schedule_blocks (barber_id, start_at, end_at);

create table appointments (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  client_id uuid not null references clients(id) on delete restrict,
  barber_id uuid not null references barbers(id) on delete restrict,
  service_id uuid not null references services(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status appointment_status not null default 'scheduled',
  price_cents integer not null check (price_cents >= 0),
  duration_min integer not null check (duration_min between 10 and 480),
  notes text check (notes is null or char_length(notes) <= 1000),
  internal_notes text check (internal_notes is null or char_length(internal_notes) <= 2000),
  source appointment_source not null default 'online',
  created_by uuid references users(id) on delete set null,
  cancelled_at timestamptz,
  cancelled_by uuid references users(id) on delete set null,
  cancellation_reason text,
  reschedule_count integer not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint appointments_range_check check (ends_at > starts_at)
);
create index appointments_barber_starts_idx on appointments (barber_id, starts_at);
create index appointments_client_starts_idx on appointments (client_id, starts_at desc);
create index appointments_service_idx on appointments (service_id);
create index appointments_status_starts_idx on appointments (status, starts_at);
create index appointments_starts_idx on appointments (starts_at);
create index appointments_code_idx on appointments (code);
-- Garantia física de que um profissional nunca tenha dois atendimentos ativos sobrepostos.
alter table appointments add constraint appointments_no_overlap
  exclude using gist (
    barber_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status in ('scheduled', 'confirmed', 'in_progress'));

create table payments (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references appointments(id) on delete restrict,
  amount_cents integer not null check (amount_cents > 0 and amount_cents <= 10000000),
  method payment_method not null,
  status payment_status not null default 'paid',
  paid_at timestamptz not null default now(),
  notes text check (notes is null or char_length(notes) <= 500),
  created_by uuid references users(id) on delete set null,
  refunded_at timestamptz,
  refunded_by uuid references users(id) on delete set null,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payments_paid_at_idx on payments (paid_at);
create index payments_status_paid_idx on payments (status, paid_at);
create index payments_method_idx on payments (method);
create index payments_appointment_idx on payments (appointment_id);

create table settings (
  id smallint primary key default 1 check (id = 1),
  business_name text not null check (char_length(btrim(business_name)) between 2 and 80),
  tagline text not null default '',
  logo_url text,
  address_street text not null default '',
  address_number text not null default '',
  address_complement text not null default '',
  address_neighborhood text not null default '',
  address_city text not null default '',
  address_state text not null default '',
  address_postal_code text not null default '',
  phone text not null default '',
  whatsapp text not null default '',
  email text not null default '',
  instagram text not null default '',
  facebook text not null default '',
  tiktok text not null default '',
  timezone text not null default 'America/Sao_Paulo',
  cancellation_hours integer not null default 4 check (cancellation_hours between 0 and 168),
  reschedule_hours integer not null default 4 check (reschedule_hours between 0 and 168),
  min_lead_minutes integer not null default 60 check (min_lead_minutes between 0 and 1440),
  slot_interval_min integer not null default 30 check (slot_interval_min between 10 and 120),
  max_advance_days integer not null default 60 check (max_advance_days between 1 and 365),
  auto_confirm boolean not null default true,
  demo_mode boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into settings (id, business_name, tagline) values (1, 'Vértice Barbearia', 'Seu estilo, no ponto exato.');

create table reviews (
  id uuid primary key default gen_random_uuid(),
  client_name text not null check (char_length(btrim(client_name)) between 2 and 80),
  rating smallint not null check (rating between 1 and 5),
  comment text not null check (char_length(btrim(comment)) between 8 and 600),
  service_id uuid references services(id) on delete set null,
  approved boolean not null default false,
  featured boolean not null default false,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index reviews_approved_idx on reviews (approved, created_at desc);

create table gallery_items (
  id uuid primary key default gen_random_uuid(),
  image_url text not null,
  title text not null check (char_length(btrim(title)) between 2 and 90),
  caption text not null default '' check (char_length(caption) <= 240),
  sort_order integer not null default 0,
  active boolean not null default true,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index gallery_active_idx on gallery_items (active, sort_order);

create table sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  ip text,
  user_agent text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index sessions_user_idx on sessions (user_id);
create index sessions_expires_idx on sessions (expires_at);

create table audit_logs (
  id bigserial primary key,
  user_id uuid references users(id) on delete set null,
  actor_role text not null default 'system',
  action text not null,
  entity_type text,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  ip text,
  created_at timestamptz not null default now()
);
create index audit_logs_created_idx on audit_logs (created_at desc);
create index audit_logs_entity_idx on audit_logs (entity_type, entity_id);

create table rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);

-- ---------------------------------------------------------------------------
-- Funções auxiliares de contexto / triggers
-- ---------------------------------------------------------------------------
create or replace function app_role() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(nullif(current_setting('app.user_role', true), ''), 'anon')
$$;

create or replace function app_user_id() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

create or replace function app_user_role() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select role::text from users where id = app_user_id() and active = true
$$;

create or replace function app_barber_id() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select id from barbers where user_id = app_user_id()
$$;

create or replace function app_client_id() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select id from clients where user_id = app_user_id()
$$;

create or replace function normalize_digits(p_text text) returns text
language sql immutable as $$
  select regexp_replace(coalesce(p_text, ''), '[^0-9]', '', 'g')
$$;

create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function appointments_prepare() returns trigger
language plpgsql as $$
begin
  new.ends_at := new.starts_at + make_interval(mins => new.duration_min);
  new.updated_at := now();
  if new.ends_at <= new.starts_at then
    raise exception 'invalid_appointment_range' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger users_updated_at before update on users for each row execute function set_updated_at();
create trigger clients_updated_at before update on clients for each row execute function set_updated_at();
create trigger barbers_updated_at before update on barbers for each row execute function set_updated_at();
create trigger services_updated_at before update on services for each row execute function set_updated_at();
create trigger reviews_updated_at before update on reviews for each row execute function set_updated_at();
create trigger gallery_updated_at before update on gallery_items for each row execute function set_updated_at();
create trigger payments_updated_at before update on payments for each row execute function set_updated_at();
create trigger settings_updated_at before update on settings for each row execute function set_updated_at();
create trigger appointments_prepare before insert or update on appointments for each row execute function appointments_prepare();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table users enable row level security;
alter table users force row level security;
alter table clients enable row level security;
alter table clients force row level security;
alter table barbers enable row level security;
alter table barbers force row level security;
alter table services enable row level security;
alter table services force row level security;
alter table barber_services enable row level security;
alter table barber_services force row level security;
alter table business_hours enable row level security;
alter table business_hours force row level security;
alter table barber_schedules enable row level security;
alter table barber_schedules force row level security;
alter table schedule_blocks enable row level security;
alter table schedule_blocks force row level security;
alter table appointments enable row level security;
alter table appointments force row level security;
alter table payments enable row level security;
alter table payments force row level security;
alter table settings enable row level security;
alter table settings force row level security;
alter table reviews enable row level security;
alter table reviews force row level security;
alter table gallery_items enable row level security;
alter table gallery_items force row level security;
alter table sessions enable row level security;
alter table sessions force row level security;
alter table audit_logs enable row level security;
alter table audit_logs force row level security;
alter table rate_limits enable row level security;
alter table rate_limits force row level security;

-- users
create policy users_admin_all on users for all to vertice_app
  using (app_role() = 'admin') with check (app_role() = 'admin');
create policy users_self_select on users for select to vertice_app
  using (id = app_user_id());
create policy users_self_update on users for update to vertice_app
  using (id = app_user_id())
  with check (id = app_user_id() and role::text = app_user_role() and active = true);

-- clients
create policy clients_admin_all on clients for all to vertice_app
  using (app_role() = 'admin') with check (app_role() = 'admin');
create policy clients_barber_select on clients for select to vertice_app
  using (
    app_role() = 'barber' and exists (
      select 1 from appointments a
      where a.client_id = clients.id and a.barber_id = app_barber_id()
    )
  );
create policy clients_self_select on clients for select to vertice_app
  using (user_id = app_user_id());
create policy clients_self_update on clients for update to vertice_app
  using (user_id = app_user_id()) with check (user_id = app_user_id());

-- barbers
create policy barbers_public_select on barbers for select to vertice_app
  using (active or app_role() = 'admin');
create policy barbers_admin_all on barbers for all to vertice_app
  using (app_role() = 'admin') with check (app_role() = 'admin');
create policy barbers_self_select on barbers for select to vertice_app
  using (user_id = app_user_id());
create policy barbers_self_update on barbers for update to vertice_app
  using (user_id = app_user_id()) with check (user_id = app_user_id());

-- services
create policy services_public_select on services for select to vertice_app
  using (active or app_role() = 'admin');
create policy services_admin_all on services for all to vertice_app
  using (app_role() = 'admin') with check (app_role() = 'admin');

-- barber_services
create policy barber_services_public_select on barber_services for select to vertice_app
  using (true);
create policy barber_services_admin_all on barber_services for all to vertice_app
  using (app_role() = 'admin') with check (app_role() = 'admin');

-- business_hours
create policy business_hours_public_select on business_hours for select to vertice_app
  using (true);
create policy business_hours_admin_all on business_hours for all to vertice_app
  using (app_role() = 'admin') with check (app_role() = 'admin');

-- barber_schedules (horários de trabalho não são dados pessoais sensíveis)
create policy barber_schedules_public_select on barber_schedules for select to vertice_app
  using (true);
create policy barber_schedules_admin_all on barber_schedules for all to vertice_app
  using (app_role() = 'admin') with check (app_role() = 'admin');
create policy barber_schedules_self_select on barber_schedules for select to vertice_app
  using (barber_id = app_barber_id());
create policy barber_schedules_self_write on barber_schedules for all to vertice_app
  using (barber_id = app_barber_id()) with check (barber_id = app_barber_id());

-- schedule_blocks
create policy schedule_blocks_admin_all on schedule_blocks for all to vertice_app
  using (app_role() = 'admin') with check (app_role() = 'admin');
create policy schedule_blocks_barber_select on schedule_blocks for select to vertice_app
  using (barber_id = app_barber_id());
create policy schedule_blocks_barber_write on schedule_blocks for all to vertice_app
  using (barber_id = app_barber_id()) with check (barber_id = app_barber_id());

-- appointments
create policy appointments_admin_all on appointments for all to vertice_app
  using (app_role() = 'admin') with check (app_role() = 'admin');
create policy appointments_barber_select on appointments for select to vertice_app
  using (barber_id = app_barber_id());
create policy appointments_barber_update on appointments for update to vertice_app
  using (barber_id = app_barber_id()) with check (barber_id = app_barber_id());
create policy appointments_client_select on appointments for select to vertice_app
  using (client_id = app_client_id());

-- payments
create policy payments_admin_all on payments for all to vertice_app
  using (app_role() = 'admin') with check (app_role() = 'admin');
create policy payments_barber_select on payments for select to vertice_app
  using (
    app_role() = 'barber' and exists (
      select 1 from appointments a
      where a.id = payments.appointment_id and a.barber_id = app_barber_id()
    )
  );
create policy payments_barber_insert on payments for insert to vertice_app
  with check (
    app_role() = 'barber' and exists (
      select 1 from appointments a
      where a.id = payments.appointment_id and a.barber_id = app_barber_id()
    )
  );

-- settings
create policy settings_public_select on settings for select to vertice_app
  using (true);
create policy settings_admin_update on settings for update to vertice_app
  using (app_role() = 'admin') with check (app_role() = 'admin');

-- reviews
create policy reviews_public_select on reviews for select to vertice_app
  using (approved or app_role() = 'admin');
create policy reviews_admin_all on reviews for all to vertice_app
  using (app_role() = 'admin') with check (app_role() = 'admin');

-- gallery_items
create policy gallery_public_select on gallery_items for select to vertice_app
  using (active or app_role() = 'admin');
create policy gallery_admin_all on gallery_items for all to vertice_app
  using (app_role() = 'admin') with check (app_role() = 'admin');

-- audit_logs (append-only para a aplicação; leitura apenas admin)
create policy audit_logs_admin_select on audit_logs for select to vertice_app
  using (app_role() = 'admin');
create policy audit_logs_insert on audit_logs for insert to vertice_app
  with check (true);

-- ---------------------------------------------------------------------------
-- Privilégios da role de runtime
-- ---------------------------------------------------------------------------
grant usage on schema public to vertice_app;
grant select, insert, update, delete on
  users, clients, barbers, services, barber_services, business_hours,
  barber_schedules, schedule_blocks, appointments, payments, reviews, gallery_items
  to vertice_app;
grant select, update on settings to vertice_app;
grant select, insert on audit_logs to vertice_app;
grant usage, select on sequence audit_logs_id_seq to vertice_app;

-- ---------------------------------------------------------------------------
-- Funções de autenticação / sessão (SECURITY DEFINER)
-- ---------------------------------------------------------------------------
create or replace function auth_find_user(p_email text)
returns table (id uuid, name text, email text, phone text, password_hash text, role text, active boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select u.id, u.name, u.email, u.phone, u.password_hash, u.role::text, u.active
  from users u
  where u.email = lower(btrim(p_email))
  limit 1
$$;

create or replace function auth_register_client(
  p_name text, p_email text, p_phone text, p_password_hash text
) returns table (id uuid, name text, email text, phone text, role text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user_id uuid;
  v_email text := lower(btrim(p_email));
  v_phone text := nullif(normalize_digits(p_phone), '');
  v_name text := btrim(p_name);
begin
  if exists (select 1 from users u where u.email = v_email) then
    raise exception 'email_taken' using errcode = '23505';
  end if;
  if v_phone is not null and length(v_phone) < 10 then
    raise exception 'invalid_phone' using errcode = '22023';
  end if;

  insert into users (name, email, phone, password_hash, role)
    values (v_name, v_email, v_phone, p_password_hash, 'client')
    returning users.id into v_user_id;

  begin
    insert into clients (user_id, name, email, phone)
      values (v_user_id, v_name, v_email, v_phone);
  exception when unique_violation then
    raise exception 'phone_taken' using errcode = '23505';
  end;

  insert into audit_logs (user_id, actor_role, action, entity_type, entity_id, metadata)
    values (v_user_id, 'client', 'auth.registered', 'user', v_user_id::text, jsonb_build_object('email', v_email));

  return query select v_user_id, v_name, v_email, v_phone, 'client'::text;
end;
$$;

create or replace function auth_session_create(
  p_user_id uuid, p_token_hash text, p_expires_at timestamptz, p_ip text, p_user_agent text
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_role text;
begin
  delete from sessions where expires_at < now();
  insert into sessions (user_id, token_hash, expires_at, ip, user_agent)
    values (p_user_id, p_token_hash, p_expires_at, p_ip, left(p_user_agent, 300));
  update users set last_login_at = now() where id = p_user_id;
  select role::text into v_role from users where id = p_user_id;
  insert into audit_logs (user_id, actor_role, action, entity_type, entity_id, ip)
    values (p_user_id, coalesce(v_role, 'system'), 'auth.login', 'user', p_user_id::text, p_ip);
end;
$$;

create or replace function auth_session_lookup(p_token_hash text)
returns table (session_id uuid, user_id uuid, name text, email text, phone text, role text, active boolean, expires_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select s.id, u.id, u.name, u.email, u.phone, u.role::text, u.active, s.expires_at
  from sessions s
  join users u on u.id = s.user_id
  where s.token_hash = p_token_hash and s.expires_at > now()
  limit 1
$$;

create or replace function auth_session_touch(p_session_id uuid) returns void
language sql security definer set search_path = public, pg_temp as $$
  update sessions set last_seen_at = now() where id = p_session_id
$$;

create or replace function auth_session_delete(p_token_hash text) returns void
language sql security definer set search_path = public, pg_temp as $$
  delete from sessions where token_hash = p_token_hash
$$;

-- ---------------------------------------------------------------------------
-- Rate limiting persistente (fixed window)
-- ---------------------------------------------------------------------------
create or replace function rate_limit_hit(
  p_key text, p_window_start timestamptz, p_window_seconds integer, p_limit integer
) returns table (allowed boolean, remaining integer, reset_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_hits integer;
begin
  insert into rate_limits (key, window_start, hits)
    values (p_key, p_window_start, 1)
    on conflict (key, window_start) do update set hits = rate_limits.hits + 1
    returning hits into v_hits;
  if random() < 0.02 then
    delete from rate_limits where window_start < now() - interval '2 days';
  end if;
  return query select
    v_hits <= p_limit,
    greatest(p_limit - v_hits, 0),
    p_window_start + make_interval(secs => p_window_seconds);
end;
$$;

-- ---------------------------------------------------------------------------
-- Disponibilidade: intervalos ocupados (sem expor dados de clientes)
-- ---------------------------------------------------------------------------
create or replace function get_busy_intervals(p_barber_id uuid, p_range_start timestamptz, p_range_end timestamptz)
returns table (kind text, start_at timestamptz, end_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select 'appointment'::text, a.starts_at, a.ends_at
  from appointments a
  where a.barber_id = p_barber_id
    and a.status in ('scheduled', 'confirmed', 'in_progress')
    and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(p_range_start, p_range_end, '[)')
  union all
  select 'block'::text, b.start_at, b.end_at
  from schedule_blocks b
  where b.barber_id = p_barber_id
    and tstzrange(b.start_at, b.end_at, '[)') && tstzrange(p_range_start, p_range_end, '[)')
$$;

-- ---------------------------------------------------------------------------
-- Agendamentos: criação, consulta, cancelamento e reagendamento por código
-- ---------------------------------------------------------------------------
create or replace function is_within_schedule(p_barber_id uuid, p_start timestamptz, p_end timestamptz)
returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  with x as (
    select
      (p_start at time zone coalesce((select s.timezone from settings s where s.id = 1), 'America/Sao_Paulo')) as ls,
      (p_end at time zone coalesce((select s.timezone from settings s where s.id = 1), 'America/Sao_Paulo')) as le
  ), d as (
    select ls, le, ls::date as day from x
  )
  select exists (
    select 1
    from d
    join business_hours h on h.weekday = extract(dow from d.ls)::int and not h.closed
    join barber_schedules bs on bs.barber_id = p_barber_id and bs.weekday = h.weekday and not bs.is_day_off
    where d.ls >= (d.day + h.open_time)
      and d.le <= (d.day + h.close_time)
      and d.ls >= (d.day + bs.start_time)
      and d.le <= (d.day + bs.end_time)
      and not (h.break_start is not null and h.break_end is not null
               and d.ls < (d.day + h.break_end) and d.le > (d.day + h.break_start))
      and not (bs.break_start is not null and bs.break_end is not null
               and d.ls < (d.day + bs.break_end) and d.le > (d.day + bs.break_start))
  )
$$;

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
begin
  perform pg_advisory_xact_lock(hashtextextended(p_barber_id::text, 0));

  select sv.* into v_service from services sv where sv.id = p_service_id and sv.active = true;
  if not found then raise exception 'service_unavailable' using errcode = 'P0002'; end if;

  select br.* into v_barber from barbers br where br.id = p_barber_id and br.active = true;
  if not found then raise exception 'barber_unavailable' using errcode = 'P0002'; end if;

  if not exists (select 1 from barber_services bs where bs.barber_id = p_barber_id and bs.service_id = p_service_id) then
    raise exception 'service_not_offered' using errcode = 'P0002';
  end if;

  if v_start <= now() then raise exception 'past_slot' using errcode = 'P0001'; end if;
  v_end := v_start + make_interval(mins => v_service.duration_min);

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
    v_service.price_cents, v_service.duration_min, nullif(left(btrim(coalesce(p_notes, '')), 1000), ''),
    p_source::appointment_source, p_created_by
  ) returning appointments.id into v_id;

  insert into audit_logs (user_id, actor_role, action, entity_type, entity_id, metadata)
    values (
      p_created_by,
      case when p_source = 'online' then 'system' else 'admin' end,
      'appointment.created', 'appointment', v_id::text,
      jsonb_build_object('code', v_code, 'barber_id', p_barber_id, 'service_id', p_service_id, 'starts_at', v_start, 'source', p_source)
    );

  return query select a.id, a.code, a.client_id, a.barber_id, a.service_id, a.starts_at, a.ends_at, a.status::text, a.price_cents, a.duration_min
    from appointments a where a.id = v_id;
exception
  when exclusion_violation then
    raise exception 'slot_conflict' using errcode = 'P0001';
end;
$$;

create or replace function lookup_booking(p_code text)
returns table (
  id uuid, code text, client_id uuid, client_name text, client_email text, client_phone text,
  barber_id uuid, barber_name text, barber_photo_url text,
  service_id uuid, service_name text, service_duration_min integer,
  starts_at timestamptz, ends_at timestamptz, status text, price_cents integer,
  notes text, source text, reschedule_count integer, created_at timestamptz
)
language sql stable security definer set search_path = public, pg_temp as $$
  select a.id, a.code, a.client_id, c.name, c.email, c.phone,
    a.barber_id, b.name, b.photo_url,
    a.service_id, s.name, s.duration_min,
    a.starts_at, a.ends_at, a.status::text, a.price_cents,
    a.notes, a.source::text, a.reschedule_count, a.created_at
  from appointments a
  join clients c on c.id = a.client_id
  join barbers b on b.id = a.barber_id
  join services s on s.id = a.service_id
  where a.code = upper(btrim(p_code))
  limit 1
$$;

create or replace function cancel_public_booking(p_appointment_id uuid, p_reason text default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_code text;
begin
  update appointments
    set status = 'cancelled', cancelled_at = now(), cancellation_reason = left(coalesce(p_reason, 'Cancelado pelo cliente'), 300)
    where id = p_appointment_id and status in ('scheduled', 'confirmed')
    returning code into v_code;
  if not found then
    raise exception 'not_cancellable' using errcode = 'P0001';
  end if;
  insert into audit_logs (actor_role, action, entity_type, entity_id, metadata)
    values ('client', 'appointment.cancelled', 'appointment', p_appointment_id::text, jsonb_build_object('code', v_code, 'reason', p_reason));
end;
$$;

create or replace function reschedule_public_booking(
  p_appointment_id uuid, p_starts_at timestamptz, p_barber_id uuid default null
) returns table (
  id uuid, code text, barber_id uuid, starts_at timestamptz, ends_at timestamptz, status text, reschedule_count integer
)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_appt appointments%rowtype;
  v_service services%rowtype;
  v_barber_id uuid;
  v_start timestamptz := date_trunc('minute', p_starts_at);
  v_end timestamptz;
  v_low text;
  v_high text;
begin
  select ap.* into v_appt from appointments ap where ap.id = p_appointment_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_appt.status not in ('scheduled', 'confirmed') then
    raise exception 'not_reschedulable' using errcode = 'P0001';
  end if;

  v_barber_id := coalesce(p_barber_id, v_appt.barber_id);
  v_low := least(v_appt.barber_id::text, v_barber_id::text);
  v_high := greatest(v_appt.barber_id::text, v_barber_id::text);
  perform pg_advisory_xact_lock(hashtextextended(v_low, 0));
  if v_high <> v_low then
    perform pg_advisory_xact_lock(hashtextextended(v_high, 0));
  end if;

  if v_start <= now() then raise exception 'past_slot' using errcode = 'P0001'; end if;

  select sv.* into v_service from services sv where sv.id = v_appt.service_id;
  if not exists (select 1 from barbers b where b.id = v_barber_id and b.active = true) then
    raise exception 'barber_unavailable' using errcode = 'P0002';
  end if;
  if not exists (select 1 from barber_services bs where bs.barber_id = v_barber_id and bs.service_id = v_appt.service_id) then
    raise exception 'service_not_offered' using errcode = 'P0002';
  end if;

  v_end := v_start + make_interval(mins => v_appt.duration_min);

  if not is_within_schedule(v_barber_id, v_start, v_end) then
    raise exception 'out_of_hours' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from appointments a
    where a.barber_id = v_barber_id and a.id <> v_appt.id
      and a.status in ('scheduled', 'confirmed', 'in_progress')
      and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(v_start, v_end, '[)')
  ) then
    raise exception 'slot_conflict' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from schedule_blocks b
    where b.barber_id = v_barber_id
      and tstzrange(b.start_at, b.end_at, '[)') && tstzrange(v_start, v_end, '[)')
  ) then
    raise exception 'slot_blocked' using errcode = 'P0001';
  end if;

  update appointments ap set
    barber_id = v_barber_id,
    starts_at = v_start,
    ends_at = v_end,
    reschedule_count = ap.reschedule_count + 1
  where ap.id = v_appt.id;

  insert into audit_logs (actor_role, action, entity_type, entity_id, metadata)
    values ('client', 'appointment.rescheduled', 'appointment', v_appt.id::text,
      jsonb_build_object('code', v_appt.code, 'from', v_appt.starts_at, 'to', v_start, 'from_barber', v_appt.barber_id, 'to_barber', v_barber_id));

  return query select a.id, a.code, a.barber_id, a.starts_at, a.ends_at, a.status::text, a.reschedule_count
    from appointments a where a.id = v_appt.id;
exception
  when exclusion_violation then
    raise exception 'slot_conflict' using errcode = 'P0001';
end;
$$;

-- ---------------------------------------------------------------------------
-- Permissões das funções
-- ---------------------------------------------------------------------------
revoke all on function auth_find_user(text) from public;
revoke all on function auth_register_client(text, text, text, text) from public;
revoke all on function auth_session_create(uuid, text, timestamptz, text, text) from public;
revoke all on function auth_session_lookup(text) from public;
revoke all on function auth_session_touch(uuid) from public;
revoke all on function auth_session_delete(text) from public;
revoke all on function rate_limit_hit(text, timestamptz, integer, integer) from public;
revoke all on function get_busy_intervals(uuid, timestamptz, timestamptz) from public;
revoke all on function create_public_booking(uuid, uuid, timestamptz, text, text, text, text, uuid, uuid, text, uuid, boolean) from public;
revoke all on function lookup_booking(text) from public;
revoke all on function is_within_schedule(uuid, timestamptz, timestamptz) from public;
revoke all on function cancel_public_booking(uuid, text) from public;
revoke all on function reschedule_public_booking(uuid, timestamptz, uuid) from public;

grant execute on function auth_find_user(text) to vertice_app;
grant execute on function auth_register_client(text, text, text, text) to vertice_app;
grant execute on function auth_session_create(uuid, text, timestamptz, text, text) to vertice_app;
grant execute on function auth_session_lookup(text) to vertice_app;
grant execute on function auth_session_touch(uuid) to vertice_app;
grant execute on function auth_session_delete(text) to vertice_app;
grant execute on function rate_limit_hit(text, timestamptz, integer, integer) to vertice_app;
grant execute on function get_busy_intervals(uuid, timestamptz, timestamptz) to vertice_app;
grant execute on function create_public_booking(uuid, uuid, timestamptz, text, text, text, text, uuid, uuid, text, uuid, boolean) to vertice_app;
grant execute on function lookup_booking(text) to vertice_app;
grant execute on function cancel_public_booking(uuid, text) to vertice_app;
grant execute on function reschedule_public_booking(uuid, timestamptz, uuid) to vertice_app;
grant execute on function app_role() to vertice_app;
grant execute on function app_user_id() to vertice_app;
grant execute on function app_user_role() to vertice_app;
grant execute on function app_barber_id() to vertice_app;
grant execute on function app_client_id() to vertice_app;
grant execute on function normalize_digits(text) to vertice_app;
