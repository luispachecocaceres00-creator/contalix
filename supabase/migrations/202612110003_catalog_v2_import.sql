-- ============================================================
-- NUTREMIO · Migración 3/4 · Infraestructura de importación
--
--   import_jobs        Un trabajo por fuente: cursor, estadísticas, "lease"
--                      para impedir ejecuciones simultáneas. Hace el proceso
--                      REANUDABLE.
--   food_import_log    Alimentos descartados / pendientes / duplicados, con el
--                      motivo y los términos sin traducir (para ampliar el
--                      glosario). Una fila por (dataset, id de origen).
--   import_upsert_foods(jsonb)
--                      Inserción IDEMPOTENTE por lotes que NUNCA sobrescribe
--                      datos nutricionales válidos:
--                        - nutriente existente no nulo  -> se conserva
--                        - nutriente existente nulo     -> se completa
--                        - micronutrientes              -> solo se añaden claves nuevas
--                        - filas curadas / locked       -> nunca cambian de nombre
--                        - pending_review + nueva clasificación aprobada -> se promueve
--                        - mismo identity_key que uno aprobado -> 'duplicate' (oculto)
--
-- Todo es accesible SOLO con service_role (Edge Functions). Ni anon ni
-- authenticated pueden leer ni escribir estas tablas.
-- ============================================================

begin;

-- ------------------------------------------------------------
-- import_jobs
-- ------------------------------------------------------------
create table if not exists public.import_jobs (
  job_key        text primary key,
  source_dataset text not null,
  status         text not null default 'pending'
                 check (status in ('pending','running','paused','rate_limited','completed','failed')),
  params         jsonb not null default '{}'::jsonb,
  cursor         jsonb not null default '{}'::jsonb,
  stats          jsonb not null default '{}'::jsonb,
  last_error     text,
  lease_until    timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  finished_at    timestamptz
);

-- ------------------------------------------------------------
-- food_import_log
-- ------------------------------------------------------------
create table if not exists public.food_import_log (
  source_dataset text not null,
  source_id      text not null,
  original_name  text,
  outcome        text not null
                 check (outcome in ('rejected','pending_review','duplicate','error')),
  reason         text not null,
  unknown_terms  text[] not null default '{}',
  job_key        text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  primary key (source_dataset, source_id)
);

create index if not exists idx_food_import_log_outcome
  on public.food_import_log (outcome, source_dataset);

alter table public.import_jobs     enable row level security;
alter table public.food_import_log enable row level security;
alter table public.import_jobs     force row level security;
alter table public.food_import_log force row level security;

revoke all on public.import_jobs     from public, anon, authenticated;
revoke all on public.food_import_log from public, anon, authenticated;
grant select, insert, update, delete on public.import_jobs     to service_role;
grant select, insert, update, delete on public.food_import_log to service_role;

-- service_role evita RLS por atributo BYPASSRLS; la política explícita
-- documenta la intención y funciona aunque ese atributo cambie.
drop policy if exists import_jobs_service on public.import_jobs;
create policy import_jobs_service on public.import_jobs
  for all to service_role using (true) with check (true);
drop policy if exists food_import_log_service on public.food_import_log;
create policy food_import_log_service on public.food_import_log
  for all to service_role using (true) with check (true);

-- ------------------------------------------------------------
-- Vistas de apoyo (solo service_role)
-- ------------------------------------------------------------
create or replace view public.import_unknown_terms
  with (security_invoker = true) as
select term, count(*) as foods
from public.food_import_log l, unnest(l.unknown_terms) as term
where l.outcome = 'pending_review'
group by term
order by foods desc, term;

create or replace view public.catalog_coverage
  with (security_invoker = true) as
select source_dataset, category, review_status, verification_level, count(*) as foods
from public.foods
group by source_dataset, category, review_status, verification_level
order by source_dataset, category, review_status;

revoke all on public.import_unknown_terms from public, anon, authenticated;
revoke all on public.catalog_coverage     from public, anon, authenticated;
grant select on public.import_unknown_terms to service_role;
grant select on public.catalog_coverage     to service_role;

