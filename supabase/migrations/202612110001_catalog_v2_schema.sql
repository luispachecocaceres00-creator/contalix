-- ============================================================
-- NUTREMIO · Migración 1/4 · Catálogo universal v2 (esquema)
--
-- Qué hace (todo aditivo; no borra ni modifica datos nutricionales):
--   * Añade estado de revisión (aprobado / pendiente / duplicado / rechazado)
--     y nivel de verificación (curated / auto_rules / unverified).
--   * Añade trazabilidad: dataset de origen, categoría original, fecha de
--     publicación, método y confianza de la traducción, términos sin traducir.
--   * Añade un documento de búsqueda normalizado (mantenido por trigger) con
--     índice trigram, y una clave de identidad para evitar duplicados visibles.
--   * La política RLS de lectura pasa a mostrar SOLO alimentos aprobados
--     y que no sean recetas.
--   * Amplía la precisión decimal (numeric(8,2) -> numeric(12,3)) para no
--     perder micronutrientes pequeños. Ampliar la escala no altera valores.
--
-- Orden de ejecución: schema.sql -> foods_schema.sql -> migraciones anteriores (incluida 202612100001) -> esta migración V2.
-- Es idempotente: se puede ejecutar más de una vez.
-- ============================================================

begin;

create extension if not exists pg_trgm with schema public;

-- ------------------------------------------------------------
-- Normalización de texto (v2): minúsculas, sin tildes, signos -> espacio.
-- "Coca-Cola" -> "coca cola"; "pollo, pechuga" -> "pollo pechuga".
-- ------------------------------------------------------------
create or replace function public.normalize_food_text(input text)
returns text
language sql
immutable
parallel safe
as $$
  select trim(
    regexp_replace(
      regexp_replace(
        translate(
          lower(coalesce(input, '')),
          'áéíóúüñàèìòùâêîôûäëïöçãõ',
          'aeiouunaeiouaeiouaeioucao'
        ),
        '[^a-z0-9]+', ' ', 'g'
      ),
      '\s+', ' ', 'g'
    )
  );
$$;

-- ------------------------------------------------------------
-- Prioridad de fuentes (mayor = más fiable para alimentos genéricos).
-- ------------------------------------------------------------
create or replace function public.source_priority(p_dataset text)
returns integer
language sql
immutable
parallel safe
as $$
  select case p_dataset
    when 'curated_seed'       then 100
    when 'usda_foundation'    then 90
    when 'usda_sr_legacy'     then 80
    when 'ciqual'             then 75
    when 'usda_fndds'         then 60
    when 'open_food_facts'    then 40
    when 'usda_branded'       then 30
    else 10
  end;
$$;

-- ------------------------------------------------------------
-- Nuevo estado 'as_sold' («Tal como se vende»): aceites, harinas, sal, miel,
-- lácteos y otros alimentos cuya fuente no indica crudo/cocido.
-- ------------------------------------------------------------
alter table public.foods drop constraint if exists foods_preparation_state_check;
alter table public.foods add constraint foods_preparation_state_check
  check (preparation_state in (
    'raw','dry_raw','cooked','boiled','steamed','baked','grilled','roasted',
    'fried','dried','canned_drained','canned_liquid','frozen','sprouted_raw',
    'fermented','pickled','smoked','prepared','as_sold','unknown'
  ));

-- ------------------------------------------------------------
-- Columnas nuevas de public.foods
-- ------------------------------------------------------------
alter table public.foods
  add column if not exists review_status text not null default 'approved',
  add column if not exists verification_level text not null default 'unverified',
  add column if not exists locked boolean not null default false,
  add column if not exists source_dataset text,
  add column if not exists source_category text,
  add column if not exists source_publication_date date,
  add column if not exists translation_method text,
  add column if not exists translation_confidence numeric(3,2),
  add column if not exists unknown_terms text[] not null default '{}',
  add column if not exists nutrient_count smallint not null default 0,
  add column if not exists is_proxy_data boolean not null default false,
  add column if not exists identity_key text,
  add column if not exists name_normalized text,
  add column if not exists search_document text not null default '';

