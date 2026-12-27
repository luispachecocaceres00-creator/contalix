-- Ronda 2: la aprobación manual (catalog_review_approve) también debe respetar la identidad.
-- Antes promovía pending/duplicate → approved sin comprobar si la misma identidad ya estaba
-- aprobada; con el índice único parcial ux_foods_identity_approved (si existe) un solo
-- duplicado hacía fallar la aprobación de TODO el lote.
--
-- Ahora: cada id se evalúa por separado, con el mismo candado por identidad que
-- import_upsert_foods. Si ya existe otro alimento aprobado con la misma identity_key, ese id NO
-- se aprueba (queda como estaba), se deja traza en food_import_log y el resultado (conteo de
-- aprobados) es menor que el número de ids recibidos. Misma firma y mismos permisos.
-- Idempotente (create or replace). No modifica datos existentes al aplicarse.
begin;

create or replace function public.catalog_review_approve(p_ids text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_dup_id text;
  v_n integer := 0;
begin
  for r in
    select f.id, f.identity_key, f.source_dataset, f.source_id, f.original_name, f.name_es
    from public.foods f
    where f.id = any (p_ids)
      and f.review_status in ('pending_review', 'duplicate')
      and f.is_recipe = false
    order by f.id
  loop
    if r.identity_key is not null then
      perform pg_advisory_xact_lock(hashtextextended('nutremio:identity:' || r.identity_key, 0));
      select f2.id into v_dup_id
      from public.foods f2
      where f2.identity_key = r.identity_key
        and f2.review_status = 'approved'
        and f2.id <> r.id
      limit 1;
    else
      v_dup_id := null;
    end if;

    if v_dup_id is not null then
      if r.source_dataset is not null and r.source_id is not null then
        insert into public.food_import_log (source_dataset, source_id, original_name, outcome, reason, unknown_terms)
        values (r.source_dataset, r.source_id, coalesce(r.original_name, r.name_es), 'duplicate',
                'Aprobación manual bloqueada: la identidad ya está aprobada en ' || v_dup_id, '{}'::text[])
        on conflict (source_dataset, source_id) do update set
          outcome = excluded.outcome, reason = excluded.reason, updated_at = now();
      end if;
      continue;
    end if;

    update public.foods
       set review_status = 'approved', verification_level = 'curated', locked = true
     where id = r.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

revoke all on function public.catalog_review_approve(text[]) from public, anon, authenticated;
grant execute on function public.catalog_review_approve(text[]) to service_role;

commit;
