-- ============================================================
-- NUTREMIO · Migración 2/4 · Buscador v2
--
-- Qué corrige:
--   * El buscador anterior normalizaba y concatenaba todas las columnas de
--     CADA fila en CADA consulta (recorrido completo, sin índices).
--     Ahora usa search_document (precalculado) + índice trigram.
--   * Buscaba la frase literal: "pechuga pollo" no encontraba "pollo, pechuga".
--     Ahora exige que CADA palabra aparezca (en cualquier orden), con
--     variantes singular/plural (lenteja/lentejas, altramuz/altramuces).
--   * Prioriza: nombre exacto > alias/sinónimo exacto > empieza por > todas las
--     palabras en el nombre > resto; genérico antes que marca; más datos antes.
--   * Un solo resultado por identity_key (sin duplicados visibles).
--   * Tolerancia a erratas (similitud trigram) solo si no hay resultados.
--   * Filtro por varios estados de preparación en el servidor + paginación.
--
-- Compatibilidad: search_foods(text,text,text,integer) conserva su firma.
-- ============================================================

begin;

-- ------------------------------------------------------------
-- Variantes morfológicas de una palabra (español).
-- ------------------------------------------------------------
create or replace function public.food_token_variants(p_token text)
returns text[]
language sql
immutable
parallel safe
as $$
  select array(
    select distinct v from unnest(array[
      p_token,
      p_token || 's',
      p_token || 'es',
      case when length(p_token) >= 4 and p_token like '%s'
           then left(p_token, length(p_token) - 1) end,
      case when length(p_token) >= 5 and p_token like '%es'
           then left(p_token, length(p_token) - 2) end,
      case when length(p_token) >= 5 and p_token like '%ces'
           then left(p_token, length(p_token) - 3) || 'z' end,
      case when length(p_token) >= 3 and p_token like '%z'
           then left(p_token, length(p_token) - 1) || 'ces' end
    ]) as v
    where v is not null and v <> ''
  );
$$;

-- Escapa metacaracteres de regex (tras normalizar solo quedan [a-z0-9 ], pero
-- se escapa igualmente por seguridad).
create or replace function public.food_regex_escape(p_text text)
returns text
language sql
immutable
parallel safe
as $$
  select regexp_replace(p_text, '([\\.^$|?*+()\[\]{}])', '\\\1', 'g');
$$;

-- ------------------------------------------------------------
-- search_foods_v2
--
-- SECURITY DEFINER a propósito (hallazgo de rendimiento medido en Postgres):
-- con RLS activo, los operadores ~, LIKE y <% NO son "leakproof", así que el
-- planificador no puede usar el índice trigram para el rol `authenticated` y
-- recorre toda la tabla (≈180 ms con 300 000 filas, crece linealmente).
-- Como el catálogo es información pública para usuarios autenticados, la
-- función se ejecuta con los privilegios de su propietario y aplica
-- ella misma el mismo filtro que la política RLS
-- (review_status = 'approved', is_recipe = false y traducción verificada).
-- Solo `authenticated` puede ejecutarla (REVOKE a public/anon abajo).
-- ------------------------------------------------------------
create or replace function public.search_foods_v2(
  p_query   text,
  p_category text    default null,
  p_states   text[]  default null,
  p_limit    integer default 40,
  p_offset   integer default 0
)
returns setof public.foods
language plpgsql
stable
security definer
set search_path = ''
set pg_trgm.word_similarity_threshold = '0.55'
as $$
declare
  v_q        text := public.normalize_food_text(left(coalesce(p_query, ''), 120));
  v_tokens   text[];
  v_tok      text;
  v_patterns text[] := '{}';
  v_where    text := '';
  v_limit    integer := greatest(1, least(coalesce(p_limit, 40), 100));
  v_offset   integer := greatest(0, least(coalesce(p_offset, 0), 1000));
  v_sql      text;
  v_found    boolean;
  i          integer;
  -- Palabras vacías que no aportan al filtrar.
  v_stop     text[] := array['de','del','la','el','los','las','con','sin','en','y','al','a'];