alter table public.foods drop constraint if exists foods_review_status_check;
alter table public.foods add constraint foods_review_status_check
  check (review_status in ('approved', 'pending_review', 'duplicate', 'rejected'));

alter table public.foods drop constraint if exists foods_verification_level_check;
alter table public.foods add constraint foods_verification_level_check
  check (verification_level in ('curated', 'auto_rules', 'unverified'));

alter table public.foods drop constraint if exists foods_translation_confidence_check;
alter table public.foods add constraint foods_translation_confidence_check
  check (translation_confidence is null
         or (translation_confidence >= 0 and translation_confidence <= 1));

-- Un alimento aprobado jamás puede ser una receta ni tener un nombre vacío.
alter table public.foods drop constraint if exists foods_approved_sane_check;
alter table public.foods add constraint foods_approved_sane_check
  check (review_status <> 'approved'
         or (is_recipe = false and length(btrim(name_es)) > 0));

-- ------------------------------------------------------------
-- Precisión decimal: numeric(8,2) -> numeric(12,3) (sin pérdida de datos).
-- ------------------------------------------------------------
alter table public.foods
  alter column calories            type numeric(12,3),
  alter column protein             type numeric(12,3),
  alter column carbohydrates       type numeric(12,3),
  alter column fat                 type numeric(12,3),
  alter column saturated_fat       type numeric(12,3),
  alter column monounsaturated_fat type numeric(12,3),
  alter column polyunsaturated_fat type numeric(12,3),
  alter column fiber               type numeric(12,3),
  alter column sugars              type numeric(12,3);

alter table public.food_entries
  alter column quantity_grams type numeric(12,2),
  alter column calories       type numeric(12,3),
  alter column protein        type numeric(12,3),
  alter column carbohydrates  type numeric(12,3),
  alter column fat            type numeric(12,3);

-- Rangos físicamente posibles por 100 g (protege contra errores de conversión).
alter table public.foods drop constraint if exists foods_nutrient_ranges_check;
alter table public.foods add constraint foods_nutrient_ranges_check
  check (
    (calories            is null or calories            between 0 and 1000) and
    (protein             is null or protein             between 0 and 100)  and
    (carbohydrates       is null or carbohydrates       between 0 and 100)  and
    (fat                 is null or fat                 between 0 and 100)  and
    (saturated_fat       is null or saturated_fat       between 0 and 100)  and
    (monounsaturated_fat is null or monounsaturated_fat between 0 and 100)  and
    (polyunsaturated_fat is null or polyunsaturated_fat between 0 and 100)  and
    (fiber               is null or fiber               between 0 and 100)  and
    (sugars              is null or sugars              between 0 and 100)
  );

-- ------------------------------------------------------------
-- Trigger: mantiene documento de búsqueda, clave de identidad y conteo
-- de nutrientes. Un solo lugar → las filas nunca quedan desincronizadas.
-- ------------------------------------------------------------
create or replace function public.foods_prepare_row()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  micro_count integer;
begin
  if new.name_es is null or btrim(new.name_es) = '' then
    new.name_es := new.name;
  end if;

  new.name_normalized := public.normalize_food_text(new.name_es);

  -- El documento de búsqueda es SOLO español: nombre, variedad, estado,
  -- categoría, marca, sinónimos y nombres regionales. No incluye el nombre
  -- original en inglés (el usuario busca en español).
  new.search_document := public.normalize_food_text(
    concat_ws(
      ' ',
      new.name_es,
      new.variety,
      new.preparation_label,
      new.category,
      new.subcategory,
      new.brand_name,
      array_to_string(new.synonyms, ' '),
      array_to_string(new.regional_names, ' ')
    )
  );
  new.search_text := new.search_document;

  new.identity_key := public.normalize_food_text(
    concat_ws('|', new.name_es, new.preparation_state, coalesce(new.brand_name, ''))
  );

  select count(*) into micro_count
  from jsonb_each(coalesce(new.micronutrients, '{}'::jsonb)) as e(k, v)
  where jsonb_typeof(e.v) = 'number';

  new.nutrient_count :=
    micro_count
    + (case when new.calories            is not null then 1 else 0 end)
    + (case when new.protein             is not null then 1 else 0 end)
    + (case when new.carbohydrates       is not null then 1 else 0 end)
    + (case when new.fat                 is not null then 1 else 0 end)
    + (case when new.saturated_fat       is not null then 1 else 0 end)
    + (case when new.monounsaturated_fat is not null then 1 else 0 end)
    + (case when new.polyunsaturated_fat is not null then 1 else 0 end)
    + (case when new.fiber               is not null then 1 else 0 end)
    + (case when new.sugars              is not null then 1 else 0 end);

  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;

  return new;
