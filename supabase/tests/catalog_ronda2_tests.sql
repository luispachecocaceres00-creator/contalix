-- Pruebas ronda 2 (transaccional: se revierte): ambigüedad de fdc_id e idempotencia de upsert.
-- Requiere todas las migraciones. Uso: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f catalog_ronda2_tests.sql
begin;
grant select, update on public.foods to service_role;
grant select on public.food_import_log to service_role;
set local role service_role;

create or replace function pg_temp.row(p_id text, p_name text, p_status text, p_extra jsonb default '{}')
returns jsonb language sql as $$
  select jsonb_build_object(
    'id','usda-'||p_id,'canonical_key','usda-fdc-'||p_id,'name_es',p_name,'source','USDA test',
    'source_dataset','usda_sr_legacy','source_id',p_id,'fdc_id',null,'review_status',p_status,
    'category','verduras','subcategory','test','variety','General','preparation_state','raw',
    'preparation_label','x','calories',41,'protein',0.9,'carbohydrates',9.6,'fat',0.2,
    'unknown_terms','[]'::jsonb) || p_extra;
$$;

do $$
declare r jsonb; n int; l text;
begin
  -- X1: semilla curada con un FDC compartido (referencia proxy) + otra semilla con el mismo FDC
  r := public.import_upsert_foods(jsonb_build_array(
    pg_temp.row('c1','Lenteja seca A','approved','{"id":"seed-c1","canonical_key":"seed-c1","source_dataset":"curated_seed","source_id":"c1","fdc_id":900001}'),
    pg_temp.row('c2','Lenteja marrón seca B','approved','{"id":"seed-c2","canonical_key":"seed-c2","source_dataset":"curated_seed","source_id":"c2","fdc_id":900001,"variety":"Marrón"}')));
  select count(*) into n from public.foods where fdc_id = 900001 and source_dataset = 'curated_seed';
  assert n = 2, 'X1 dos semillas curadas pueden compartir fdc_id (proxy): '||n;
  raise notice 'PASS X1 semillas proxy comparten fdc_id';

  -- X2: una fila USDA con ese mismo FDC NO crea un tercer alimento; queda duplicate con traza
  r := public.import_upsert_foods(jsonb_build_array(
    pg_temp.row('900001','Lentejas crudas','approved','{"fdc_id":900001}')));
  assert (r->>'inserted_duplicate')::int = 1 and (r->>'inserted_approved')::int = 0, 'X2 bloqueada: '||r::text;
  select count(*) into n from public.foods where source_dataset = 'usda_sr_legacy' and source_id = '900001';
  assert n = 0, 'X2 no se creó la fila USDA';
  select outcome into l from public.food_import_log where source_dataset='usda_sr_legacy' and source_id='900001';
  assert l = 'duplicate', 'X2 traza en el log: '||coalesce(l,'(sin log)');
  raise notice 'PASS X2 USDA con FDC proxy → duplicate con traza';

  -- X3: FDC distintos no se confunden aunque el nombre sea parecido
  r := public.import_upsert_foods(jsonb_build_array(
    pg_temp.row('555001','Brócoli crudo','approved','{"fdc_id":555001}'),
    pg_temp.row('555002','Brócoli cocido','approved','{"fdc_id":555002,"preparation_state":"boiled"}')));
  assert (r->>'inserted_approved')::int = 2, 'X3 dos alimentos distintos: '||r::text;
  raise notice 'PASS X3 FDC distintos no se fusionan';

  -- X4: mismo source_id en datasets distintos son alimentos distintos (no se mezclan fuentes)
  r := public.import_upsert_foods(jsonb_build_array(
    pg_temp.row('777','Arroz blanco crudo','approved'),
    pg_temp.row('777','Pan de molde','approved','{"id":"off-777","canonical_key":"off-777","source_dataset":"open_food_facts","category":"panes","preparation_state":"as_sold"}')));
  select count(*) into n from public.foods where source_id = '777';
  assert n = 2, 'X4 datasets distintos con igual source_id: '||n||' '||r::text;
  raise notice 'PASS X4 source_id igual en fuentes distintas no se mezcla';

  -- X5: reintento idempotente: repetir el mismo lote no duplica filas ni cambia datos
  r := public.import_upsert_foods(jsonb_build_array(pg_temp.row('555001','Brócoli crudo','approved','{"fdc_id":555001}')));
  select count(*) into n from public.foods where source_id = '555001';
  assert n = 1, 'X5 sin duplicados al reintentar';
  assert (r->>'inserted_approved')::int = 0, 'X5 no reinserta: '||r::text;
  raise notice 'PASS X5 reintento idempotente';
end $$;
reset role;
grant execute on function public.catalog_review_approve(text[]) to service_role;
set local role service_role;

do $$
declare r jsonb; n int; st text; l text;
begin
  -- A1: aprobación manual de un pendiente sin duplicado
  r := public.import_upsert_foods(jsonb_build_array(pg_temp.row('8001','Pepino crudo','pending_review')));
  n := public.catalog_review_approve(array['usda-8001']);
  assert n = 1, 'A1 aprobado: '||n;
  select review_status into st from public.foods where id='usda-8001';
  assert st = 'approved', 'A1 estado';
  raise notice 'PASS A1 aprobación manual sin duplicado';

  -- A2: pendiente con identidad ya aprobada → NO se aprueba, con traza; el resto del lote sí
  r := public.import_upsert_foods(jsonb_build_array(
    pg_temp.row('8002','Pepino crudo','pending_review','{"preparation_state":"raw"}'),
    pg_temp.row('8003','Apio crudo','pending_review')));
  select review_status into st from public.foods where id='usda-8002';
  n := public.catalog_review_approve(array['usda-8002','usda-8003']);
  assert n = 1, 'A2 solo se aprueba el no duplicado: '||n;
  select review_status into st from public.foods where id='usda-8002';
  assert st <> 'approved', 'A2 el duplicado sigue sin aprobar: '||st;
  select review_status into st from public.foods where id='usda-8003';
  assert st = 'approved', 'A2 el resto del lote sí';
  select outcome into l from public.food_import_log where source_dataset='usda_sr_legacy' and source_id='8002';
  assert l = 'duplicate', 'A2 traza: '||coalesce(l,'(sin log)');
  select count(*) into n from public.foods where identity_key = (select identity_key from public.foods where id='usda-8001') and review_status='approved';
  assert n = 1, 'A2 una sola aprobada por identidad: '||n;
  raise notice 'PASS A2 aprobación manual bloquea duplicados y no aborta el lote';

  -- A3: idempotente (repetir no cambia nada) y ids inexistentes se ignoran
  assert public.catalog_review_approve(array['usda-8001','no-existe']) = 0, 'A3 repetición';
  assert public.catalog_review_approve(null) = 0, 'A3 null';
  raise notice 'PASS A3 idempotencia';
end $$;
reset role;
do $$ begin
  assert not has_function_privilege('anon','public.catalog_review_approve(text[])','execute')
     and not has_function_privilege('authenticated','public.catalog_review_approve(text[])','execute'), 'A4 permisos';
  assert has_function_privilege('service_role','public.catalog_review_approve(text[])','execute'), 'A4 service_role';
  raise notice 'PASS A4 permisos';
end $$;
rollback;
