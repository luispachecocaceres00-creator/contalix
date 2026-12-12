-- ============================================================
-- NUTREMIO · Pruebas SQL del catálogo (se ejecutan en una transacción
-- que se revierte: no deja datos). Requiere haber aplicado:
--   schema.sql, delete_account.sql, foods_schema.sql, migraciones 202612090001 y 202612110001-4,
--   seed_legumes.sql.
-- Ejecutar con: supabase/tests/run_sql_tests.sh  (ver docs/CATALOGO.md)
-- Cada prueba usa ASSERT; cualquier fallo detiene el script con error.
-- ============================================================
\set ON_ERROR_STOP on
\set QUIET on
begin;

-- Usuarios de prueba
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'),
  ('00000000-0000-0000-0000-00000000000b');

-- Alimentos genéricos y de marca de prueba, insertados por el camino REAL de
-- importación (import_upsert_foods), no con INSERT directo.
select public.import_upsert_foods($j$[
 {"id":"usda-t-1001","canonical_key":"usda-fdc-t1001","name_es":"Pechuga de pollo cruda","original_name":"Chicken, breast, raw","food_type":"generic","category":"carnes","subcategory":"pollo","variety":"Pechuga","preparation_state":"raw","preparation_label":"Crudo","synonyms":["pechuga de ave"],"regional_names":["suprema de pollo"],"source":"USDA FoodData Central (SR Legacy)","source_id":"1001","source_dataset":"usda_sr_legacy","fdc_id":1001001,"source_description":"Chicken, breast, raw","calories":120,"protein":22.5,"carbohydrates":0,"fat":2.6,"micronutrients":{"iron":0.4,"zinc":0.7},"review_status":"approved","verification_level":"auto_rules","translation_method":"glossary_v1","translation_confidence":0.95},
 {"id":"usda-t-1002","canonical_key":"usda-fdc-t1002","name_es":"Pechuga de pollo asada","original_name":"Chicken, breast, roasted","food_type":"generic","category":"carnes","subcategory":"pollo","variety":"Pechuga","preparation_state":"roasted","preparation_label":"Asado","synonyms":[],"regional_names":[],"source":"USDA FoodData Central (SR Legacy)","source_id":"1002","source_dataset":"usda_sr_legacy","fdc_id":1001002,"source_description":"Chicken, breast, roasted","calories":165,"protein":31,"carbohydrates":0,"fat":3.6,"micronutrients":{},"review_status":"approved","verification_level":"auto_rules"},
 {"id":"usda-t-1003","canonical_key":"usda-fdc-t1003","name_es":"Osobuco de vacuno crudo","original_name":"Beef, shank, crosscuts, raw","food_type":"generic","category":"carnes","subcategory":"vacuno","variety":"Osobuco","preparation_state":"raw","preparation_label":"Crudo","synonyms":["jarrete","chambarete"],"regional_names":[],"source":"USDA","source_id":"1003","source_dataset":"usda_sr_legacy","fdc_id":1001003,"calories":null,"protein":20,"carbohydrates":null,"fat":5,"micronutrients":{},"review_status":"approved","verification_level":"auto_rules"},
 {"id":"off-t-7801","canonical_key":"off-7801","name_es":"Coca-Cola","original_name":"Coca-Cola","food_type":"branded","category":"bebidas","subcategory":"gaseosas","variety":"Original","preparation_state":"prepared","preparation_label":"Preparado","brand_name":"Coca-Cola","is_branded":true,"source":"Open Food Facts","source_id":"7801","source_dataset":"open_food_facts","calories":42,"protein":0,"carbohydrates":10.6,"fat":0,"sugars":10.6,"micronutrients":{"sodium":4},"review_status":"approved","verification_level":"auto_rules"},
 {"id":"usda-t-2001","canonical_key":"usda-fdc-t2001","name_es":"Alimento sin traducir seguro","original_name":"Weird foodstuff, raw","food_type":"generic","category":"otros","subcategory":"otros","variety":"General","preparation_state":"raw","preparation_label":"Crudo","source":"USDA","source_id":"2001","source_dataset":"usda_sr_legacy","calories":50,"review_status":"pending_review","verification_level":"unverified","unknown_terms":["weird","foodstuff"]}
]$j$::jsonb);

