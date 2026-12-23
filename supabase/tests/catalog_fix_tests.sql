-- Pruebas de las correcciones de la auditoría 2026-12-17 (transaccional: se revierte).
-- Requiere las migraciones aplicadas. Uso: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f catalog_fix_tests.sql
begin;
-- Supabase concede estos privilegios a service_role por defecto; el shim local no.
grant select, update on public.foods to service_role;
grant select on public.food_import_log to service_role;
set local role service_role;

create temp table _t(n int) on commit drop;
grant all on _t to public;

-- helper: fila mínima de importación
create or replace function pg_temp.row(p_id text, p_name text, p_status text, p_state text default 'raw', p_extra jsonb default '{}')
returns jsonb language sql as $$
  select jsonb_build_object(
    'id','usda-'||p_id,'canonical_key','usda-fdc-'||p_id,'name_es',p_name,'source','USDA test',
    'source_dataset','usda_sr_legacy','source_id',p_id,'fdc_id',null,'review_status',p_status,
    'category','verduras','subcategory','test','variety','General','preparation_state',p_state,
    'preparation_label','x','calories',41,'protein',0.9,'carbohydrates',9.6,'fat',0.2,
    'unknown_terms','[]'::jsonb) || p_extra;
$$;

do $$
declare r jsonb; n int; st text;
begin
  -- F1: promoción sin duplicados
  r := public.import_upsert_foods(jsonb_build_array(pg_temp.row('9101','Zanahoria cruda','pending_review')));
  assert (r->>'inserted_pending')::int = 1, 'F1 insertar pendiente';
  r := public.import_upsert_foods(jsonb_build_array(pg_temp.row('9101','Zanahoria cruda','approved')));
  assert (r->>'promoted')::int = 1, 'F1 promoción sin duplicados: '||r::text;
  assert (r->>'promotions_blocked_duplicate')::int = 0, 'F1 sin bloqueos';
  raise notice 'PASS F1 promoción sin duplicados';

  -- F2: promoción cuya identidad ya está aprobada -> queda duplicate y con traza
  r := public.import_upsert_foods(jsonb_build_array(pg_temp.row('9102','Zanahoria rara','pending_review')));
  r := public.import_upsert_foods(jsonb_build_array(pg_temp.row('9102','Zanahoria cruda','approved')));
  assert (r->>'promoted')::int = 0, 'F2 no debe contar como promoción: '||r::text;
  assert (r->>'promotions_blocked_duplicate')::int = 1, 'F2 bloqueo contado';
  assert r->'duplicate_source_ids' ? '9102', 'F2 id duplicado informado';
  select review_status into st from public.foods where id='usda-9102';
  assert st = 'duplicate', 'F2 estado duplicate, fue '||st;
  select count(*) into n from public.foods where identity_key='zanahoria cruda raw' and review_status='approved';
  assert n = 1, 'F2 una sola aprobada';
  select count(*) into n from public.food_import_log
   where source_id='9102' and outcome='duplicate' and reason like '%usda-9101%';
  assert n = 1, 'F2 traza con la fila original';
  raise notice 'PASS F2 promoción bloqueada con trazabilidad';

  -- F3: alimentos legítimamente distintos NO colapsan (estado distinto, nombre distinto, marca distinta)
  r := public.import_upsert_foods(jsonb_build_array(
        pg_temp.row('9103','Zanahoria cocida','pending_review','cooked'),
        pg_temp.row('9104','Zanahoria cruda (baby)','pending_review','raw'),
        pg_temp.row('9105','Zanahoria cruda','pending_review','raw', '{"brand_name":"MarcaX","is_branded":true}')));
  r := public.import_upsert_foods(jsonb_build_array(
        pg_temp.row('9103','Zanahoria cocida','approved','cooked'),
        pg_temp.row('9104','Zanahoria cruda (baby)','approved','raw'),
        pg_temp.row('9105','Zanahoria cruda','approved','raw', '{"brand_name":"MarcaX","is_branded":true}')));
  assert (r->>'promoted')::int = 3, 'F3 las tres variantes se promueven: '||r::text;
  assert (r->>'promotions_blocked_duplicate')::int = 0, 'F3 ningún falso duplicado';
  raise notice 'PASS F3 variantes distintas no se fusionan';

  -- F4: la reclasificación idempotente no se bloquea a sí misma
  r := public.import_upsert_foods(jsonb_build_array(pg_temp.row('9101','Zanahoria cruda','approved')));
  assert (r->>'promotions_blocked_duplicate')::int = 0, 'F4 re-ejecución sobre aprobada';
  raise notice 'PASS F4 idempotencia';

  -- F5: inserción directa aprobada con identidad ya aprobada -> duplicate (comportamiento previo conservado)
  r := public.import_upsert_foods(jsonb_build_array(pg_temp.row('9106','Zanahoria cruda','approved')));
  assert (r->>'inserted_duplicate')::int = 1, 'F5 inserción duplicada: '||r::text;
  raise notice 'PASS F5 inserción duplicada sigue marcada duplicate';

  -- F6: protección de fondo: el índice único impide dos aprobadas con la misma identidad
  begin
    update public.foods set review_status='approved' where id='usda-9106';
    raise exception 'F6 debía fallar por índice único';
  exception when unique_violation then
    raise notice 'PASS F6 índice único de respaldo';
  end;