begin
  if length(v_q) < 2 then
    return;
  end if;

  -- Tokens (máx. 8) sin palabras vacías.
  select coalesce(array_agg(t order by ord), '{}')
    into v_tokens
  from unnest(string_to_array(v_q, ' ')) with ordinality as u(t, ord)
  where t <> '' and ord <= 12 and not (t = any (v_stop));

  -- Una consulta compuesta solo por palabras vacías ("de", "con la") no busca nada.
  if coalesce(array_length(v_tokens, 1), 0) = 0 then
    return;
  end if;
  v_tokens := v_tokens[1:8];

  -- Un patrón regex por palabra: palabra completa o variante singular/plural.
  foreach v_tok in array v_tokens loop
    v_patterns := v_patterns || (
      '(^| )(' ||
      (select string_agg(public.food_regex_escape(v), '|')
         from unnest(public.food_token_variants(v_tok)) as v) ||
      ')( |$)'
    );
  end loop;

  for i in 1 .. array_length(v_patterns, 1) loop
    v_where := v_where || format(' and f.search_document ~ $%s', i + 5);
  end loop;

  -- $1 consulta, $2 categoría, $3 estados, $4 límite, $5 offset, $6.. patrones
  v_sql := $q$
    with matched as (
      select
        f.id,
        case
          when f.name_normalized = $1 then 0
          when $1 = any (
            select public.normalize_food_text(a)
            from unnest(f.synonyms || f.regional_names) as a
          ) then 1
          when f.name_normalized like $1 || '%' then 2
          when f.name_normalized ~ ('(^| )' || public.food_regex_escape($1) || '( |$)') then 3
          else 4
        end as name_rank,
        case f.food_type
          when 'generic' then 0 when 'ingredient' then 1
          when 'prepared_food' then 2 when 'branded' then 3 else 4
        end as type_rank,
        f.popularity_score,
        f.nutrient_count,
        f.identity_key,
        f.name_es,
        length(f.name_es) as name_len,
        public.source_priority(f.source_dataset) as src_prio
      from public.foods f
      where f.review_status = 'approved'
        and f.is_recipe = false
        and coalesce(f.translation_status, 'verified') in ('verified', 'translated')
        and ($2::text is null or f.category = $2)
        and ($3::text[] is null or f.preparation_state = any ($3))
    $q$ || v_where || $q$
    ),
    one_per_identity as (
      select distinct on (m.identity_key) m.*
      from matched m
      order by m.identity_key, m.name_rank, m.type_rank,
               m.src_prio desc, m.nutrient_count desc, m.id
    )
    select f.*
    from one_per_identity o
    join public.foods f on f.id = o.id
    order by o.name_rank, o.type_rank, o.popularity_score desc,
             o.nutrient_count desc, o.name_len, o.name_es, o.id
    limit $4 offset $5
  $q$;

  v_found := false;
  return query execute v_sql
    using v_q, p_category, p_states, v_limit, v_offset,
          v_patterns[1], v_patterns[2], v_patterns[3], v_patterns[4],
          v_patterns[5], v_patterns[6], v_patterns[7], v_patterns[8];
  get diagnostics i = row_count;
  v_found := i > 0;

  -- Tolerancia a erratas ("lentejs", "garbanso"): solo si no hubo resultados.
  if not v_found and v_offset = 0 and length(v_q) >= 4 then
    return query
      select f.*
      from public.foods f
      where f.review_status = 'approved'
        and f.is_recipe = false
        and coalesce(f.translation_status, 'verified') in ('verified', 'translated')
        and (p_category is null or f.category = p_category)
        and (p_states is null or f.preparation_state = any (p_states))
        and v_q operator(public.<%) f.name_normalized   -- usa el índice trigram
      order by public.word_similarity(v_q, f.name_normalized) desc,
               f.popularity_score desc, length(f.name_es), f.id
      limit v_limit;
  end if;
end;
$$;

-- ------------------------------------------------------------
-- Envoltorio compatible con la firma anterior.
-- ------------------------------------------------------------
create or replace function public.search_foods(
  p_query    text,
  p_category text    default null,
  p_state    text    default null,
  p_limit    integer default 40
)
returns setof public.foods
language sql
stable
security invoker
set search_path = ''
as $$
  select * from public.search_foods_v2(
    p_query,
    p_category,
    case when p_state is null then null else array[p_state] end,
    p_limit,
    0
  );
$$;

revoke all on function public.search_foods_v2(text, text, text[], integer, integer)
  from public, anon;
grant execute on function public.search_foods_v2(text, text, text[], integer, integer)
  to authenticated;

revoke all on function public.search_foods(text, text, text, integer)
  from public, anon;
grant execute on function public.search_foods(text, text, text, integer)
  to authenticated;

-- Las funciones auxiliares son puras e inocuas; la app no las necesita.
revoke all on function public.food_token_variants(text) from public, anon;
revoke all on function public.food_regex_escape(text) from public, anon;
grant execute on function public.food_token_variants(text) to authenticated;
grant execute on function public.food_regex_escape(text) to authenticated;

commit;