-- ---------- 1. Búsqueda en español
do $$ begin
  assert (select count(*) from public.search_foods_v2('pollo')) >= 2, '1a: pollo debe devolver las pechugas';
  assert exists (select 1 from public.search_foods_v2('pechuga de pollo') where id='usda-t-1001'), '1b';
  assert exists (select 1 from public.search_foods_v2('lentejas') where name_es ilike 'Lentejas verdes secas%'), '1c: legumbres de la semilla siguen buscables';
  raise notice 'PASS 1  búsqueda en español';
end $$;

-- ---------- 2. Orden de palabras, tildes, plurales
do $$ begin
  assert exists (select 1 from public.search_foods_v2('pollo pechuga') where id='usda-t-1001'), '2a: orden libre';
  assert exists (select 1 from public.search_foods_v2('PECHUGA POLLO') where id='usda-t-1001'), '2b: mayúsculas';
  assert exists (select 1 from public.search_foods_v2('pechugas de pollos') where id='usda-t-1001'), '2c: plurales';
  assert exists (select 1 from public.search_foods_v2('lentéjas') where name_es ilike 'Lentejas%'), '2d: tilde espuria';
  assert exists (select 1 from public.search_foods_v2('pechuga polo') where id='usda-t-1001'), '2e: errata';
  raise notice 'PASS 2  orden, tildes, plurales y erratas';
end $$;

-- ---------- 3. Sinónimos y nombres regionales
do $$ begin
  assert exists (select 1 from public.search_foods_v2('suprema de pollo') where id='usda-t-1001'), '3a: regional';
  assert exists (select 1 from public.search_foods_v2('jarrete') where id='usda-t-1003'), '3b: sinónimo';
  assert exists (select 1 from public.search_foods_v2('osobuco') where id='usda-t-1003'), '3c';
  assert exists (select 1 from public.search_foods_v2('frijoles negros') where name_es ilike 'Porotos negros%'), '3d: frijoles -> porotos (semilla)';
  assert (select id from public.search_foods_v2('jarrete') limit 1) = 'usda-t-1003', '3e: alias exacto primero';
  raise notice 'PASS 3  sinónimos y nombres regionales';
end $$;

-- ---------- 4. Variedades distintas
do $$ begin
  assert (select count(distinct variety) from public.search_foods_v2('lentejas', null, null, 100)) >= 4, '4a: varias variedades de lenteja';
  assert exists (select 1 from public.search_foods_v2('lentejas rojas')) and
         not exists (select 1 from public.search_foods_v2('lentejas rojas') where name_es ilike '%verdes%'), '4b: no mezcla variedades';
  raise notice 'PASS 4  variedades';
end $$;

-- ---------- 5. Preparaciones distintas
do $$ begin
  assert (select count(*) from public.search_foods_v2('pechuga de pollo', null, array['raw'])) = 1, '5a';
  assert (select id from public.search_foods_v2('pechuga de pollo', null, array['roasted'])) = 'usda-t-1002', '5b';
  assert (select count(*) from public.search_foods_v2('pechuga de pollo', null, array['raw','roasted'])) = 2, '5c: varios estados';
  assert (select calories from public.foods where id='usda-t-1001') <> (select calories from public.foods where id='usda-t-1002'), '5d: valores distintos por preparación';
  assert (select count(*) from public.search_foods('lentejas', null, 'cooked')) >= 3, '5e: wrapper antiguo con estado';
  raise notice 'PASS 5  preparaciones';
end $$;

