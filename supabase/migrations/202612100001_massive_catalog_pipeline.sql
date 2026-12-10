-- ============================================================
-- NUTREMIO - MIGRACION CATÁLOGO MASIVO Y TRAZABILIDAD
-- Aditiva y no destructiva: conserva registros existentes.
-- ============================================================

alter table public.foods
  add column if not exists barcode text,
  add column if not exists dataset text,
  add column if not exists cholesterol numeric(8,2),
  add column if not exists salt numeric(8,2),
  add column if not exists completeness_score integer not null default 0,
  add column if not exists completeness_level text not null default 'basic',
  add column if not exists quality_score integer not null default 0,
  add column if not exists quality_flags text[] not null default '{}',
  add column if not exists translation_status text not null default 'verified',
  add column if not exists source_updated_at timestamptz,
  add column if not exists external_refs jsonb not null default '[]'::jsonb;

-- Permitir también 'unknown' para productos envasados sin estado explícito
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
      'prepared',
      'unknown'
    )
  );

alter table public.foods
  drop constraint if exists foods_completeness_level_check;

alter table public.foods
  add constraint foods_completeness_level_check
  check (
    completeness_level in (
      'complete',
      'high',
      'medium',
      'basic',
      'minimal'
    )
  );

alter table public.foods
  drop constraint if exists foods_translation_status_check;

alter table public.foods
  add constraint foods_translation_status_check
  check (
    translation_status in (
      'verified',
      'translated',
      'needs_review',
      'untranslated'
    )
  );

-- Backfill seguro para registros existentes
update public.foods
set
  dataset = coalesce(
    dataset,
    case
      when source ilike '%Foundation%' then 'foundation'
      when source ilike '%SR Legacy%' then 'sr_legacy'
      when source ilike '%FNDDS%' then 'fndds'
      when source ilike '%Branded%' then 'branded'
      when source ilike '%Open Food Facts%' then 'openfoodfacts'
      when source ilike '%CIQUAL%' then 'local_curated'
      else 'local_curated'
    end
  ),
  translation_status = coalesce(nullif(translation_status, ''), 'verified'),
  completeness_score = case
    when completeness_score > 0 then completeness_score
    else least(
      100,
      (case when calories is not null then 15 else 0 end)
      + (case when protein is not null then 10 else 0 end)
      + (case when carbohydrates is not null then 10 else 0 end)
      + (case when fat is not null then 10 else 0 end)
      + (case when fiber is not null then 5 else 0 end)
      + (case when sugars is not null then 5 else 0 end)
      + (case when saturated_fat is not null then 5 else 0 end)
      + least(40, coalesce((select count(*)::integer * 2 from jsonb_object_keys(micronutrients)), 0))
    )
  end,
  quality_score = case
    when quality_score > 0 then quality_score
    else 85
  end
where dataset is null
   or completeness_score = 0
   or quality_score = 0;

update public.foods
set completeness_level = case
  when completeness_score >= 85 then 'complete'
  when completeness_score >= 65 then 'high'
  when completeness_score >= 45 then 'medium'
  when completeness_score >= 25 then 'basic'
  else 'minimal'
end
where completeness_level = 'basic' and completeness_score > 0;

-- Índices para escala masiva (hundreds of thousands / millions)
create index if not exists idx_foods_barcode
  on public.foods (barcode)
  where barcode is not null;

create index if not exists idx_foods_dataset
  on public.foods (dataset);

create index if not exists idx_foods_category_only
  on public.foods (category);

create index if not exists idx_foods_translation_status
  on public.foods (translation_status)
  where translation_status in ('verified', 'translated');

create index if not exists idx_foods_completeness
  on public.foods (completeness_score desc, quality_score desc);

-- ============================================================
-- TABLAS DE OBSERVABILIDAD, CHECKPOINTS Y AUDITORIA DE IMPORTACION
-- ============================================================

create table if not exists public.food_import_runs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  dataset text not null,
  mode text not null default 'api',
  status text not null default 'running',
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  total_discovered integer not null default 0,
  processed integer not null default 0,
  imported integer not null default 0,
  updated integer not null default 0,
  duplicates integer not null default 0,
  discarded integer not null default 0,
  errors integer not null default 0,
  last_error text,
  metadata jsonb not null default '{}'::jsonb
);

create table if not exists public.food_import_checkpoints (
  source text not null,
  dataset text not null,
  partition_key text not null default 'default',
  run_id uuid references public.food_import_runs(id) on delete set null,
  current_page integer not null default 0,
  page_size integer not null default 200,
  cursor text,
  last_source_id text,
  total_pages integer,
  total_items integer,
  processed_count integer not null default 0,
  completed boolean not null default false,
  updated_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  primary key (source, dataset, partition_key)
);

