-- ============================================================================
-- 002_expansion.sql
-- Expansão do sistema: área do cliente, fidelidade, avaliações e área do barbeiro.
-- Reaproveita users, clients, barbers, appointments, payments, settings e audit_logs.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Configurações novas (fidelidade, categorias, comissões) e preferências
-- ----------------------------------------------------------------------------
alter table settings
  add column if not exists loyalty_enabled boolean not null default true,
  add column if not exists loyalty_points_per_real numeric(6,2) not null default 1 check (loyalty_points_per_real >= 0.01 and loyalty_points_per_real <= 100),
  add column if not exists loyalty_expiry_days int not null default 365 check (loyalty_expiry_days >= 0 and loyalty_expiry_days <= 3650),
  add column if not exists tier_silver_min_cents int not null default 100000 check (tier_silver_min_cents >= 0),
  add column if not exists tier_gold_min_cents int not null default 300000 check (tier_gold_min_cents >= 0),
  add column if not exists tier_bronze_benefits text not null default '',
  add column if not exists tier_silver_benefits text not null default '',
  add column if not exists tier_gold_benefits text not null default '',
  add column if not exists default_commission_percent numeric(5,2) not null default 40 check (default_commission_percent >= 0 and default_commission_percent <= 100);

alter table settings
  add constraint settings_tier_order_check check (tier_gold_min_cents >= tier_silver_min_cents);

alter table users
  add column if not exists pref_email_reminders boolean not null default true,
  add column if not exists pref_whatsapp_reminders boolean not null default true,
  add column if not exists pref_promotions boolean not null default true,
  add column if not exists pref_public_reviews boolean not null default true;

alter table barbers
  add column if not exists commission_percent numeric(5,2) check (commission_percent is null or (commission_percent >= 0 and commission_percent <= 100));

-- ----------------------------------------------------------------------------
-- 2. Enums
-- ----------------------------------------------------------------------------
do $$ begin
  create type loyalty_tx_type as enum ('earn', 'redeem', 'reversal', 'adjustment', 'expire');
exception when duplicate_object then null; end $$;

do $$ begin
  create type redemption_status as enum ('active', 'used', 'expired', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type reward_discount_type as enum ('fixed', 'percent', 'free_service');
exception when duplicate_object then null; end $$;

do $$ begin
  create type request_status as enum ('pending', 'approved', 'rejected', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type report_status as enum ('open', 'dismissed', 'upheld');
exception when duplicate_object then null; end $$;

-- ----------------------------------------------------------------------------
-- 3. Recuperação de senha
-- ----------------------------------------------------------------------------
create table if not exists password_reset_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists password_reset_tokens_user_idx on password_reset_tokens (user_id);

-- ----------------------------------------------------------------------------
-- 4. Fidelidade: recompensas, resgates e extrato de pontos
-- ----------------------------------------------------------------------------
create table if not exists rewards (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 90),
  description text not null default '' check (char_length(description) <= 600),
  image_url text,
  points_cost int not null check (points_cost between 1 and 1000000),
  discount_type reward_discount_type not null default 'fixed',
  discount_value int not null default 0 check (discount_value between 0 and 10000000),
  service_id uuid references services(id) on delete set null,
  rules text not null default '' check (char_length(rules) <= 1000),
  validity_days int check (validity_days is null or (validity_days between 1 and 3650)),
  available_from date,
  available_until date,
  active boolean not null default true,
  sort_order int not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists rewards_active_idx on rewards (active, sort_order);

create table if not exists reward_redemptions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id) on delete cascade,
  reward_id uuid not null references rewards(id) on delete restrict,
  points_spent int not null check (points_spent > 0),
  code text not null unique,
  status redemption_status not null default 'active',
  expires_at timestamptz,
  used_at timestamptz,
  used_by uuid references users(id) on delete set null,
  cancelled_at timestamptz,
  cancelled_by uuid references users(id) on delete set null,
  idempotency_key text unique,
  snapshot_name text not null,
  snapshot_description text not null default '',
  discount_type reward_discount_type not null default 'fixed',
  discount_value int not null default 0,
  service_id uuid references services(id) on delete set null,
  rules text not null default '',
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists reward_redemptions_client_idx on reward_redemptions (client_id, created_at desc);
create index if not exists reward_redemptions_status_idx on reward_redemptions (status, created_at desc);

create table if not exists loyalty_transactions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id) on delete cascade,
  type loyalty_tx_type not null,
  points int not null check (points <> 0),
  description text not null default '' check (char_length(description) <= 300),
  appointment_id uuid references appointments(id) on delete set null,
  payment_id uuid references payments(id) on delete set null,
  redemption_id uuid references reward_redemptions(id) on delete set null,
  source_tx_id uuid references loyalty_transactions(id) on delete set null,
  idempotency_key text not null unique,
  expires_at timestamptz,
  created_by uuid references users(id) on delete set null,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists loyalty_transactions_client_idx on loyalty_transactions (client_id, created_at desc);