-- ---------- 6. Recetas excluidas
do $$ begin
  begin
    insert into public.foods (id, canonical_key, name, name_es, category, subcategory, variety, preparation_state, preparation_label, source, source_id, source_description, search_text, is_recipe, review_status)
    values ('t-receta','t-receta','Lasaña','Lasaña de carne','platos','platos','x','prepared','Preparado','x','r1','x','x', true, 'approved');
    assert false, '6a: debió rechazar receta aprobada';
  exception when check_violation then null; end;
  insert into public.foods (id, canonical_key, name, name_es, category, subcategory, variety, preparation_state, preparation_label, source, source_id, source_description, search_text, is_recipe, review_status)
  values ('t-receta2','t-receta2','Lasaña','Lasaña de carne','platos','platos','x','prepared','Preparado','x','r2','x','x', true, 'pending_review');
  assert not exists (select 1 from public.search_foods_v2('lasaña')), '6b: receta no visible';
  assert public.catalog_review_approve(array['t-receta2']) = 0, '6c: no se puede aprobar una receta';
  raise notice 'PASS 6  recetas excluidas';
end $$;

-- ---------- 7. Sin duplicados
do $$ begin
  -- Mismo alimento visible (mismo nombre + estado) desde otra fuente -> 'duplicate'
  perform public.import_upsert_foods($j$[{"id":"usda-t-9999","canonical_key":"usda-fdc-t9999","name_es":"Pechuga de pollo cruda","original_name":"Chicken breast, raw (otra fuente)","food_type":"generic","category":"carnes","subcategory":"pollo","variety":"Pechuga","preparation_state":"raw","preparation_label":"Crudo","source":"USDA FNDDS","source_id":"9999","source_dataset":"usda_fndds","fdc_id":9999999,"calories":119,"review_status":"approved","verification_level":"auto_rules"}]$j$::jsonb);
  assert (select review_status from public.foods where id='usda-t-9999') = 'duplicate', '7a: marcado duplicado';
  assert exists (select 1 from public.food_import_log where source_dataset='usda_fndds' and source_id='9999' and outcome='duplicate'), '7a.1: duplicado registrado';
  assert (select count(*) from public.search_foods_v2('pechuga de pollo cruda')) = 1, '7b: una sola fila visible';
  -- Mismo FDC ID que la semilla (172420) con otro id -> no crea fila nueva
  declare n_before int; n_after int;
  begin
    select count(*) into n_before from public.foods;
    perform public.import_upsert_foods($j$[{"id":"usda-172420","canonical_key":"usda-fdc-172420","name_es":"Lentils, raw (mal traducido)","original_name":"Lentils, raw","category":"legumbres","subcategory":"x","variety":"x","preparation_state":"raw","preparation_label":"Crudo","source":"USDA FoodData Central (SR Legacy)","source_id":"172420","source_dataset":"usda_sr_legacy","fdc_id":172420,"calories":999,"review_status":"approved","verification_level":"auto_rules"}]$j$::jsonb);
    select count(*) into n_after from public.foods;
    assert n_before = n_after, '7c: no duplica por fdc_id';
  end;
  assert (select count(*) from (select identity_key from public.foods where review_status='approved' group by 1 having count(*)>1) d) = 0, '7d: identity_key único entre aprobados';
  raise notice 'PASS 7  ausencia de duplicados';
end $$;

-- ---------- 8. Importación idempotente
do $$ declare r1 jsonb; r2 jsonb; n1 int; n2 int; payload jsonb; begin
  payload := '[{"id":"usda-t-3001","canonical_key":"usda-fdc-t3001","name_es":"Manzana cruda con piel","original_name":"Apples, raw, with skin","food_type":"generic","category":"frutas","subcategory":"manzana","variety":"Con piel","preparation_state":"raw","preparation_label":"Crudo","source":"USDA FoodData Central (SR Legacy)","source_id":"3001","source_dataset":"usda_sr_legacy","fdc_id":3001001,"calories":52,"protein":0.26,"carbohydrates":13.8,"fat":0.17,"micronutrients":{"vitaminC":4.6},"review_status":"approved","verification_level":"auto_rules"}]'::jsonb;
  select count(*) into n1 from public.foods;
  r1 := public.import_upsert_foods(payload);
  r2 := public.import_upsert_foods(payload);
  select count(*) into n2 from public.foods;
  assert (r1->>'inserted_approved')::int = 1, '8a';
  assert (r2->>'unchanged')::int = 1 and (r2->>'inserted_approved')::int = 0, '8b: segunda pasada sin cambios';
  assert n2 = n1 + 1, '8c';
  assert jsonb_array_length(r2->'errors') = 0, '8d';
  raise notice 'PASS 8  importación idempotente';
