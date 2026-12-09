
-- ============================================================
-- NUTREMIO - CATALOGO UNIVERSAL DE ALIMENTOS
-- Esquema escalable, busqueda y seguridad.
-- Conserva los registros existentes.
-- ============================================================

create extension if not exists pg_trgm with schema public;

-- ============================================================
-- NORMALIZACION DE TEXTO
-- ============================================================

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

-- ============================================================
-- TABLA PRINCIPAL DEL CATALOGO
-- ============================================================

create table if not exists public.foods (
  id text primary key,
  canonical_key text not null unique,
  name text not null,
  category text not null,
  subcategory text not null,
  variety text not null,
  preparation_state text not null,
  preparation_label text not null,
  brand_name text,
  is_branded boolean not null default false,
  synonyms text[] not null default '{}',
  regional_names text[] not null default '{}',
  source text not null,
  source_id text not null,
  fdc_id integer,
  source_description text not null,
  reference_unit text not null default 'g',
  reference_amount numeric(8,2) not null default 100,
  calories numeric(8,2),
  protein numeric(8,2),
  carbohydrates numeric(8,2),
  fat numeric(8,2),
  saturated_fat numeric(8,2),
  monounsaturated_fat numeric(8,2),
  polyunsaturated_fat numeric(8,2),
  fiber numeric(8,2),
  sugars numeric(8,2),
  micronutrients jsonb not null default '{}'::jsonb,
  portions jsonb not null default '[]'::jsonb,
  notes text,
  search_text text not null,
  search_tsv tsvector generated always as (
    to_tsvector('simple', coalesce(search_text, ''))
  ) stored,
  incorporated_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ============================================================
-- CAMPOS ADICIONALES PARA EL CATALOGO UNIVERSAL
-- ============================================================

alter table public.foods
  add column if not exists name_es text,
  add column if not exists original_name text,
  add column if not exists original_language text,
  add column if not exists food_type text not null default 'generic',
  add column if not exists popularity_score integer not null default 0,
  add column if not exists is_recipe boolean not null default false;

-- Compatibilidad con registros anteriores.
update public.foods
set
  name_es = coalesce(nullif(name_es, ''), name),
  original_name = coalesce(nullif(original_name, ''), name),
  food_type = case
    when is_branded then 'branded'
    else coalesce(food_type, 'generic')
  end
where name_es is null
   or original_name is null
   or food_type is null;

alter table public.foods
  alter column name_es set not null;

-- ============================================================
-- ESTADOS DE PREPARACION
-- ============================================================

alter table public.foods
  drop constraint if exists foods_preparation_state_check;

alter table public.foods
  add constraint foods_preparation_state_check
  check (
    preparation_state in (
      'raw',
      'dry_raw',
      'cooked',
      'boiled',
      'steamed',
      'baked',
      'grilled',
      'roasted',
      'fried',
      'dried',
      'canned_drained',
      'canned_liquid',
      'frozen',
      'sprouted_raw',
      'fermented',
      'pickled',
      'smoked',
      'prepared'
    )
  );

-- ============================================================
-- TIPOS DE ALIMENTOS
-- ============================================================

alter table public.foods
  drop constraint if exists foods_food_type_check;

alter table public.foods
  add constraint foods_food_type_check
  check (
    food_type in (
      'generic',
      'ingredient',
      'branded',
      'prepared_food'
    )
  );

-- ============================================================
-- INDICES PARA BUSQUEDAS Y FILTROS
-- ============================================================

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

create index if not exists idx_foods_name_es
  on public.foods using gin (name_es gin_trgm_ops);

create index if not exists idx_foods_popularity
  on public.foods (popularity_score desc);

create index if not exists idx_foods_food_type
  on public.foods (food_type, is_branded);

-- ============================================================
-- SEGURIDAD DEL CATALOGO
-- ============================================================

alter table public.foods enable row level security;

revoke all on public.foods from anon;
grant select on public.foods to authenticated;

drop policy if exists "foods_select_authenticated" on public.foods;

create policy "foods_select_authenticated"
  on public.foods
  for select
  to authenticated
  using (true);

-- ============================================================
-- BUSQUEDA UNIVERSAL
-- Devuelve exclusivamente columnas de public.foods.
-- Prioriza genericos, ingredientes y despues marcas.
-- Busca nombres, variedades y sinonimos.
-- Excluye recetas.
-- ============================================================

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
  searchable as (
    select
      f.id,
      f.name_es,
      f.food_type,
      f.is_branded,
      f.popularity_score,
      public.normalize_food_text(
        concat_ws(
          ' ',
          f.name_es,
          f.name,
          f.original_name,
          f.variety,
          f.preparation_label,
          f.category,
          f.subcategory,
          f.brand_name,
          array_to_string(f.synonyms, ' '),
          array_to_string(f.regional_names, ' '),
          f.search_text
        )
      ) as all_search_text
    from public.foods f
    cross join params p
    where
      (p_category is null or f.category = p_category)
      and (p_state is null or f.preparation_state = p_state)
      and f.is_recipe = false
  ),
  matched as (
    select
      s.id,
      case
        when public.normalize_food_text(s.name_es) = p.q then 0
        when public.normalize_food_text(s.name_es) like p.q || '%' then 1
        when public.normalize_food_text(s.name_es) like '%' || p.q || '%' then 2
        else 3
      end as name_rank,
      case s.food_type
        when 'generic' then 0
        when 'ingredient' then 1
        when 'prepared_food' then 2
        when 'branded' then 3
        else 4
      end as type_rank,
      s.is_branded,
      s.popularity_score,
      public.similarity(s.all_search_text, p.q) as relevance
    from searchable s
    cross join params p
    where length(p.q) >= 2
      and (
        s.all_search_text like '%' || p.q || '%'
        or public.similarity(s.all_search_text, p.q) > 0.15
      )
  )
  select f.*
  from public.foods f
  inner join matched m on m.id = f.id
  order by
    m.name_rank,
    m.type_rank,
    m.is_branded asc,
    m.popularity_score desc,
    m.relevance desc,
    f.name_es asc
  limit (select lim from params);
$$;

revoke all on function public.search_foods(text, text, text, integer)
  from public, anon;

grant execute on function public.search_foods(text, text, text, integer)
  to authenticated;

-- ============================================================
-- REGISTRO DE ALIMENTOS CONSUMIDOS
-- No elimina registros anteriores.
-- ============================================================

create table if not exists public.food_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  food_name text not null,
  source text not null default 'usda',
  fdc_id integer,
  quantity_grams numeric(8,2) not null check (quantity_grams > 0),
  calories numeric(8,2),
  protein numeric(8,2),
  carbohydrates numeric(8,2),
  fat numeric(8,2),
  micronutrients jsonb not null default '{}'::jsonb,
  consumed_at timestamptz not null default now()
);

alter table public.food_entries
  add column if not exists food_id text,
  add column if not exists preparation_state text,
  add column if not exists variety text;

create index if not exists idx_food_entries_user_consumed
  on public.food_entries (user_id, consumed_at desc);

alter table public.food_entries enable row level security;

revoke all on public.food_entries from anon;

grant select, insert, update, delete
  on public.food_entries to authenticated;

drop policy if exists "food_entries_select_own" on public.food_entries;

create policy "food_entries_select_own"
  on public.food_entries
  for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "food_entries_insert_own" on public.food_entries;

create policy "food_entries_insert_own"
  on public.food_entries
  for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "food_entries_update_own" on public.food_entries;

create policy "food_entries_update_own"
  on public.food_entries
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "food_entries_delete_own" on public.food_entries;

create policy "food_entries_delete_own"
  on public.food_entries
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- ============================================================
-- FIN DEL ESQUEMA NUTREMIO
-- ============================================================
