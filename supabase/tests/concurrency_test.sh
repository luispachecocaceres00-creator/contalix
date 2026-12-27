#!/usr/bin/env bash
# Dos promociones concurrentes con la MISMA identidad: solo una puede quedar aprobada.
# Escribe y borra filas de prueba (ids usda-98xx): úsalo SOLO en una base local desechable.
set -euo pipefail
: "${DATABASE_URL:?Define DATABASE_URL de una base de pruebas}"
case "$DATABASE_URL" in *supabase.co*|*pooler.supabase.com*) echo "Rechazado: parece producción"; exit 2;; esac
P="psql $DATABASE_URL -v ON_ERROR_STOP=1 -qAt"
$P -c "delete from public.foods where id like 'usda-98%'; delete from public.food_import_log where source_id like '98%';"
mk() { # id nombre estado
  echo "select public.import_upsert_foods(jsonb_build_array(jsonb_build_object('id','usda-$1','canonical_key','usda-fdc-$1','name_es','$2','source','t','source_dataset','usda_sr_legacy','source_id','$1','review_status','$3','category','verduras','subcategory','t','variety','General','preparation_state','raw','preparation_label','x','calories',10,'protein',1,'carbohydrates',1,'fat',1,'unknown_terms','[]'::jsonb)));"
}
{ echo "set role service_role;"; mk 9801 'Remolacha prueba' pending_review; mk 9802 'Remolacha x' pending_review; } | $P >/dev/null
# Sesión A: promueve y retiene la transacción 3 s antes de confirmar.
( { echo "set role service_role; begin;"; mk 9801 'Remolacha concurrente' approved; echo "select pg_sleep(3); commit;"; } | $P >/dev/null ) &
sleep 1
# Sesión B: misma identidad, arranca mientras A retiene el candado.
{ echo "set role service_role; begin;"; mk 9802 'Remolacha concurrente' approved; echo "commit;"; } | $P >/dev/null
wait
$P -c "grant select on public.foods to service_role" >/dev/null 2>&1 || true
N=$($P -c "select count(*) from public.foods where id in ('usda-9801','usda-9802') and review_status='approved'")
D=$($P -c "select count(*) from public.foods where id in ('usda-9801','usda-9802') and review_status='duplicate'")
$P -c "delete from public.foods where id like 'usda-98%'; delete from public.food_import_log where source_id like '98%';"
if [ "$N" = "1" ] && [ "$D" = "1" ]; then echo "PASS concurrencia: 1 aprobada, 1 duplicate"; else echo "FALLO concurrencia: aprobadas=$N duplicadas=$D"; exit 1; fi