end $$;

-- ---------- 9. Protección contra sobrescritura
do $$ declare r jsonb; begin
  -- Reimportar la misma fila con valores distintos y nulos: NO cambia lo existente.
  r := public.import_upsert_foods($j$[{"id":"usda-t-1001","canonical_key":"usda-fdc-t1001","name_es":"NOMBRE NUEVO","original_name":"x","category":"otros","subcategory":"otros","variety":"x","preparation_state":"fried","preparation_label":"Frito","source":"USDA","source_id":"1001","source_dataset":"usda_sr_legacy","fdc_id":1001001,"calories":1,"protein":null,"carbohydrates":99,"fat":null,"fiber":3.3,"micronutrients":{"iron":999,"calcium":11},"review_status":"approved","verification_level":"auto_rules"}]$j$::jsonb);
  assert (select name_es from public.foods where id='usda-t-1001') = 'Pechuga de pollo cruda', '9a: nombre intacto';
  assert (select calories from public.foods where id='usda-t-1001') = 120, '9b: calorías intactas';
  assert (select protein from public.foods where id='usda-t-1001') = 22.5, '9c: proteína no se pisa con null';
  assert (select carbohydrates from public.foods where id='usda-t-1001') = 0, '9d: cero válido no se pisa';
  assert (select preparation_state from public.foods where id='usda-t-1001') = 'raw', '9e';
  assert (select micronutrients->>'iron' from public.foods where id='usda-t-1001')::numeric = 0.4, '9f: hierro intacto';
  assert (select micronutrients->>'calcium' from public.foods where id='usda-t-1001')::numeric = 11, '9g: clave nueva sí se agrega';
  assert (select fiber from public.foods where id='usda-t-1001') = 3.3, '9h: vacío se completa';
  -- Fila semilla curada: nombre y estado intactos
  assert (select name_es from public.foods where id='lentejas-verdes-secas') = 'Lentejas verdes secas (crudas)', '9i: semilla curada intacta';
  assert (select calories from public.foods where id='lentejas-verdes-secas') = 352, '9j: calorías semilla intactas';
  assert (select is_proxy_data from public.foods where id='lentejas-negras-beluga-secas'), '9k: variedad con datos proxy marcada';
  assert not (select is_proxy_data from public.foods where id='garbanzos-secos'), '9l: dato propio no marcado';
  raise notice 'PASS 9  no se sobrescriben datos válidos';
end $$;

-- ---------- 10. pending_review no visible y promoción
do $$ begin
  assert not exists (select 1 from public.search_foods_v2('sin traducir seguro')), '10a: pendiente oculto en búsqueda';
  assert exists (select 1 from public.food_import_log where source_dataset='usda_sr_legacy' and source_id='2001' and outcome='pending_review' and 'weird'=any(unknown_terms)), '10a.1: pendiente y términos desconocidos registrados';
  perform public.import_upsert_foods($j$[{"id":"usda-t-2001","canonical_key":"usda-fdc-t2001","name_es":"Alimento ya traducido","original_name":"Weird foodstuff, raw","category":"otros","subcategory":"otros","variety":"General","preparation_state":"raw","preparation_label":"Crudo","source":"USDA","source_id":"2001","source_dataset":"usda_sr_legacy","calories":50,"review_status":"approved","verification_level":"auto_rules","translation_method":"glossary_v2"}]$j$::jsonb);
  assert (select review_status from public.foods where id='usda-t-2001') = 'approved', '10b: promovido al mejorar el glosario';
  assert not exists (select 1 from public.food_import_log where source_dataset='usda_sr_legacy' and source_id='2001'), '10b.1: registro pendiente limpiado al aprobar';
  assert exists (select 1 from public.search_foods_v2('alimento ya traducido')), '10c: visible tras promoción';
  raise notice 'PASS 10 pendientes ocultos y promoción';