-- ------------------------------------------------------------
-- Lease: evita dos ejecuciones simultáneas del mismo trabajo.
-- ------------------------------------------------------------
create or replace function public.import_acquire_lease(
  p_job_key text,
  p_source_dataset text,
  p_seconds integer default 150
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  insert into public.import_jobs (job_key, source_dataset, status, lease_until)
  values (p_job_key, p_source_dataset, 'running',
          now() + make_interval(secs => p_seconds))
  on conflict (job_key) do update
    set lease_until = now() + make_interval(secs => p_seconds),
        status = case when public.import_jobs.status = 'completed'
                      then 'completed' else 'running' end,
        updated_at = now()
    where public.import_jobs.lease_until is null
       or public.import_jobs.lease_until < now();
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

-- ------------------------------------------------------------
-- Upsert idempotente por lotes
-- ------------------------------------------------------------
create or replace function public.import_upsert_foods(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r            jsonb;
  e            public.foods%rowtype;
  v_found      boolean;
  v_status     text;
  v_identity   text;
  v_micro_new  jsonb;
  v_before     jsonb;
  v_after      jsonb;
  v_ins_ok     integer := 0;
  v_ins_pend   integer := 0;
  v_ins_dup    integer := 0;
  v_filled     integer := 0;
  v_promoted   integer := 0;
  v_unchanged  integer := 0;
  v_errors     jsonb   := '[]'::jsonb;
  v_ids_in     jsonb   := '[]'::jsonb;
  v_pending_ids jsonb  := '[]'::jsonb;
  v_duplicate_ids jsonb := '[]'::jsonb;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'p_rows debe ser un arreglo JSON';
  end if;
  if jsonb_array_length(p_rows) > 500 then
    raise exception 'Máximo 500 filas por llamada';
  end if;

  for r in select value from jsonb_array_elements(p_rows) loop
    begin
      -- Campos obligatorios.
      if coalesce(r->>'id','') = '' or coalesce(r->>'canonical_key','') = ''
         or coalesce(r->>'name_es','') = '' or coalesce(r->>'source_dataset','') = ''
         or coalesce(r->>'source_id','') = '' then
        raise exception 'Faltan campos obligatorios (id, canonical_key, name_es, source_dataset, source_id)';
      end if;
      if r->>'review_status' not in ('approved','pending_review') then
        raise exception 'review_status de importación debe ser approved o pending_review';
      end if;

      -- Un FDC ID compartido por semillas curadas representa una referencia proxy.
      -- No crear una segunda fila USDA: Python aplica la misma regla en su checkpoint.
      if r->>'source_dataset' <> 'curated_seed'
         and nullif(r->>'fdc_id','') is not null
         and exists (
           select 1 from public.foods curated
           where curated.source_dataset = 'curated_seed'
             and curated.fdc_id = (r->>'fdc_id')::integer
         ) then
        v_ins_dup := v_ins_dup + 1;
        insert into public.food_import_log (
          source_dataset, source_id, original_name, outcome, reason, unknown_terms
        ) values (
          r->>'source_dataset', r->>'source_id',
          coalesce(r->>'original_name', r->>'name_es'),
          'duplicate', 'El FDC ID ya está representado por una semilla curada.',
          case when jsonb_typeof(r->'unknown_terms') = 'array' then array(select jsonb_array_elements_text(r->'unknown_terms')) else '{}'::text[] end
        )
        on conflict (source_dataset, source_id) do update set
          original_name = excluded.original_name,
          outcome = excluded.outcome,
          reason = excluded.reason,
          unknown_terms = excluded.unknown_terms,
          updated_at = now();
        v_ids_in := v_ids_in || to_jsonb(r->>'source_id');
        v_duplicate_ids := v_duplicate_ids || to_jsonb(r->>'source_id');
        continue;
      end if;

      -- ¿Existe ya? Por origen, por FDC ID, por id o por clave canónica.
      select f.* into e
      from public.foods f
      where (
           (r->>'source_dataset' <> 'curated_seed'
            and f.source_dataset = r->>'source_dataset'
            and f.source_id = r->>'source_id')
         or (r->>'source_dataset' <> 'curated_seed'
            and f.source_dataset <> 'curated_seed'
            and nullif(r->>'fdc_id','') is not null
            and f.fdc_id = (r->>'fdc_id')::integer)
         or f.id = r->>'id'
         or f.canonical_key = r->>'canonical_key'
      )
      order by f.locked desc, (f.verification_level = 'curated') desc, f.id
      limit 1;
      v_found := found;

      v_micro_new := coalesce(r->'micronutrients', '{}'::jsonb);

      if v_found then
        v_before := to_jsonb(e) - 'updated_at' - 'search_tsv';

        -- Micronutrientes: solo claves que aún no existen.
        v_micro_new := v_micro_new - coalesce(
          (select array_agg(keys.key)
             from jsonb_object_keys(e.micronutrients) as keys(key)),
          '{}'::text[]);

        if e.review_status = 'pending_review'
           and e.locked = false
           and public.source_priority(r->>'source_dataset') >= public.source_priority(e.source_dataset) then
          -- Reclasificación permitida mientras siga pendiente y la fuente entrante tenga
          -- prioridad igual o superior; una fuente inferior solo puede completar vacíos.
          update public.foods set
            name = r->>'name_es',
            name_es = r->>'name_es',
            category = r->>'category',
            subcategory = r->>'subcategory',
            variety = r->>'variety',
            preparation_state = r->>'preparation_state',
            preparation_label = r->>'preparation_label',
            food_type = coalesce(r->>'food_type', food_type),
            synonyms = array(select jsonb_array_elements_text(coalesce(r->'synonyms','[]'::jsonb))),
            regional_names = array(select jsonb_array_elements_text(coalesce(r->'regional_names','[]'::jsonb))),
            review_status = r->>'review_status',
            verification_level = coalesce(r->>'verification_level', verification_level),
            translation_method = r->>'translation_method',
            translation_confidence = (r->>'translation_confidence')::numeric,
            unknown_terms = case when jsonb_typeof(r->'unknown_terms') = 'array' then array(select jsonb_array_elements_text(r->'unknown_terms')) else '{}'::text[] end,
            calories = coalesce(calories, (r->>'calories')::numeric),
            protein = coalesce(protein, (r->>'protein')::numeric),
            carbohydrates = coalesce(carbohydrates, (r->>'carbohydrates')::numeric),
            fat = coalesce(fat, (r->>'fat')::numeric),
            saturated_fat = coalesce(saturated_fat, (r->>'saturated_fat')::numeric),
            monounsaturated_fat = coalesce(monounsaturated_fat, (r->>'monounsaturated_fat')::numeric),
            polyunsaturated_fat = coalesce(polyunsaturated_fat, (r->>'polyunsaturated_fat')::numeric),
            fiber = coalesce(fiber, (r->>'fiber')::numeric),
            sugars = coalesce(sugars, (r->>'sugars')::numeric),
            micronutrients = micronutrients || v_micro_new,
            portions = case when jsonb_array_length(portions) = 0
                            then coalesce(r->'portions', '[]'::jsonb) else portions end
          where id = e.id;
        else
          -- Aprobada / curada / bloqueada / duplicada: SOLO completar vacíos.
          update public.foods set
            calories = coalesce(calories, (r->>'calories')::numeric),
            protein = coalesce(protein, (r->>'protein')::numeric),
            carbohydrates = coalesce(carbohydrates, (r->>'carbohydrates')::numeric),
            fat = coalesce(fat, (r->>'fat')::numeric),
            saturated_fat = coalesce(saturated_fat, (r->>'saturated_fat')::numeric),
            monounsaturated_fat = coalesce(monounsaturated_fat, (r->>'monounsaturated_fat')::numeric),
            polyunsaturated_fat = coalesce(polyunsaturated_fat, (r->>'polyunsaturated_fat')::numeric),
            fiber = coalesce(fiber, (r->>'fiber')::numeric),
            sugars = coalesce(sugars, (r->>'sugars')::numeric),
            micronutrients = micronutrients || v_micro_new,
            portions = case when jsonb_array_length(portions) = 0
                            then coalesce(r->'portions', '[]'::jsonb) else portions end,
            fdc_id = coalesce(fdc_id, nullif(r->>'fdc_id','')::integer),
            source_publication_date = coalesce(source_publication_date,
                                               nullif(r->>'source_publication_date','')::date)
          where id = e.id;
        end if;

        select to_jsonb(f) - 'updated_at' - 'search_tsv' into v_after
        from public.foods f where f.id = e.id;

        if v_after is not distinct from v_before then
          v_unchanged := v_unchanged + 1;
        elsif e.review_status = 'pending_review' and v_after->>'review_status' = 'approved' then
          v_promoted := v_promoted + 1;
        else
          v_filled := v_filled + 1;
        end if;

        if v_after->>'review_status' = 'pending_review' then
          v_pending_ids := v_pending_ids || to_jsonb(r->>'source_id');
          insert into public.food_import_log (
            source_dataset, source_id, original_name, outcome, reason, unknown_terms
          ) values (
            r->>'source_dataset', r->>'source_id',
            coalesce(r->>'original_name', r->>'name_es'),
            'pending_review', 'El alimento sigue pendiente de revisión automática.',
            case when jsonb_typeof(r->'unknown_terms') = 'array' then array(select jsonb_array_elements_text(r->'unknown_terms')) else '{}'::text[] end
          )
          on conflict (source_dataset, source_id) do update set
            original_name = excluded.original_name,
            outcome = excluded.outcome,
            reason = excluded.reason,
            unknown_terms = excluded.unknown_terms,
            updated_at = now();
        elsif v_after->>'review_status' = 'duplicate' then
          v_duplicate_ids := v_duplicate_ids || to_jsonb(r->>'source_id');
          insert into public.food_import_log (
            source_dataset, source_id, original_name, outcome, reason, unknown_terms
          ) values (
            r->>'source_dataset', r->>'source_id',
            coalesce(r->>'original_name', r->>'name_es'),
            'duplicate', 'La fila ya está clasificada como duplicada.',
            case when jsonb_typeof(r->'unknown_terms') = 'array' then array(select jsonb_array_elements_text(r->'unknown_terms')) else '{}'::text[] end
          )
          on conflict (source_dataset, source_id) do update set
            original_name = excluded.original_name,
            outcome = excluded.outcome,
            reason = excluded.reason,
            unknown_terms = excluded.unknown_terms,
            updated_at = now();
        else
          delete from public.food_import_log
          where source_dataset = r->>'source_dataset'
            and source_id = r->>'source_id';
        end if;

        v_ids_in := v_ids_in || to_jsonb(r->>'source_id');
      else
        v_status := r->>'review_status';
        v_identity := public.normalize_food_text(
          concat_ws('|', r->>'name_es', r->>'preparation_state', coalesce(r->>'brand_name',''))
        );

        -- Mismo alimento visible ya aprobado -> esta copia queda oculta.
        if v_status = 'approved' and exists (
          select 1 from public.foods
          where identity_key = v_identity and review_status = 'approved'
        ) then
          v_status := 'duplicate';
        end if;

        insert into public.foods (
          id, canonical_key, name, name_es, original_name, original_language,
          food_type, popularity_score, is_recipe,
          category, subcategory, variety, preparation_state, preparation_label,
          brand_name, is_branded, synonyms, regional_names,
          source, source_id, source_dataset, fdc_id, source_description,
          source_category, source_publication_date,
          reference_unit, reference_amount,
          calories, protein, carbohydrates, fat, saturated_fat,
          monounsaturated_fat, polyunsaturated_fat, fiber, sugars,
          micronutrients, portions, notes, search_text,
          review_status, verification_level, locked, is_proxy_data,
          translation_method, translation_confidence, unknown_terms
        ) values (
          r->>'id', r->>'canonical_key', r->>'name_es', r->>'name_es',
          r->>'original_name', coalesce(r->>'original_language', 'en'),
          coalesce(r->>'food_type', 'generic'),
          coalesce((r->>'popularity_score')::integer, 0),
          coalesce((r->>'is_recipe')::boolean, false),
          r->>'category', r->>'subcategory', r->>'variety',
          r->>'preparation_state', r->>'preparation_label',
          nullif(r->>'brand_name',''), coalesce((r->>'is_branded')::boolean, false),
          array(select jsonb_array_elements_text(coalesce(r->'synonyms','[]'::jsonb))),
          array(select jsonb_array_elements_text(coalesce(r->'regional_names','[]'::jsonb))),
          r->>'source', r->>'source_id', r->>'source_dataset',
          nullif(r->>'fdc_id','')::integer,
          coalesce(r->>'source_description', r->>'original_name', r->>'name_es'),
          r->>'source_category', nullif(r->>'source_publication_date','')::date,
          coalesce(r->>'reference_unit', 'g'),
          coalesce((r->>'reference_amount')::numeric, 100),
          (r->>'calories')::numeric, (r->>'protein')::numeric,
          (r->>'carbohydrates')::numeric, (r->>'fat')::numeric,
          (r->>'saturated_fat')::numeric, (r->>'monounsaturated_fat')::numeric,
          (r->>'polyunsaturated_fat')::numeric, (r->>'fiber')::numeric,
          (r->>'sugars')::numeric,
          v_micro_new, coalesce(r->'portions', '[]'::jsonb),
          r->>'notes', '',
          v_status,
          case when r->>'source_dataset' = 'curated_seed' then 'curated'
               else coalesce(r->>'verification_level', 'unverified') end,
          (r->>'source_dataset' = 'curated_seed'),
          coalesce((r->>'is_proxy_data')::boolean, false),
          r->>'translation_method', (r->>'translation_confidence')::numeric,
          case when jsonb_typeof(r->'unknown_terms') = 'array' then array(select jsonb_array_elements_text(r->'unknown_terms')) else '{}'::text[] end
        );

        if v_status = 'approved' then v_ins_ok := v_ins_ok + 1;
        elsif v_status = 'duplicate' then
          v_ins_dup := v_ins_dup + 1;
          v_duplicate_ids := v_duplicate_ids || to_jsonb(r->>'source_id');
        else
          v_ins_pend := v_ins_pend + 1;
          v_pending_ids := v_pending_ids || to_jsonb(r->>'source_id');
        end if;

        if v_status in ('pending_review', 'duplicate') then
          insert into public.food_import_log (
            source_dataset, source_id, original_name, outcome, reason, unknown_terms
          ) values (
            r->>'source_dataset', r->>'source_id',
            coalesce(r->>'original_name', r->>'name_es'),
            v_status,
            case when v_status = 'duplicate'
                 then 'La clave de identidad ya existe en otro alimento aprobado.'
                 else 'El clasificador dejó el alimento pendiente de revisión.' end,
            case when jsonb_typeof(r->'unknown_terms') = 'array' then array(select jsonb_array_elements_text(r->'unknown_terms')) else '{}'::text[] end
          )
          on conflict (source_dataset, source_id) do update set
            original_name = excluded.original_name,
            outcome = excluded.outcome,
            reason = excluded.reason,
            unknown_terms = excluded.unknown_terms,
            updated_at = now();
        end if;

        v_ids_in := v_ids_in || to_jsonb(r->>'source_id');
      end if;

    exception when others then
      insert into public.food_import_log (
        source_dataset, source_id, original_name, outcome, reason, unknown_terms
      ) values (
        coalesce(r->>'source_dataset', 'unknown'),
        coalesce(r->>'source_id', md5(r::text)),
        coalesce(r->>'original_name', r->>'name_es'),
        'error', sqlerrm,
        case when jsonb_typeof(r->'unknown_terms') = 'array' then array(select jsonb_array_elements_text(r->'unknown_terms')) else '{}'::text[] end
      )
      on conflict (source_dataset, source_id) do update set
        original_name = excluded.original_name,
        outcome = excluded.outcome,
        reason = excluded.reason,
        unknown_terms = excluded.unknown_terms,
        updated_at = now();
      v_errors := v_errors || jsonb_build_object(
        'source_id', r->>'source_id',
        'error', sqlerrm
      );
    end;
  end loop;

  return jsonb_build_object(
    'inserted_approved', v_ins_ok,
    'inserted_pending',  v_ins_pend,
    'inserted_duplicate', v_ins_dup,
    'filled',            v_filled,
    'promoted',          v_promoted,
    'unchanged',         v_unchanged,
    'pending_source_ids', v_pending_ids,
    'duplicate_source_ids', v_duplicate_ids,
    'errors',            v_errors
  );
end;
$$;

-- ------------------------------------------------------------
-- Revisión manual (service_role / SQL Editor): aprueba o rechaza ids.
-- Aprobar a mano marca la fila como 'curated' y 'locked'.
-- ------------------------------------------------------------
create or replace function public.catalog_review_approve(p_ids text[])
returns integer
language sql
security definer
set search_path = ''
as $$
  with u as (
    update public.foods
       set review_status = 'approved', verification_level = 'curated', locked = true
     where id = any (p_ids) and review_status in ('pending_review','duplicate')
       and is_recipe = false
     returning 1)
  select count(*)::integer from u;
$$;

create or replace function public.catalog_review_reject(p_ids text[])
returns integer
language sql
security definer
set search_path = ''
as $$
  with u as (
    update public.foods set review_status = 'rejected', locked = true
     where id = any (p_ids) returning 1)
  select count(*)::integer from u;
$$;

revoke all on function public.import_acquire_lease(text, text, integer)
  from public, anon, authenticated;
revoke all on function public.import_upsert_foods(jsonb)
  from public, anon, authenticated;
revoke all on function public.catalog_review_approve(text[])
  from public, anon, authenticated;
revoke all on function public.catalog_review_reject(text[])
  from public, anon, authenticated;

grant execute on function public.import_acquire_lease(text, text, integer) to service_role;
grant execute on function public.import_upsert_foods(jsonb) to service_role;
grant execute on function public.catalog_review_approve(text[]) to service_role;
grant execute on function public.catalog_review_reject(text[]) to service_role;

commit;