end $$;

rollback;

-- ------------------------------------------------------------
-- RPC update_pending_food_diagnostics
-- ------------------------------------------------------------
begin;
grant select, update on public.foods to service_role;
grant select on public.food_import_log to service_role;
set local role service_role;
create or replace function pg_temp.row(p_id text, p_name text, p_status text)
returns jsonb language sql as $$
  select jsonb_build_object('id','usda-'||p_id,'canonical_key','usda-fdc-'||p_id,'name_es',p_name,'source','USDA test',
    'source_dataset','usda_sr_legacy','source_id',p_id,'review_status',p_status,'category','otros','subcategory','otros',
    'variety','General','preparation_state','raw','preparation_label','x','calories',41,'protein',0.9,
    'carbohydrates',9.6,'fat',0.2,'translation_method','glossary_v1','translation_confidence',0.3,'unknown_terms','["a"]'::jsonb);
$$;
do $$
declare r jsonb; n int; f record;
begin
  perform public.import_upsert_foods(jsonb_build_array(pg_temp.row('9201','Cosa pendiente','pending_review'), pg_temp.row('9202','Cosa aprobada','approved')));

  -- D1: actualiza solo diagnósticos de filas pendientes
  n := public.update_pending_food_diagnostics(jsonb_build_array(
        jsonb_build_object('id','usda-9201','unknown_terms','["xyz","abc"]'::jsonb,'translation_method','glossary_v38','translation_confidence',0.55)));
  assert n = 1, 'D1 una fila actualizada';
  select unknown_terms, translation_method, translation_confidence, calories, name_es into f from public.foods where id='usda-9201';
  assert f.unknown_terms = array['xyz','abc'], 'D1 términos';
  assert f.translation_method = 'glossary_v38' and f.translation_confidence = 0.55, 'D1 método/confianza';
  assert f.calories = 41 and f.name_es = 'Cosa pendiente', 'D1 no toca nutrientes ni nombre';
  raise notice 'PASS D1 diagnósticos de pendientes';

  -- D2: una fila aprobada NO se modifica
  n := public.update_pending_food_diagnostics(jsonb_build_array(
        jsonb_build_object('id','usda-9202','unknown_terms','["hack"]'::jsonb,'translation_method','x','translation_confidence',0.1)));
  assert n = 0, 'D2 aprobada no se actualiza';
  select unknown_terms, translation_method into f from public.foods where id='usda-9202';
  assert f.unknown_terms = array['a'] and f.translation_method = 'glossary_v1', 'D2 intacta';
  raise notice 'PASS D2 no modifica aprobadas';

  -- D3: bloqueadas no se modifican
  reset role; update public.foods set locked = true where id='usda-9201'; set local role service_role;
  n := public.update_pending_food_diagnostics(jsonb_build_array(jsonb_build_object('id','usda-9201','unknown_terms','["otra"]'::jsonb)));
  assert n = 0, 'D3 bloqueada no se actualiza';
  raise notice 'PASS D3 no modifica bloqueadas';

  -- D4: validación de entrada
  begin perform public.update_pending_food_diagnostics('{"a":1}'::jsonb); assert false, 'D4 debía fallar';
  exception when others then if sqlerrm like 'D4%' then raise; end if; end;
  begin perform public.update_pending_food_diagnostics('[{"unknown_terms":[]}]'::jsonb); assert false, 'D4b debía fallar';
  exception when others then if sqlerrm like 'D4b%' then raise; end if; end;
  assert public.update_pending_food_diagnostics('[]'::jsonb) = 0, 'D4 arreglo vacío';
  raise notice 'PASS D4 validación de entrada';
end $$;

-- D5: permisos: anon y authenticated no pueden ejecutarla
reset role;
do $$ begin
  assert not has_function_privilege('anon', 'public.update_pending_food_diagnostics(jsonb)', 'execute'), 'D5 anon';
  assert not has_function_privilege('authenticated', 'public.update_pending_food_diagnostics(jsonb)', 'execute'), 'D5 authenticated';
  assert has_function_privilege('service_role', 'public.update_pending_food_diagnostics(jsonb)', 'execute'), 'D5 service_role';
  raise notice 'PASS D5 permisos';
end $$;
rollback;