end;
$$;

drop trigger if exists trg_foods_prepare_row on public.foods;
create trigger trg_foods_prepare_row
  before insert or update on public.foods
  for each row execute function public.foods_prepare_row();

-- ------------------------------------------------------------
-- Backfill de filas existentes (las 57 legumbres semilla).
-- ------------------------------------------------------------
-- Solo los 57 IDs del catálogo local se consideran semillas curadas.
-- No asumir que todas las filas preexistentes de foods son semillas: podrían
-- ser importaciones antiguas o registros añadidos por la aplicación.
update public.foods
set source_dataset = case
      when source ilike '%Foundation%' then 'usda_foundation'
      when source ilike '%SR Legacy%'  then 'usda_sr_legacy'
      when source ilike '%FNDDS%'      then 'usda_fndds'
      when source ilike '%CIQUAL%'     then 'ciqual'
      else 'legacy_unclassified'
    end
where source_dataset is null;

update public.foods
set source_dataset = 'curated_seed',
    verification_level = 'curated',
    translation_method = coalesce(translation_method, 'manual'),
    locked = true
where id = any(array[
  'lentejas-verdes-secas',
  'lentejas-verdes-cocidas',
  'lentejas-pardinas-secas',
  'lentejas-pardinas-cocidas',
  'lentejas-marrones-secas',
  'lentejas-marrones-cocidas',
  'lentejas-negras-beluga-secas',
  'lentejas-negras-beluga-cocidas',
  'lentejas-rojas-secas',
  'lentejas-rojas-cocidas',
  'lentejas-amarillas-secas',
  'lentejas-amarillas-cocidas',
  'lentejas-germinadas-crudas',
  'porotos-negros-secos',
  'porotos-negros-cocidos',
  'porotos-negros-conserva',
  'porotos-blancos-secos',
  'porotos-blancos-cocidos',
  'porotos-blancos-conserva',
  'porotos-blancos-great-northern-secos',
  'porotos-rojos-kidney-secos',
  'porotos-rojos-kidney-cocidos',
  'porotos-rojos-kidney-conserva',
  'porotos-pintos-secos',
  'porotos-pintos-cocidos',
  'porotos-pintos-conserva',
  'porotos-mung-secos',
  'porotos-mung-cocidos',
  'brotes-poroto-mung-crudos',
  'porotos-aduki-secos',
  'porotos-aduki-cocidos',
  'porotos-cranberry-tortola-secos',
  'porotos-cranberry-tortola-cocidos',
  'porotos-caupi-ojo-negro-secos',
  'porotos-caupi-ojo-negro-cocidos',
  'porotos-lima-pallares-inmaduros-crudos',
  'porotos-refritos-conserva',
  'garbanzos-secos',
  'garbanzos-cocidos',
  'garbanzos-conserva-escurridos',
  'hummus-garbanzos-preparado',
  'arvejas-verdes-enteras-crudas',
  'arvejas-verdes-enteras-cocidas',
  'arvejas-verdes-congeladas',
  'arvejas-verdes-conserva-escurridas',
  'arvejas-verdes-partidas-secas',
  'arvejas-verdes-partidas-cocidas',
  'arvejas-amarillas-partidas-secas',
  'arvejas-amarillas-partidas-cocidas',
  'soya-grano-seco',
  'soya-grano-cocido',
  'edamame-soya-tierna-congelada',
  'edamame-soya-tierna-cocida',
  'habas-secas-crudas',
  'habas-secas-cocidas',
  'lupinos-altramuces-secos',
  'lupinos-altramuces-cocidos'
]::text[]);