create table if not exists public.food_import_discarded (
  id bigserial primary key,
  run_id uuid references public.food_import_runs(id) on delete set null,
  source text not null,
  dataset text not null,
  source_id text,
  original_name text,
  reason text not null,
  raw_category text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_food_import_discarded_run
  on public.food_import_discarded (run_id, reason);

alter table public.food_import_runs enable row level security;
alter table public.food_import_checkpoints enable row level security;
alter table public.food_import_discarded enable row level security;

revoke all on public.food_import_runs from anon, authenticated;
revoke all on public.food_import_checkpoints from anon, authenticated;
revoke all on public.food_import_discarded from anon, authenticated;

-- Estadísticas agregadas de solo lectura para usuarios autenticados (sin datos sensibles)
create or replace function public.get_catalog_stats()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'total_foods', (select count(*) from public.foods),
    'searchable_spanish_foods', (
      select count(*)
      from public.foods
      where is_recipe = false
        and translation_status in ('verified', 'translated')
    ),
    'untranslated_or_review', (
      select count(*)
      from public.foods
      where translation_status in ('needs_review', 'untranslated')
    ),
    'by_dataset', coalesce((
      select jsonb_object_agg(coalesce(dataset, 'unknown'), cnt)
      from (
        select dataset, count(*) as cnt
        from public.foods
        group by dataset
      ) s
    ), '{}'::jsonb),
    'by_category', coalesce((
      select jsonb_object_agg(category, cnt)
      from (
        select category, count(*) as cnt
        from public.foods
        where is_recipe = false
          and translation_status in ('verified', 'translated')
        group by category
      ) c
    ), '{}'::jsonb),
    'by_completeness', coalesce((
      select jsonb_object_agg(completeness_level, cnt)
      from (
        select completeness_level, count(*) as cnt
        from public.foods
        group by completeness_level
      ) q
    ), '{}'::jsonb)
  );
$$;

revoke all on function public.get_catalog_stats() from public, anon;
grant execute on function public.get_catalog_stats() to authenticated;

-- ============================================================
-- BUSQUEDA UNIVERSAL OPTIMIZADA PARA CATALOGO MASIVO
-- Usa índices GIN (search_tsv y trigram), excluye recetas y
-- excluye nombres no traducidos en inglés.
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
      greatest(1, least(coalesce(p_limit, 40), 100)) as lim,
      nullif(trim(coalesce(p_category, '')), '') as cat,
      nullif(trim(coalesce(p_state, '')), '') as st
  ),
  tsq as (
    select
      q,
      lim,
      cat,
      st,
      websearch_to_tsquery('simple', q) as query_ts
    from params
  ),
  candidates as (
    select f.*
    from public.foods f
    cross join tsq p
    where
      f.is_recipe = false
      and f.translation_status in ('verified', 'translated')
      and (p.cat is null or f.category = p.cat)
      and (p.st is null or f.preparation_state = p.st)
      and (
        (length(p.q) >= 2 and (
          f.search_tsv @@ p.query_ts
          or f.name_es ilike '%' || p.q || '%'
          or f.search_text like '%' || p.q || '%'
        ))
        or (length(p.q) = 0 and p.cat is not null)
      )
    limit 400
  ),
  ranked as (
    select
      c.*,
      case
        when p.q = '' then 2
        when public.normalize_food_text(c.name_es) = p.q then 0
        when public.normalize_food_text(c.name_es) like p.q || '%' then 1
        when public.normalize_food_text(c.name_es) like '%' || p.q || '%' then 2
        else 3
      end as name_rank,
      case c.food_type
        when 'generic' then 0
        when 'ingredient' then 1
        when 'prepared_food' then 2
        when 'branded' then 3
        else 4
      end as type_rank,
      case
        when p.q = '' then 1.0
        else public.similarity(public.normalize_food_text(c.name_es), p.q)
      end as relevance
    from candidates c
    cross join params p
  )
  select
    id, canonical_key, name, category, subcategory, variety,
    preparation_state, preparation_label, brand_name, is_branded,
    synonyms, regional_names, source, source_id, fdc_id,
    source_description, reference_unit, reference_amount,
    calories, protein, carbohydrates, fat,
    saturated_fat, monounsaturated_fat, polyunsaturated_fat,
    fiber, sugars, micronutrients, portions, notes,
    search_text, search_tsv, incorporated_at, updated_at,
    name_es, original_name, original_language, food_type,
    popularity_score, is_recipe, barcode, dataset,
    cholesterol, salt, completeness_score, completeness_level,
    quality_score, quality_flags, translation_status,
    source_updated_at, external_refs
  from ranked
  order by
    name_rank asc,
    type_rank asc,
    is_branded asc,
    completeness_score desc,
    quality_score desc,
    popularity_score desc,
    relevance desc,
    name_es asc
  limit (select lim from params);
$$;

revoke all on function public.search_foods(text, text, text, integer)
  from public, anon;

grant execute on function public.search_foods(text, text, text, integer)
  to authenticated;
