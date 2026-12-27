-- ============================================================
-- NUTREMIO · Corrección: prevención de duplicados al PROMOVER (pending → approved)
--
-- Problema (auditoría 2026-12-17): import_upsert_foods comprobaba la
-- identity_key solo al INSERTAR. Una reclasificación podía aprobar dos filas
-- con la misma identidad (nombre|estado|marca).
--
-- Cambios (aditivos, idempotentes, sin tocar datos existentes):
--   1. import_upsert_foods: al promover comprueba la identity_key y, si ya hay
--      otra fila aprobada, deja la fila en 'duplicate' con motivo en
--      food_import_log (no se pierde ni se aprueba). Candado consultivo por
--      identidad para serializar ejecuciones concurrentes.
--   2. Índice único parcial sobre identity_key de filas aprobadas, creado SOLO
--      si hoy no existen duplicados aprobados (si existen, se avisa y no se
--      crea; hay que revisar los datos antes: ver consulta al final).
--
-- Definición de identidad NO modificada: normalize(name_es|estado|marca).
-- ============================================================

begin;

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
  v_new_status text;
  v_dup_id     text;
  v_blocked    integer := 0;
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
          v_new_status := r->>'review_status';
          v_dup_id := null;
          if v_new_status = 'approved' then
            -- Antes de aprobar: misma regla de identidad que el trigger
            -- (nombre|estado|marca). El candado serializa promociones e
            -- inserciones concurrentes con la misma identidad.
            v_identity := public.normalize_food_text(concat_ws('|',
              r->>'name_es', r->>'preparation_state',
              coalesce(nullif(r->>'brand_name',''), e.brand_name, '')));
            perform pg_advisory_xact_lock(hashtextextended('nutremio:identity:' || v_identity, 0));
            select f2.id into v_dup_id
            from public.foods f2
            where f2.identity_key = v_identity
              and f2.review_status = 'approved'
              and f2.id <> e.id
            limit 1;
            if v_dup_id is not null then
              v_new_status := 'duplicate';   -- trazabilidad: queda oculto, no se pierde
              v_blocked := v_blocked + 1;
            end if;
          end if;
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
            review_status = v_new_status,
            verification_level = case when v_new_status = 'duplicate' then verification_level
                                      else coalesce(r->>'verification_level', verification_level) end,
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
            'duplicate',
            case when v_dup_id is not null
                 then 'Promoción bloqueada: la identidad ya está aprobada en ' || v_dup_id
                 else 'La fila ya está clasificada como duplicada.' end,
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
        if v_status = 'approved' then
          perform pg_advisory_xact_lock(hashtextextended('nutremio:identity:' || v_identity, 0));
        end if;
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
    'promotions_blocked_duplicate', v_blocked,
    'pending_source_ids', v_pending_ids,
    'duplicate_source_ids', v_duplicate_ids,
    'errors',            v_errors
  );
end;
$$;


revoke all on function public.import_upsert_foods(jsonb) from public, anon, authenticated;
grant execute on function public.import_upsert_foods(jsonb) to service_role;

-- Índice único de respaldo (defensa final ante carreras no cubiertas por el candado).
do $$
declare
  v_dups integer;
begin
  select count(*) into v_dups from (
    select identity_key from public.foods
    where review_status = 'approved' and identity_key is not null
    group by identity_key having count(*) > 1
  ) d;
  if v_dups > 0 then
    raise notice 'ux_foods_identity_approved NO creado: % identity_key aprobadas duplicadas. Revisar con: select identity_key, array_agg(id) from public.foods where review_status=''approved'' group by 1 having count(*)>1;', v_dups;
  else
    create unique index if not exists ux_foods_identity_approved
      on public.foods (identity_key)
      where review_status = 'approved' and identity_key is not null;
  end if;
end $$;

commit;