-- Fuerza el trigger para rellenar search_document, identity_key, etc.
update public.foods set name_es = name_es;

-- Hallazgo de la auditoría: la semilla atribuye los MISMOS valores USDA a
-- variedades distintas (p. ej. lentejas verdes, pardinas, marrones y Beluga
-- comparten FDC 172420 «Lentils, raw»; rojas y amarillas comparten 174284).
-- No son valores inventados, pero tampoco son específicos de la variedad.
-- Se marcan como datos de referencia (proxy) para que la app pueda decirlo.
update public.foods f
set is_proxy_data = true
where f.source_dataset is not null
  and exists (
    select 1 from public.foods g
    where g.id <> f.id
      and g.source_dataset = f.source_dataset
      and g.source_id = f.source_id
  );

-- Las filas importadas antes de esta migración y aprobadas a mano están
-- protegidas: el importador solo puede completar nutrientes vacíos.
-- Las semillas curadas se bloquean explícitamente por sus 57 IDs conocidos.
-- No bloquear indiscriminadamente registros legacy.

-- ------------------------------------------------------------
-- Índices
-- ------------------------------------------------------------
-- (Sustituyen al índice trigram sobre search_text, que ya no se usa.)
drop index if exists public.idx_foods_search_trgm;

create index if not exists idx_foods_search_document_trgm
  on public.foods using gin (search_document gin_trgm_ops);

create index if not exists idx_foods_name_normalized_trgm
  on public.foods using gin (name_normalized gin_trgm_ops);

create index if not exists idx_foods_identity_key
  on public.foods (identity_key);

create index if not exists idx_foods_review_status
  on public.foods (review_status)
  where review_status <> 'approved';

-- Única por (dataset, id de origen) para filas importadas automáticamente.
-- Las filas curadas (locked) y legacy sin dataset fiable quedan fuera: pueden
-- compartir IDs de origen de proveedores distintos y no deben bloquear la migración.
create unique index if not exists uq_foods_source_dataset_id
  on public.foods (source_dataset, source_id)
  where source_dataset is not null
    and source_dataset <> 'legacy_unclassified'
    and locked = false;

create index if not exists idx_foods_source_dataset_id
  on public.foods (source_dataset, source_id);

-- ------------------------------------------------------------
-- RLS: los usuarios solo ven alimentos aprobados y que no sean recetas.
-- ------------------------------------------------------------
drop policy if exists "foods_select_authenticated" on public.foods;
drop policy if exists "foods_select_approved" on public.foods;

create policy "foods_select_approved"
  on public.foods
  for select
  to authenticated
  using (review_status = 'approved' and is_recipe = false);

-- Defensa en profundidad: el catálogo es de solo lectura para la app.
revoke insert, update, delete, truncate on public.foods from anon, authenticated;
revoke all on public.foods from anon;
grant select on public.foods to authenticated;

-- ------------------------------------------------------------
-- food_entries: columnas de trazabilidad (ya podían existir por la
-- migración anterior; se repite aquí para que el orden no importe).
-- ------------------------------------------------------------
alter table public.food_entries
  add column if not exists food_id text,
  add column if not exists preparation_state text,
  add column if not exists variety text,
  add column if not exists source_id text,
  add column if not exists source_description text;

alter table public.food_entries drop constraint if exists food_entries_micronutrients_object;
alter table public.food_entries add constraint food_entries_micronutrients_object
  check (jsonb_typeof(micronutrients) = 'object');

alter table public.food_entries drop constraint if exists food_entries_quantity_sane;
alter table public.food_entries add constraint food_entries_quantity_sane
  check (quantity_grams > 0 and quantity_grams <= 100000);

commit;
