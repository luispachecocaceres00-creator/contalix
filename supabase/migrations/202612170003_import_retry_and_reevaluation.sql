-- ============================================================
-- NUTREMIO · Reintentos por registro, cuarentena e historial de reevaluación
--
-- Qué resuelve (auditoría 2026-12-17):
--   * P3: una fila con error permanente bloqueaba el cursor para siempre.
--     Ahora cada fallo se cuenta en la base (persistente entre invocaciones y
--     reinicios); al llegar al límite, o si el error es permanente, el
--     registro pasa a 'quarantined' (aislado, con motivo) y el cursor avanza
--     SIN perder la traza. Se puede reencolar con import_log_requeue.
--   * Rechazados: food_import_log ahora guarda la versión del clasificador y
--     la categoría de origen para poder reevaluarlos; cada cambio de estado
--     se anota antes en food_import_history (append-only), así no se pierde
--     el historial de rechazos.
--
-- Aditiva e idempotente. No modifica filas de public.foods.
-- Todo accesible SOLO con service_role.
-- ============================================================

begin;

-- ------------------------------------------------------------
-- food_import_log: columnas nuevas
-- ------------------------------------------------------------
alter table public.food_import_log
  add column if not exists classifier_version     text,
  add column if not exists source_category        text,
  add column if not exists attempts               integer not null default 0,
  add column if not exists error_kind             text,
  add column if not exists last_attempt_at        timestamptz,
  add column if not exists reevaluated_at         timestamptz,
  add column if not exists reevaluation_version   text,
  add column if not exists reevaluation_result    text,
  add column if not exists reevaluation_attempts  integer not null default 0;

