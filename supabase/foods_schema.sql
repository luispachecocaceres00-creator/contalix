-- Ejecutar en Supabase: SQL Editor -> pegar -> Run.
-- Ampliación escalable del catálogo nutricional de Contalix (referencia Cronometer)
-- y compatibilidad segura con public.food_entries y políticas RLS existentes.

create extension if not exists pg_trgm;

-- Normalización inmutable (sin tildes, minúsculas) para búsquedas rápidas e indexables.
create or replace function public.normalize_food_text(input text)
returns text
language sql
immutable
as $$
  select trim(
    regexp_replace(
      translate(
        lower(coalesce(input, '')),
        'áéíóúüñàèìòùâêîôûäëïöüç',
        'aeiouunaeiouaeiouaeiouc'
      ),
      '\s+',
      ' ',
      'g'
    )
  );
$$;

create table if not exists public.foods (
  id                  text primary key,
  canonical_key       text not null unique,
  name                text not null,
  category            text not null,
  subcategory         text not null,
  variety             text not null,
  preparation_state   text not null check (
    preparation_state in (
      'dry_raw',
      'cooked',
      'canned_drained',
      'canned_liquid',
      'frozen',
      'sprouted_raw',
      'prepared'
    )
  ),
  preparation_label   text not null,
  brand_name          text,
  is_branded          boolean not null default false,
  synonyms            text[] not null default '{}',
  regional_names      text[] not null default '{}',
  source              text not null,
  source_id           text not null,
  fdc_id              integer,
  source_description  text not null,
  reference_unit      text not null default 'g',
  reference_amount    numeric(8,2) not null default 100 check (reference_amount > 0),
  calories            numeric(8,2) check (calories is null or calories >= 0),
  protein             numeric(8,2) check (protein is null or protein >= 0),
  carbohydrates       numeric(8,2) check (carbohydrates is null or carbohydrates >= 0),
  fat                 numeric(8,2) check (fat is null or fat >= 0),
  saturated_fat       numeric(8,2) check (saturated_fat is null or saturated_fat >= 0),
  monounsaturated_fat numeric(8,2) check (monounsaturated_fat is null or monounsaturated_fat >= 0),
  polyunsaturated_fat numeric(8,2) check (polyunsaturated_fat is null or polyunsaturated_fat >= 0),
  fiber               numeric(8,2) check (fiber is null or fiber >= 0),
  sugars              numeric(8,2) check (sugars is null or sugars >= 0),
  micronutrients      jsonb not null default '{}'::jsonb,
  portions            jsonb not null default '[]'::jsonb,
  notes               text,
  search_text         text not null,
  search_tsv          tsvector generated always as (
    to_tsvector('simple', coalesce(search_text, ''))
  ) stored,
  incorporated_at     timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index if not exists idx_foods_category_state
  on public.foods (category, subcategory, preparation_state);

create index if not exists idx_foods_fdc_id
  on public.foods (fdc_id)
  where fdc_id is not null;

create index if not exists idx_foods_brand_name
  on public.foods (brand_name)
  where brand_name is not null;

create index if not exists idx_foods_search_tsv
  on public.foods using gin (search_tsv);

create index if not exists idx_foods_search_trgm
  on public.foods using gin (search_text gin_trgm_ops);

-- Catálogo de solo lectura para usuarios autenticados (anon sin acceso).
alter table public.foods enable row level security;

revoke all on public.foods from anon;
grant select on public.foods to authenticated;

drop policy if exists "foods_select_authenticated" on public.foods;
create policy "foods_select_authenticated" on public.foods
  for select to authenticated using (true);

-- Búsqueda única, rápida y tolerante a tildes, sinónimos y nombres regionales.
create or replace function public.search_foods(
  p_query text,
  p_category text default null,
  p_state text default null,
  p_limit integer default 40
)
returns setof public.foods
language sql
stable
security invoker
set search_path = ''
as $$
  with params as (
    select
      public.normalize_food_text(p_query) as q,
      greatest(1, least(coalesce(p_limit, 40), 100)) as lim
  ),
  tokens as (
    select array_remove(regexp_split_to_array(q, '\s+'), '') as terms
    from params
  )
  select f.*
  from public.foods f
  cross join params p
  cross join tokens t
  where length(p.q) >= 2
    and (p_category is null or f.category = p_category)
    and (p_state is null or f.preparation_state = p_state)
    and (
      (
        cardinality(t.terms) > 0
        and not exists (
          select 1
          from unnest(t.terms) as term
          where f.search_text not like '%' || term || '%'
        )
      )
      or f.search_text % p.q
    )
  order by
    case when public.normalize_food_text(f.name) = p.q then 0 else 1 end,
    case when public.normalize_food_text(f.name) like p.q || '%' then 0 else 1 end,
    case when public.normalize_food_text(f.name) like '%' || p.q || '%' then 0 else 1 end,
    similarity(f.search_text, p.q) desc,
    f.is_branded asc,
    f.name asc
  limit (select lim from params);
$$;

revoke all on function public.search_foods(text, text, text, integer) from public, anon;
grant execute on function public.search_foods(text, text, text, integer) to authenticated;

-- Protección y compatibilidad para public.food_entries (no elimina filas existentes).
create table if not exists public.food_entries (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  food_name       text not null,
  source          text not null default 'usda',
  fdc_id          integer,
  quantity_grams  numeric(8,2) not null check (quantity_grams > 0),
  calories        numeric(8,2),
  protein         numeric(8,2),
  carbohydrates   numeric(8,2),
  fat             numeric(8,2),
  micronutrients  jsonb not null default '{}'::jsonb,
  consumed_at     timestamptz not null default now()
);

alter table public.food_entries
  add column if not exists food_id text,
  add column if not exists preparation_state text,
  add column if not exists variety text;

create index if not exists idx_food_entries_user_consumed
  on public.food_entries (user_id, consumed_at desc);

alter table public.food_entries enable row level security;

revoke all on public.food_entries from anon;
grant select, insert, update, delete on public.food_entries to authenticated;

drop policy if exists "food_entries_select_own" on public.food_entries;
create policy "food_entries_select_own" on public.food_entries
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "food_entries_insert_own" on public.food_entries;
create policy "food_entries_insert_own" on public.food_entries
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "food_entries_update_own" on public.food_entries;
create policy "food_entries_update_own" on public.food_entries
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "food_entries_delete_own" on public.food_entries;
create policy "food_entries_delete_own" on public.food_entries
  for delete to authenticated using (user_id = (select auth.uid()));
