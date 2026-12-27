-- ============================================================
-- NUTREMIO · RPC update_pending_food_diagnostics
--
-- Problema (auditoría 2026-12-17): supabase/functions/_shared/db_supabase.ts
-- (updatePendingDiagnostics) llama a esta RPC y ninguna migración la crea.
-- Si no existe, cada tanda de `reclassify` con pendientes cuyo diagnóstico
-- cambió falla DESPUÉS de haber escrito las promociones (HTTP 500).
--
-- Firma deducida del código llamador (no inventada):
--   rpc('update_pending_food_diagnostics', { p_rows: [
--     { id: text, unknown_terms: text[], translation_method: text,
--       translation_confidence: number }, ... ] })
--   El llamador solo comprueba `error`; se devuelve el nº de filas actualizadas.
--
-- Seguridad: SECURITY DEFINER con search_path vacío; solo service_role.
-- Solo actualiza diagnósticos de filas AÚN pendientes y no bloqueadas: nunca
-- toca aprobadas, curadas, bloqueadas, duplicadas ni rechazadas, ni ningún
-- campo nutricional. Idempotente (create or replace).
--
-- Si en producción ya existiera una versión creada a mano, esta la reemplaza
-- por una equivalente y acotada; revisar antes con:
--   select pg_get_functiondef(p.oid) from pg_proc p
--   where p.proname = 'update_pending_food_diagnostics';
-- ============================================================

begin;

create or replace function public.update_pending_food_diagnostics(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated integer := 0;
  v_n       integer;
  r         jsonb;
  v_terms   text[];
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'p_rows debe ser un arreglo JSON';
  end if;
  if jsonb_array_length(p_rows) > 500 then
    raise exception 'Máximo 500 filas por llamada';
  end if;

  for r in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(r) <> 'object' or coalesce(r->>'id', '') = '' then
      raise exception 'Cada fila requiere un id';
    end if;
    if r ? 'unknown_terms' and jsonb_typeof(r->'unknown_terms') <> 'array' then
      raise exception 'unknown_terms debe ser un arreglo (id %)', r->>'id';
    end if;
    if r ? 'translation_confidence'
       and jsonb_typeof(r->'translation_confidence') not in ('number', 'null') then
      raise exception 'translation_confidence debe ser numérico (id %)', r->>'id';
    end if;

    v_terms := case when jsonb_typeof(r->'unknown_terms') = 'array'
                    then array(select jsonb_array_elements_text(r->'unknown_terms'))
                    else null end;

    update public.foods f set
      unknown_terms          = coalesce(v_terms, f.unknown_terms),
      translation_method     = coalesce(nullif(r->>'translation_method', ''), f.translation_method),
      translation_confidence = case when r ? 'translation_confidence'
                                    then (r->>'translation_confidence')::numeric
                                    else f.translation_confidence end
    where f.id = r->>'id'
      and f.review_status = 'pending_review'
      and f.locked = false;
    get diagnostics v_n = row_count;
    v_updated := v_updated + v_n;
  end loop;

  return v_updated;
end;
$$;

revoke all on function public.update_pending_food_diagnostics(jsonb)
  from public, anon, authenticated;
grant execute on function public.update_pending_food_diagnostics(jsonb) to service_role;

commit;