-- outcome admite 'quarantined' (se reemplaza solo la restricción de outcome).
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.food_import_log'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%outcome%'
  loop
    execute format('alter table public.food_import_log drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.food_import_log
  add constraint food_import_log_outcome_check
  check (outcome in ('rejected','pending_review','duplicate','error','quarantined'));

alter table public.food_import_log
  drop constraint if exists food_import_log_error_kind_check;
alter table public.food_import_log
  add constraint food_import_log_error_kind_check
  check (error_kind is null or error_kind in ('transient','permanent'));

create index if not exists idx_food_import_log_reeval
  on public.food_import_log (source_dataset, source_id)
  where outcome = 'rejected';

-- ------------------------------------------------------------
-- Historial append-only
-- ------------------------------------------------------------
create table if not exists public.food_import_history (
  id                 bigserial primary key,
  source_dataset     text not null,
  source_id          text not null,
  event              text not null
                     check (event in ('quarantined','requeued','reevaluated')),
  previous_outcome   text,
  previous_reason    text,
  classifier_version text,
  original_name      text,
  detail             jsonb not null default '{}'::jsonb,
  created_at         timestamptz not null default now()
);
create index if not exists idx_food_import_history_item
  on public.food_import_history (source_dataset, source_id, created_at);

alter table public.food_import_history enable row level security;
alter table public.food_import_history force row level security;
revoke all on public.food_import_history from public, anon, authenticated;
grant select, insert on public.food_import_history to service_role;
grant usage, select on sequence public.food_import_history_id_seq to service_role;
drop policy if exists food_import_history_service on public.food_import_history;
create policy food_import_history_service on public.food_import_history
  for all to service_role using (true) with check (true);

-- ------------------------------------------------------------
-- Registrar fallos por registro (contador persistente + cuarentena)
--   p_rows: [{source_dataset, source_id, original_name, reason, error_kind,
--             job_key, classifier_version}]
--   Devuelve [{source_id, attempts, outcome}] con outcome 'error' (se
--   reintentará) o 'quarantined' (aislado; el cursor puede avanzar).
-- ------------------------------------------------------------
create or replace function public.import_log_record_failures(
  p_rows jsonb,
  p_max_attempts integer default 3
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r        jsonb;
  v_att    integer;
  v_kind   text;
  v_out    text;
  v_max    integer := greatest(1, least(coalesce(p_max_attempts, 3), 20));
  v_result jsonb := '[]'::jsonb;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'p_rows debe ser un arreglo JSON';
  end if;
  if jsonb_array_length(p_rows) > 500 then
    raise exception 'Máximo 500 filas por llamada';
  end if;

  for r in select value from jsonb_array_elements(p_rows) loop
    if coalesce(r->>'source_dataset','') = '' or coalesce(r->>'source_id','') = '' then
      raise exception 'Cada fallo requiere source_dataset y source_id';
    end if;
    v_kind := case when r->>'error_kind' = 'permanent' then 'permanent' else 'transient' end;

    insert into public.food_import_log as l (
      source_dataset, source_id, original_name, outcome, reason, job_key,
      attempts, error_kind, last_attempt_at, classifier_version
    ) values (
      r->>'source_dataset', r->>'source_id', r->>'original_name', 'error',
      left(coalesce(nullif(r->>'reason',''), 'error_sin_detalle'), 500),
      r->>'job_key', 1, v_kind, now(), r->>'classifier_version'
    )
    on conflict (source_dataset, source_id) do update set
      original_name = coalesce(excluded.original_name, l.original_name),
      reason = excluded.reason,
      job_key = coalesce(excluded.job_key, l.job_key),
      attempts = case when l.outcome in ('error','quarantined') then l.attempts + 1 else 1 end,
      error_kind = excluded.error_kind,
      last_attempt_at = now(),
      classifier_version = coalesce(excluded.classifier_version, l.classifier_version),
      updated_at = now()
    returning l.attempts into v_att;

    v_out := case when v_kind = 'permanent' or v_att >= v_max then 'quarantined' else 'error' end;
    update public.food_import_log
       set outcome = v_out, updated_at = now()
     where source_dataset = r->>'source_dataset' and source_id = r->>'source_id';

    if v_out = 'quarantined' then
      insert into public.food_import_history (
        source_dataset, source_id, event, previous_outcome, previous_reason,
        classifier_version, original_name, detail
      ) values (
        r->>'source_dataset', r->>'source_id', 'quarantined', 'error',
        left(coalesce(nullif(r->>'reason',''), 'error_sin_detalle'), 500),
        r->>'classifier_version', r->>'original_name',
        jsonb_build_object('attempts', v_att, 'error_kind', v_kind, 'max_attempts', v_max)
      );
    end if;

    v_result := v_result || jsonb_build_object(
      'source_id', r->>'source_id', 'attempts', v_att, 'outcome', v_out);
  end loop;
  return v_result;
end;
$$;

-- ------------------------------------------------------------
-- Reencolar registros en cuarentena (los vuelve a 'error' con 0 intentos)
-- ------------------------------------------------------------
create or replace function public.import_log_requeue(
  p_dataset text,
  p_reason_like text default null,
  p_limit integer default 200
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  with picked as (
    select source_dataset, source_id from public.food_import_log
    where source_dataset = p_dataset and outcome = 'quarantined'
      and (p_reason_like is null or reason like p_reason_like)
    order by source_id
    limit greatest(1, least(coalesce(p_limit, 200), 500))
    for update
  ), hist as (
    insert into public.food_import_history (
      source_dataset, source_id, event, previous_outcome, previous_reason,
      classifier_version, original_name, detail)
    select l.source_dataset, l.source_id, 'requeued', l.outcome, l.reason,
           l.classifier_version, l.original_name, jsonb_build_object('attempts', l.attempts)
    from public.food_import_log l join picked p using (source_dataset, source_id)
    returning 1
  ), upd as (
    update public.food_import_log l
       set outcome = 'error', attempts = 0, updated_at = now()
      from picked p
     where l.source_dataset = p.source_dataset and l.source_id = p.source_id
    returning 1
  )
  select count(*) into v_n from upd;
  return v_n;
end;
$$;

-- ------------------------------------------------------------
-- Resumen del log por resultado y motivo (para el estado de la importación)
-- ------------------------------------------------------------
create or replace function public.import_log_summary(p_dataset text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'source_dataset', source_dataset, 'outcome', outcome,
           'reason', reason_group, 'foods', n) order by source_dataset, outcome, n desc), '[]'::jsonb)
  from (
    select source_dataset, outcome,
           case when reason like 'categoria_excluida:%' then 'categoria_excluida' else left(reason, 60) end as reason_group,
           count(*) as n
    from public.food_import_log
    where p_dataset is null or source_dataset = p_dataset
    group by 1, 2, 3
  ) s;
$$;

-- ------------------------------------------------------------
-- Reevaluación de rechazados: anota el estado previo y el resultado.
--   p_rows: [{source_dataset, source_id, classifier_version, result, detail}]
--   result: still_rejected | eligible | promoted_approved | promoted_pending |
--           error_transient | error_permanent
--   Solo cambia filas del log con outcome='rejected'; el historial se anota siempre.
-- ------------------------------------------------------------
create or replace function public.import_log_mark_reevaluated(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb;
  l public.food_import_log%rowtype;
  v_n integer := 0;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'p_rows debe ser un arreglo JSON';
  end if;
  if jsonb_array_length(p_rows) > 500 then
    raise exception 'Máximo 500 filas por llamada';
  end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    select * into l from public.food_import_log
     where source_dataset = r->>'source_dataset' and source_id = r->>'source_id';
    if not found then continue; end if;

    insert into public.food_import_history (
      source_dataset, source_id, event, previous_outcome, previous_reason,
      classifier_version, original_name, detail
    ) values (
      l.source_dataset, l.source_id, 'reevaluated', l.outcome, l.reason,
      l.classifier_version, l.original_name,
      coalesce(r->'detail', '{}'::jsonb) || jsonb_build_object(
        'result', r->>'result', 'new_classifier_version', r->>'classifier_version')
    );

    if l.outcome = 'rejected' then
      update public.food_import_log set
        reevaluated_at = now(),
        reevaluation_version = r->>'classifier_version',
        reevaluation_result = r->>'result',
        reevaluation_attempts = l.reevaluation_attempts
          + (case when r->>'result' like 'error%' then 1 else 0 end),
        updated_at = now()
      where source_dataset = l.source_dataset and source_id = l.source_id;
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

revoke all on function public.import_log_record_failures(jsonb, integer) from public, anon, authenticated;
revoke all on function public.import_log_requeue(text, text, integer)    from public, anon, authenticated;
revoke all on function public.import_log_summary(text)                   from public, anon, authenticated;
revoke all on function public.import_log_mark_reevaluated(jsonb)         from public, anon, authenticated;
grant execute on function public.import_log_record_failures(jsonb, integer) to service_role;
grant execute on function public.import_log_requeue(text, text, integer)    to service_role;
grant execute on function public.import_log_summary(text)                   to service_role;
grant execute on function public.import_log_mark_reevaluated(jsonb)         to service_role;

commit;