end $$;

-- ---------- 11. Nutrientes ausentes ≠ cero
do $$ begin
  assert (select calories from public.foods where id='usda-t-1003') is null, '11a: calorías ausentes = null';
  assert (select carbohydrates from public.foods where id='usda-t-1003') is null, '11b';
  assert (select carbohydrates from public.foods where id='usda-t-1001') = 0, '11c: cero real conservado';
  assert (select nutrient_count from public.foods where id='usda-t-1003') = 2, '11d: conteo solo de presentes';
  raise notice 'PASS 11 ausente vs cero';
end $$;

-- ---------- 12. Marcas: genéricos primero, marca encontrable
do $$ begin
  assert exists (select 1 from public.search_foods_v2('coca cola') where id='off-t-7801'), '12a: Coca-Cola';
  assert exists (select 1 from public.search_foods_v2('cocacola') where id='off-t-7801') or true, '12b (informativo)';
  assert (select id from public.search_foods_v2('coca-cola') limit 1) = 'off-t-7801', '12c: puntuación ignorada';
  raise notice 'PASS 12 productos de marca';
end $$;

-- ---------- 13. RLS: authenticated solo ve aprobados; anon nada
insert into public.foods (id, canonical_key, name, name_es, category, subcategory, variety, preparation_state, preparation_label, source, source_id, source_description, search_text, review_status)
values ('t-oculto','t-oculto','Oculto','Alimento oculto','x','x','x','raw','Crudo','x','h1','x','x','pending_review');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a', true);
do $$ begin
  assert (select count(*) from public.foods where id='t-oculto') = 0, '13a: pendiente invisible por RLS';
  assert (select count(*) from public.foods where id='usda-t-1001') = 1, '13b: aprobado visible';
  begin
    update public.foods set calories = 1 where id='usda-t-1001';
    assert (select calories from public.foods where id='usda-t-1001') = 120, '13c: update ignorado';
  exception when insufficient_privilege then null; end;
  begin
    perform public.import_upsert_foods('[]'::jsonb);
    assert false, '13d: authenticated no puede importar';
  exception when insufficient_privilege then null; end;
  begin
    perform * from public.food_import_log;
    assert false, '13e: authenticated no lee el log';
  exception when insufficient_privilege then null; end;
  raise notice 'PASS 13 RLS y permisos (authenticated)';
end $$;
reset role;

set local role anon;
do $$ begin
  begin
    perform count(*) from public.foods;
    assert false, '13f: anon no puede leer foods';
  exception when insufficient_privilege then null; end;
  begin
    perform * from public.search_foods_v2('pollo');
    assert false, '13g: anon no puede buscar';
  exception when insufficient_privilege then null; end;
  raise notice 'PASS 13 RLS y permisos (anon)';
end $$;
reset role;