-- ------------------------------------------------------------
-- Reintentos por registro, cuarentena, reencolado e historial
-- ------------------------------------------------------------
begin;
grant select on public.food_import_log, public.food_import_history to service_role;
set local role service_role;
do $$
declare r jsonb; n int; l record;
  fail jsonb := jsonb_build_array(jsonb_build_object('source_dataset','usda_sr_legacy','source_id','9301',
      'original_name','Cosa rara','reason','algo raro','error_kind','transient','job_key','usda:sr_legacy','classifier_version','glossary_v38'));
begin
  -- R1: contador persistente; el 3.er intento aísla
  r := public.import_log_record_failures(fail, 3);
  assert r->0->>'outcome' = 'error' and (r->0->>'attempts')::int = 1, 'R1 intento 1: '||r::text;
  r := public.import_log_record_failures(fail, 3);
  assert r->0->>'outcome' = 'error' and (r->0->>'attempts')::int = 2, 'R1 intento 2';
  r := public.import_log_record_failures(fail, 3);
  assert r->0->>'outcome' = 'quarantined' and (r->0->>'attempts')::int = 3, 'R1 intento 3 → cuarentena: '||r::text;
  select count(*) into n from public.food_import_history where source_id='9301' and event='quarantined';
  assert n = 1, 'R1 historial de cuarentena';
  raise notice 'PASS R1 contador persistente y cuarentena';

  -- R2: error permanente → cuarentena inmediata
  r := public.import_log_record_failures(jsonb_build_array(jsonb_build_object('source_dataset','usda_sr_legacy','source_id','9302',
      'reason','violates check constraint','error_kind','permanent')), 3);
  assert r->0->>'outcome' = 'quarantined' and (r->0->>'attempts')::int = 1, 'R2 permanente';
  raise notice 'PASS R2 permanente aislado de inmediato';

  -- R3: reencolar solo cuarentena, deja traza y reinicia intentos
  n := public.import_log_requeue('usda_sr_legacy', 'algo%', 10);
  assert n = 1, 'R3 reencola 1: '||n;
  select outcome, attempts into l from public.food_import_log where source_id='9301';
  assert l.outcome = 'error' and l.attempts = 0, 'R3 estado tras reencolar';
  select count(*) into n from public.food_import_history where source_id='9301' and event='requeued';
  assert n = 1, 'R3 historial reencolado';
  select outcome into l from public.food_import_log where source_id='9302';
  assert l.outcome = 'quarantined', 'R3 no toca otros motivos';
  raise notice 'PASS R3 reencolado con historial';

  -- R4: reevaluación conserva el historial de rechazos
  insert into public.food_import_log (source_dataset, source_id, original_name, outcome, reason, classifier_version)
    values ('usda_sr_legacy','9303','Honey','rejected','categoria_excluida:Sweets','glossary_v38');
  n := public.import_log_mark_reevaluated(jsonb_build_array(jsonb_build_object(
        'source_dataset','usda_sr_legacy','source_id','9303','classifier_version','glossary_v39','result','eligible','detail','{"x":1}'::jsonb)));
  assert n = 1, 'R4 marcada';
  select outcome, reevaluation_result, reevaluation_version into l from public.food_import_log where source_id='9303';
  assert l.outcome = 'rejected' and l.reevaluation_result = 'eligible' and l.reevaluation_version = 'glossary_v39', 'R4 log actualizado sin perder el rechazo';
  select count(*) into n from public.food_import_history
   where source_id='9303' and event='reevaluated' and previous_outcome='rejected' and previous_reason='categoria_excluida:Sweets';
  assert n = 1, 'R4 el rechazo original queda en el historial';
  raise notice 'PASS R4 historial de rechazos preservado';

  -- R5: resumen
  assert jsonb_typeof(public.import_log_summary('usda_sr_legacy')) = 'array', 'R5 resumen';
  raise notice 'PASS R5 resumen';

  -- R6: validación
  begin perform public.import_log_record_failures('{"a":1}'::jsonb, 3); assert false, 'R6 debía fallar';
  exception when others then if sqlerrm like 'R6%' then raise; end if; end;
  raise notice 'PASS R6 validación';
end $$;
reset role;
do $$ declare f text; begin
  foreach f in array array['import_log_record_failures(jsonb,integer)','import_log_requeue(text,text,integer)','import_log_summary(text)','import_log_mark_reevaluated(jsonb)'] loop
    assert not has_function_privilege('anon','public.'||f,'execute') and not has_function_privilege('authenticated','public.'||f,'execute'), 'R7 permisos '||f;
    assert has_function_privilege('service_role','public.'||f,'execute'), 'R7 service_role '||f;
  end loop;
  assert not has_table_privilege('authenticated','public.food_import_history','select'), 'R7 historial privado';
  raise notice 'PASS R7 permisos';
end $$;
rollback;
