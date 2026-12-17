-- Corrige barber_create_service: services.description é NOT NULL (default ''),
-- então descrição vazia deve ser gravada como '' e não NULL.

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