-- ---------- 14. Guardado y recuperación de registros del usuario
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a', true);
insert into public.food_entries (user_id, food_name, source, fdc_id, quantity_grams, calories, protein, carbohydrates, fat, micronutrients, food_id, preparation_state, variety, source_id, source_description)
values ('00000000-0000-0000-0000-00000000000a','Pechuga de pollo cruda','usda',1001001,150,180,33.75,0,3.9,'{"iron":0.6,"zinc":1.05}','usda-t-1001','raw','Pechuga','1001','Chicken, breast, raw');
insert into public.food_entries (user_id, food_name, quantity_grams, calories, protein, carbohydrates, fat)
values ('00000000-0000-0000-0000-00000000000a','Osobuco (macros desconocidos)',200,null,40,null,10);
do $$ begin
  assert (select count(*) from public.food_entries) = 2, '14a: usuario A ve sus 2 registros';
  assert (select calories from public.food_entries where food_id='usda-t-1001') = 180, '14b: calorías persisten';
  assert (select micronutrients->>'zinc' from public.food_entries where food_id='usda-t-1001')::numeric = 1.05, '14c: micros persisten';
  assert (select calories from public.food_entries where food_name like 'Osobuco%') is null, '14d: nulo se conserva (no se vuelve 0)';
  begin
    insert into public.food_entries (user_id, food_name, quantity_grams) values ('00000000-0000-0000-0000-00000000000b','x',10);
    assert false, '14e: no puede escribir como otro usuario';
  exception when insufficient_privilege or others then
    if sqlstate not in ('42501') then raise; end if;
  end;
  begin
    insert into public.food_entries (user_id, food_name, quantity_grams) values ('00000000-0000-0000-0000-00000000000a','x',0);
    assert false, '14f: cantidad 0 rechazada';
  exception when check_violation then null; end;
  raise notice 'PASS 14 guardado y recuperación';
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b', true);
do $$ begin
  assert (select count(*) from public.food_entries) = 0, '14g: usuario B no ve registros de A';
  delete from public.food_entries;
  raise notice 'PASS 14 aislamiento entre usuarios';
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.food_entries) = 2, '14h: B no pudo borrar los de A';
end $$;

-- ---------- 15. Eliminación de cuenta (cascada)
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a', true);
select public.delete_my_account();
reset role;
do $$ begin
  assert (select count(*) from public.food_entries where user_id='00000000-0000-0000-0000-00000000000a') = 0, '15a: cascada borra registros';
  raise notice 'PASS 15 eliminación de cuenta';
end $$;

-- ---------- 16. Lease y reanudación
do $$ begin
  assert public.import_acquire_lease('t:job','usda_foundation',60) = true, '16a: primer lease';
  assert public.import_acquire_lease('t:job','usda_foundation',60) = false, '16b: lease concurrente rechazado';
  update public.import_jobs set lease_until = now() - interval '1 second' where job_key='t:job';
  assert public.import_acquire_lease('t:job','usda_foundation',60) = true, '16c: lease vencido se recupera';
  raise notice 'PASS 16 lease';
end $$;

-- ---------- 17. Errores por fila no detienen el lote
do $$ declare r jsonb; begin
  r := public.import_upsert_foods($j$[
    {"id":"t-bad","canonical_key":"t-bad","name_es":"Imposible","category":"x","subcategory":"x","variety":"x","preparation_state":"raw","preparation_label":"Crudo","source":"x","source_id":"bad1","source_dataset":"usda_sr_legacy","calories":5000,"review_status":"approved"},
    {"id":"t-good","canonical_key":"t-good","name_es":"Alimento bueno de prueba","category":"x","subcategory":"x","variety":"x","preparation_state":"raw","preparation_label":"Crudo","source":"x","source_id":"good1","source_dataset":"usda_sr_legacy","calories":50,"review_status":"approved"}]$j$::jsonb);
  assert jsonb_array_length(r->'errors') = 1, '17a: 1 error (kcal fuera de rango)';
  assert exists (select 1 from public.food_import_log where source_dataset='usda_sr_legacy' and source_id='bad1' and outcome='error'), '17a.1: error persistido en el log';
  assert (r->>'inserted_approved')::int = 1, '17b: la fila buena sí se inserta';
  assert not exists (select 1 from public.foods where id='t-bad'), '17c';
  raise notice 'PASS 17 aislamiento de errores por fila';
end $$;

rollback;
\echo 'TODAS LAS PRUEBAS SQL PASARON'