create unique index if not exists loyalty_transactions_expire_source_idx on loyalty_transactions (source_tx_id) where type = 'expire';

-- ----------------------------------------------------------------------------
-- 5. Avaliações vinculadas a atendimentos concluídos
-- ----------------------------------------------------------------------------
create table if not exists appointment_reviews (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references appointments(id) on delete restrict,
  client_id uuid not null references clients(id) on delete cascade,
  barber_id uuid not null references barbers(id) on delete restrict,
  service_id uuid not null references services(id) on delete restrict,
  rating smallint not null check (rating between 1 and 5),
  barber_rating smallint not null check (barber_rating between 1 and 5),
  comment text check (comment is null or char_length(comment) between 3 and 800),
  visible boolean not null default true,
  hidden_reason text check (hidden_reason is null or char_length(hidden_reason) <= 300),
  hidden_by uuid references users(id) on delete set null,
  hidden_at timestamptz,
  reply text check (reply is null or char_length(reply) <= 1000),
  replied_by uuid references users(id) on delete set null,
  replied_at timestamptz,
  reported_count int not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists appointment_reviews_barber_idx on appointment_reviews (barber_id, created_at desc);
create index if not exists appointment_reviews_client_idx on appointment_reviews (client_id, created_at desc);
create index if not exists appointment_reviews_visible_idx on appointment_reviews (visible, created_at desc);

create table if not exists review_reports (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references appointment_reviews(id) on delete cascade,
  reporter_user_id uuid references users(id) on delete set null,
  reporter_client_id uuid references clients(id) on delete set null,
  reason text not null check (char_length(reason) between 3 and 300),
  details text check (details is null or char_length(details) <= 600),
  status report_status not null default 'open',
  resolution_note text check (resolution_note is null or char_length(resolution_note) <= 300),
  resolved_by uuid references users(id) on delete set null,
  resolved_at timestamptz,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists review_reports_review_idx on review_reports (review_id, created_at desc);
create index if not exists review_reports_status_idx on review_reports (status, created_at desc);

-- ----------------------------------------------------------------------------
-- 6. Solicitações de disponibilidade (folgas, férias, bloqueios)
-- ----------------------------------------------------------------------------
create table if not exists availability_requests (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid not null references barbers(id) on delete cascade,
  type block_type not null default 'day_off',
  start_at timestamptz not null,
  end_at timestamptz not null,
  reason text not null default '' check (char_length(reason) <= 300),
  status request_status not null default 'pending',
  reviewed_by uuid references users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text check (review_note is null or char_length(review_note) <= 300),
  schedule_block_id uuid references schedule_blocks(id) on delete set null,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_at > start_at)
);
create index if not exists availability_requests_barber_idx on availability_requests (barber_id, created_at desc);
create index if not exists availability_requests_status_idx on availability_requests (status, created_at desc);

-- ----------------------------------------------------------------------------
-- 7. Triggers auxiliares
-- ----------------------------------------------------------------------------
drop trigger if exists rewards_updated_at on rewards;
create trigger rewards_updated_at before update on rewards for each row execute function set_updated_at();

drop trigger if exists appointment_reviews_updated_at on appointment_reviews;
create trigger appointment_reviews_updated_at before update on appointment_reviews for each row execute function set_updated_at();

drop trigger if exists availability_requests_updated_at on availability_requests;
create trigger availability_requests_updated_at before update on availability_requests for each row execute function set_updated_at();

-- Impede que qualquer papel (inclusive admin) altere notas ou o vínculo da avaliação.
create or replace function appointment_reviews_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.appointment_id <> old.appointment_id
     or new.client_id <> old.client_id
     or new.barber_id <> old.barber_id
     or new.service_id <> old.service_id
     or new.rating <> old.rating
     or new.barber_rating <> old.barber_rating
     or new.comment is distinct from old.comment then
    raise exception 'review_immutable' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists appointment_reviews_guard on appointment_reviews;
create trigger appointment_reviews_guard before update on appointment_reviews for each row execute function appointment_reviews_guard();

-- ----------------------------------------------------------------------------
-- 8. Funções de fidelidade (SECURITY DEFINER — toda movimentação é validada aqui)
-- ----------------------------------------------------------------------------
create or replace function loyalty_expire_points(p_client_id uuid) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_credit record;
  v_balance int;
  v_take int;
  v_expired int := 0;
begin
  for v_credit in
    select t.id, t.points
    from loyalty_transactions t
    where t.client_id = p_client_id
      and t.type = 'earn'
      and t.expires_at is not null
      and t.expires_at <= now()
      and not exists (select 1 from loyalty_transactions e where e.type = 'expire' and e.source_tx_id = t.id)
    order by t.expires_at asc, t.created_at asc
  loop
    select coalesce(sum(points), 0)::int into v_balance from loyalty_transactions where client_id = p_client_id;
    if v_balance > 0 then
      v_take := least(v_credit.points, v_balance);
      insert into loyalty_transactions (client_id, type, points, description, source_tx_id, idempotency_key)
      values (p_client_id, 'expire', -v_take, 'Pontos expirados', v_credit.id, 'expire:' || v_credit.id)
      on conflict (idempotency_key) do nothing;
      v_expired := v_expired + v_take;
    end if;
  end loop;
  return v_expired;
end $$;

create or replace function loyalty_earn_for_payment(p_payment_id uuid) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pay record;
  v_settings record;
  v_points int;
  v_expires timestamptz;
begin
  select p.id, p.appointment_id, p.amount_cents, p.status::text as status, p.paid_at, a.client_id
    into v_pay
    from payments p join appointments a on a.id = p.appointment_id
    where p.id = p_payment_id;
  if not found or v_pay.status <> 'paid' then return 0; end if;

  select * into v_settings from settings where id = 1;
  if not v_settings.loyalty_enabled then return 0; end if;

  v_points := floor((v_pay.amount_cents::numeric / 100) * v_settings.loyalty_points_per_real)::int;
  if v_points <= 0 then return 0; end if;

  v_expires := case when v_settings.loyalty_expiry_days > 0
                    then v_pay.paid_at + make_interval(days => v_settings.loyalty_expiry_days) else null end;

  insert into loyalty_transactions (client_id, type, points, description, appointment_id, payment_id, idempotency_key, expires_at)
  values (v_pay.client_id, 'earn', v_points, 'Pontos por pagamento confirmado', v_pay.appointment_id, v_pay.id, 'earn:' || v_pay.id, v_expires)
  on conflict (idempotency_key) do nothing;
  if found then return v_points; end if;
  return 0;
end $$;

create or replace function loyalty_reverse_for_payment(p_payment_id uuid) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_earn record;
begin
  select t.* into v_earn from loyalty_transactions t where t.idempotency_key = 'earn:' || p_payment_id;
  if not found then return 0; end if;
  perform 1 from clients where id = v_earn.client_id for update;
  if exists (select 1 from loyalty_transactions where idempotency_key = 'reversal:' || p_payment_id) then return 0; end if;
  insert into loyalty_transactions (client_id, type, points, description, appointment_id, payment_id, idempotency_key)
  values (v_earn.client_id, 'reversal', -v_earn.points, 'Estorno de pontos por pagamento estornado', v_earn.appointment_id, p_payment_id, 'reversal:' || p_payment_id)
  on conflict (idempotency_key) do nothing;
  if found then return v_earn.points; end if;
  return 0;
end $$;

create or replace function loyalty_adjust(p_client_id uuid, p_points int, p_reason text)
returns table(tx_id uuid, balance int)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_balance int;
  v_tx uuid;
begin
  if app_role() <> 'admin' then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if p_points is null or p_points = 0 or abs(p_points) > 1000000 then raise exception 'invalid_adjustment' using errcode = 'P0001'; end if;
  if p_reason is null or char_length(trim(p_reason)) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;

  perform 1 from clients where id = p_client_id for update;
  if not found then raise exception 'client_not_found' using errcode = 'P0001'; end if;

  perform loyalty_expire_points(p_client_id);
  select coalesce(sum(points), 0)::int into v_balance from loyalty_transactions where client_id = p_client_id;
  if p_points < 0 and v_balance + p_points < 0 then
    raise exception 'insufficient_points' using errcode = 'P0001';
  end if;

  insert into loyalty_transactions (client_id, type, points, description, idempotency_key, created_by)
  values (p_client_id, 'adjustment', p_points, left(trim(p_reason), 300), 'adjust:' || gen_random_uuid(), app_user_id())
  returning id into v_tx;

  insert into audit_logs (user_id, actor_role, action, entity_type, entity_id, metadata)
  values (app_user_id(), app_role(), 'loyalty.adjusted', 'client', p_client_id::text,
          jsonb_build_object('points', p_points, 'reason', left(trim(p_reason), 300), 'balanceAfter', v_balance + p_points));

  return query select v_tx, v_balance + p_points;
end $$;

create or replace function loyalty_redeem_reward(p_reward_id uuid, p_idempotency_key text default null)
returns table(id uuid, code text, points_spent int, status text, expires_at timestamptz, created_at timestamptz, reward_name text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_client uuid := app_client_id();
  v_reward record;
  v_balance int;
  v_key text := nullif(left(trim(coalesce(p_idempotency_key, '')), 100), '');
  v_existing reward_redemptions%rowtype;
  v_id uuid;
  v_code text;
  v_expires timestamptz;
  v_enabled boolean;
begin
  if app_role() <> 'client' or v_client is null then raise exception 'forbidden' using errcode = 'P0001'; end if;
  select s.loyalty_enabled into v_enabled from settings s where s.id = 1;
  if not coalesce(v_enabled, false) then raise exception 'loyalty_disabled' using errcode = 'P0001'; end if;

  perform 1 from clients c where c.id = v_client for update;

  if v_key is not null then
    select * into v_existing from reward_redemptions rr where rr.idempotency_key = v_key and rr.client_id = v_client;
    if found then
      return query select r.id, r.code, r.points_spent,
        case when r.status = 'active' and r.expires_at is not null and r.expires_at < now() then 'expired' else r.status::text end,
        r.expires_at, r.created_at, r.snapshot_name
        from reward_redemptions r where r.id = v_existing.id;
      return;
    end if;
  end if;

  select * into v_reward from rewards rw where rw.id = p_reward_id;
  if not found or not v_reward.active then raise exception 'reward_unavailable' using errcode = 'P0001'; end if;
  if (v_reward.available_from is not null and current_date < v_reward.available_from)
     or (v_reward.available_until is not null and current_date > v_reward.available_until) then
    raise exception 'reward_unavailable' using errcode = 'P0001';
  end if;

  perform loyalty_expire_points(v_client);
  select coalesce(sum(points), 0)::int into v_balance from loyalty_transactions where client_id = v_client;
  if v_balance < v_reward.points_cost then
    raise exception 'insufficient_points' using errcode = 'P0001';
  end if;

  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  v_expires := case when v_reward.validity_days is not null then now() + make_interval(days => v_reward.validity_days) else null end;

  insert into reward_redemptions (client_id, reward_id, points_spent, code, expires_at, idempotency_key,
    snapshot_name, snapshot_description, discount_type, discount_value, service_id, rules)
  values (v_client, v_reward.id, v_reward.points_cost, v_code, v_expires, v_key,
    v_reward.name, v_reward.description, v_reward.discount_type, v_reward.discount_value, v_reward.service_id, v_reward.rules)
  returning reward_redemptions.id into v_id;

  insert into loyalty_transactions (client_id, type, points, description, redemption_id, idempotency_key, created_by)
  values (v_client, 'redeem', -v_reward.points_cost, 'Resgate: ' || v_reward.name, v_id, 'redeem:' || v_id, app_user_id());

  insert into audit_logs (user_id, actor_role, action, entity_type, entity_id, metadata)
  values (app_user_id(), 'client', 'loyalty.redeemed', 'reward_redemption', v_id::text,
          jsonb_build_object('rewardId', v_reward.id, 'points', v_reward.points_cost, 'code', v_code));

  return query select r.id, r.code, r.points_spent, r.status::text, r.expires_at, r.created_at, r.snapshot_name
    from reward_redemptions r where r.id = v_id;
end $$;

create or replace function loyalty_cancel_redemption(p_redemption_id uuid, p_reason text default null) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_red record;
begin
  if app_role() <> 'admin' then raise exception 'forbidden' using errcode = 'P0001'; end if;
  select * into v_red from reward_redemptions where id = p_redemption_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  if v_red.status <> 'active' then raise exception 'redemption_not_active' using errcode = 'P0001'; end if;
  if v_red.expires_at is not null and v_red.expires_at < now() then
    update reward_redemptions set status = 'expired' where id = v_red.id;
    raise exception 'redemption_not_active' using errcode = 'P0001';
  end if;

  perform 1 from clients where id = v_red.client_id for update;
  update reward_redemptions set status = 'cancelled', cancelled_at = now(), cancelled_by = app_user_id() where id = v_red.id;
  insert into loyalty_transactions (client_id, type, points, description, redemption_id, idempotency_key, created_by)
  values (v_red.client_id, 'reversal', v_red.points_spent, 'Estorno de resgate: ' || v_red.snapshot_name, v_red.id, 'redemption-refund:' || v_red.id, app_user_id())
  on conflict (idempotency_key) do nothing;
  insert into audit_logs (user_id, actor_role, action, entity_type, entity_id, metadata)
  values (app_user_id(), 'admin', 'loyalty.redemption_cancelled', 'reward_redemption', v_red.id::text,
          jsonb_build_object('points', v_red.points_spent, 'reason', nullif(trim(coalesce(p_reason, '')), '')));
  return v_red.points_spent;
end $$;

-- ----------------------------------------------------------------------------
-- 9. Funções de recuperação de senha
-- ----------------------------------------------------------------------------
create or replace function auth_password_reset_create(p_email text, p_token_hash text, p_expires_at timestamptz)
returns table(user_id uuid, name text, email text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user record;
begin
  select u.id, u.name, u.email into v_user from users u where u.email = lower(trim(p_email)) and u.active = true;
  if not found then return; end if;
  update password_reset_tokens set used_at = now() where password_reset_tokens.user_id = v_user.id and used_at is null;
  insert into password_reset_tokens (user_id, token_hash, expires_at) values (v_user.id, p_token_hash, p_expires_at);
  insert into audit_logs (user_id, actor_role, action, entity_type, entity_id)
  values (v_user.id, 'anon', 'auth.password_reset_requested', 'user', v_user.id::text);
  return query select v_user.id, v_user.name, v_user.email;
end $$;

create or replace function auth_password_reset_consume(p_token_hash text, p_password_hash text)
returns table(user_id uuid, email text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_token record;
begin
  select t.id, t.user_id, t.expires_at, t.used_at, u.email, u.active
    into v_token
    from password_reset_tokens t join users u on u.id = t.user_id
    where t.token_hash = p_token_hash
    for update of t;
  if not found or v_token.used_at is not null or v_token.expires_at < now() or not v_token.active then
    return;
  end if;
  update users set password_hash = p_password_hash, updated_at = now() where id = v_token.user_id;
  update password_reset_tokens set used_at = now() where id = v_token.id;
  delete from sessions where sessions.user_id = v_token.user_id;
  insert into audit_logs (user_id, actor_role, action, entity_type, entity_id)
  values (v_token.user_id, 'anon', 'auth.password_reset_completed', 'user', v_token.user_id::text);
  return query select v_token.user_id, v_token.email;
end $$;

-- ----------------------------------------------------------------------------
-- 10. Funções de avaliações
-- ----------------------------------------------------------------------------
create or replace function create_appointment_review(p_appointment_id uuid, p_rating int, p_barber_rating int, p_comment text default null)
returns table(id uuid, appointment_id uuid, rating smallint, barber_rating smallint, comment text, created_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_client uuid := app_client_id();
  v_appt record;
  v_comment text := nullif(trim(coalesce(p_comment, '')), '');
  v_id uuid;
begin
  if app_role() <> 'client' or v_client is null then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 or p_barber_rating is null or p_barber_rating < 1 or p_barber_rating > 5 then
    raise exception 'invalid_rating' using errcode = 'P0001';
  end if;
  if v_comment is not null and (char_length(v_comment) < 3 or char_length(v_comment) > 800) then
    raise exception 'invalid_comment' using errcode = 'P0001';
  end if;

  select a.id, a.client_id, a.barber_id, a.service_id, a.status::text as status into v_appt
    from appointments a where a.id = p_appointment_id for update;
  if not found or v_appt.client_id <> v_client then raise exception 'not_found' using errcode = 'P0001'; end if;
  if v_appt.status <> 'completed' then raise exception 'appointment_not_completed' using errcode = 'P0001'; end if;
  if exists (select 1 from appointment_reviews r where r.appointment_id = v_appt.id) then
    raise exception 'already_reviewed' using errcode = 'P0001';
  end if;

  insert into appointment_reviews (appointment_id, client_id, barber_id, service_id, rating, barber_rating, comment)
  values (v_appt.id, v_client, v_appt.barber_id, v_appt.service_id, p_rating, p_barber_rating, v_comment)
  returning appointment_reviews.id into v_id;

  insert into audit_logs (user_id, actor_role, action, entity_type, entity_id, metadata)
  values (app_user_id(), 'client', 'review.created', 'appointment_review', v_id::text,
          jsonb_build_object('appointmentId', v_appt.id, 'rating', p_rating, 'barberRating', p_barber_rating));

  return query select r.id, r.appointment_id, r.rating, r.barber_rating, r.comment, r.created_at
    from appointment_reviews r where r.id = v_id;
end $$;

create or replace function report_review(p_review_id uuid, p_reason text, p_details text default null)
returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_client uuid := app_client_id();
  v_review record;
  v_details text := nullif(trim(coalesce(p_details, '')), '');
  v_id uuid;
begin
  if app_role() <> 'client' or v_client is null then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if p_reason is null or char_length(trim(p_reason)) < 3 or char_length(trim(p_reason)) > 300 then
    raise exception 'invalid_reason' using errcode = 'P0001';
  end if;
  if v_details is not null and char_length(v_details) > 600 then raise exception 'invalid_reason' using errcode = 'P0001'; end if;
  select r.id into v_review from appointment_reviews r where r.id = p_review_id and r.visible = true;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;

  insert into review_reports (review_id, reporter_user_id, reporter_client_id, reason, details)
  values (v_review.id, app_user_id(), v_client, trim(p_reason), v_details)
  returning review_reports.id into v_id;
  update appointment_reviews set reported_count = reported_count + 1 where appointment_reviews.id = v_review.id;

  insert into audit_logs (user_id, actor_role, action, entity_type, entity_id, metadata)
  values (app_user_id(), 'client', 'review.reported', 'appointment_review', v_review.id::text,
          jsonb_build_object('reportId', v_id, 'reason', trim(p_reason)));
  return v_id;
end $$;

-- Estatísticas públicas (notas de todas as avaliações; comentários ocultos não são expostos)
create or replace function public_shop_rating() returns table(avg_rating numeric, avg_barber_rating numeric, total bigint)
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(round(avg(rating)::numeric, 2), 0), coalesce(round(avg(barber_rating)::numeric, 2), 0), count(*)
  from appointment_reviews;
$$;

create or replace function public_barber_ratings() returns table(barber_id uuid, avg_rating numeric, avg_barber_rating numeric, total bigint)
language sql stable security definer set search_path = public, pg_temp as $$
  select barber_id, round(avg(rating)::numeric, 2), round(avg(barber_rating)::numeric, 2), count(*)
  from appointment_reviews group by barber_id;
$$;

create or replace function public_review_comments(p_limit int default 12, p_barber_id uuid default null)
returns table(id uuid, barber_id uuid, barber_name text, service_name text, rating smallint, barber_rating smallint,
              comment text, display_name text, created_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select r.id, r.barber_id, b.name, s.name, r.rating, r.barber_rating, r.comment,
         case
           when coalesce(u.pref_public_reviews, true) = false then 'Cliente Vértice'
           when position(' ' in trim(c.name)) > 0
             then split_part(trim(c.name), ' ', 1) || ' ' || upper(left(split_part(trim(c.name), ' ', 2), 1)) || '.'
           else trim(c.name)
         end as display_name,
         r.created_at
  from appointment_reviews r
  join clients c on c.id = r.client_id
  left join users u on u.id = c.user_id
  join barbers b on b.id = r.barber_id
  join services s on s.id = r.service_id
  where r.visible = true and r.comment is not null
    and (p_barber_id is null or r.barber_id = p_barber_id)
  order by r.created_at desc
  limit greatest(1, least(coalesce(p_limit, 12), 50));
$$;

-- Agregado de valores efetivamente pagos pelo próprio cliente (categorias e painel do cliente).
-- A tabela payments não é exposta ao papel cliente via RLS; a função devolve somente o total do próprio cliente.
create or replace function loyalty_client_spent(p_client_id uuid) returns int
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_spent int;
begin
  if p_client_id is null or app_role() <> 'client' or p_client_id <> app_client_id() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select coalesce(sum(p.amount_cents), 0)::int into v_spent
  from payments p
  join appointments a on a.id = p.appointment_id
  where a.client_id = p_client_id and p.status = 'paid';
  return v_spent;
end $$;

-- ----------------------------------------------------------------------------
-- 11. Permissões de tabelas (RLS habilitada e forçada em todas as novas tabelas)
-- ----------------------------------------------------------------------------
grant select on password_reset_tokens to vertice_app; -- acesso somente via funções (RLS sem políticas)

grant select, insert, update, delete on rewards to vertice_app;
grant select, update on reward_redemptions to vertice_app;
grant select on loyalty_transactions to vertice_app;
grant select, update on appointment_reviews to vertice_app;
grant select, update on review_reports to vertice_app;
grant select, insert, update, delete on availability_requests to vertice_app;

alter table password_reset_tokens enable row level security;
alter table password_reset_tokens force row level security;
alter table rewards enable row level security;
alter table rewards force row level security;
alter table reward_redemptions enable row level security;
alter table reward_redemptions force row level security;
alter table loyalty_transactions enable row level security;
alter table loyalty_transactions force row level security;
alter table appointment_reviews enable row level security;
alter table appointment_reviews force row level security;
alter table review_reports enable row level security;
alter table review_reports force row level security;
alter table availability_requests enable row level security;
alter table availability_requests force row level security;

-- rewards: catálogo público (ativos) e administração total
drop policy if exists rewards_public_select on rewards;
create policy rewards_public_select on rewards for select using (active = true or app_role() = 'admin');
drop policy if exists rewards_admin_all on rewards;
create policy rewards_admin_all on rewards for all using (app_role() = 'admin') with check (app_role() = 'admin');

-- reward_redemptions: cliente vê apenas os próprios resgates; admin gerencia
drop policy if exists reward_redemptions_client_select on reward_redemptions;
create policy reward_redemptions_client_select on reward_redemptions for select using (client_id = app_client_id());
drop policy if exists reward_redemptions_admin_all on reward_redemptions;
create policy reward_redemptions_admin_all on reward_redemptions for all using (app_role() = 'admin') with check (app_role() = 'admin');

-- loyalty_transactions: somente leitura (cliente vê o próprio extrato; admin vê tudo). Escrita apenas via funções.
drop policy if exists loyalty_transactions_client_select on loyalty_transactions;
create policy loyalty_transactions_client_select on loyalty_transactions for select using (client_id = app_client_id());
drop policy if exists loyalty_transactions_admin_select on loyalty_transactions;
create policy loyalty_transactions_admin_select on loyalty_transactions for select using (app_role() = 'admin');

-- appointment_reviews: cliente vê as próprias; barbeiro vê as recebidas; admin modera; público geral não acessa direto (usa funções)
drop policy if exists appointment_reviews_client_select on appointment_reviews;
create policy appointment_reviews_client_select on appointment_reviews for select using (client_id = app_client_id());
drop policy if exists appointment_reviews_barber_select on appointment_reviews;
create policy appointment_reviews_barber_select on appointment_reviews for select using (barber_id = app_barber_id());
drop policy if exists appointment_reviews_admin_all on appointment_reviews;
create policy appointment_reviews_admin_all on appointment_reviews for all using (app_role() = 'admin') with check (app_role() = 'admin');

-- review_reports: cliente vê as próprias denúncias; admin modera
drop policy if exists review_reports_client_select on review_reports;
create policy review_reports_client_select on review_reports for select using (reporter_client_id = app_client_id());
drop policy if exists review_reports_admin_all on review_reports;
create policy review_reports_admin_all on review_reports for all using (app_role() = 'admin') with check (app_role() = 'admin');

-- availability_requests: barbeiro vê e cria apenas as próprias; pode cancelar pendentes; admin aprova/recusa
drop policy if exists availability_requests_barber_select on availability_requests;
create policy availability_requests_barber_select on availability_requests for select using (barber_id = app_barber_id());
drop policy if exists availability_requests_barber_insert on availability_requests;
create policy availability_requests_barber_insert on availability_requests for insert
  with check (barber_id = app_barber_id() and status = 'pending' and reviewed_by is null and reviewed_at is null);
drop policy if exists availability_requests_barber_update on availability_requests;
create policy availability_requests_barber_update on availability_requests for update
  using (barber_id = app_barber_id() and status = 'pending')
  with check (barber_id = app_barber_id() and status in ('pending', 'cancelled') and reviewed_by is null);
drop policy if exists availability_requests_admin_all on availability_requests;
create policy availability_requests_admin_all on availability_requests for all using (app_role() = 'admin') with check (app_role() = 'admin');

-- ----------------------------------------------------------------------------
-- 12. Execução das funções (SECURITY DEFINER) apenas para o papel da aplicação
-- ----------------------------------------------------------------------------
revoke all on function loyalty_expire_points(uuid) from public;
revoke all on function loyalty_earn_for_payment(uuid) from public;
revoke all on function loyalty_reverse_for_payment(uuid) from public;
revoke all on function loyalty_adjust(uuid, int, text) from public;
revoke all on function loyalty_redeem_reward(uuid, text) from public;
revoke all on function loyalty_cancel_redemption(uuid, text) from public;
revoke all on function auth_password_reset_create(text, text, timestamptz) from public;
revoke all on function auth_password_reset_consume(text, text) from public;
revoke all on function create_appointment_review(uuid, int, int, text) from public;
revoke all on function report_review(uuid, text, text) from public;
revoke all on function public_shop_rating() from public;
revoke all on function public_barber_ratings() from public;
revoke all on function public_review_comments(int, uuid) from public;
revoke all on function loyalty_client_spent(uuid) from public;

grant execute on function loyalty_expire_points(uuid) to vertice_app;
grant execute on function loyalty_earn_for_payment(uuid) to vertice_app;
grant execute on function loyalty_reverse_for_payment(uuid) to vertice_app;
grant execute on function loyalty_adjust(uuid, int, text) to vertice_app;
grant execute on function loyalty_redeem_reward(uuid, text) to vertice_app;
grant execute on function loyalty_cancel_redemption(uuid, text) to vertice_app;
grant execute on function auth_password_reset_create(text, text, timestamptz) to vertice_app;
grant execute on function auth_password_reset_consume(text, text) to vertice_app;
grant execute on function create_appointment_review(uuid, int, int, text) to vertice_app;
grant execute on function report_review(uuid, text, text) to vertice_app;
grant execute on function public_shop_rating() to vertice_app;
grant execute on function public_barber_ratings() to vertice_app;
grant execute on function public_review_comments(int, uuid) to vertice_app;
grant execute on function loyalty_client_spent(uuid) to vertice_app;
