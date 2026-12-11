# Diagnóstico seguro de migraciones de Nutremio

La rama de integración conserva la migración legacy que ya existía en `main`:

- `202612100001_massive_catalog_pipeline.sql`

Las migraciones nuevas del catálogo V2 se renumeraron al día siguiente para evitar colisión de versiones y mantener el orden de dependencias:

1. `202612110001_catalog_v2_schema.sql`
2. `202612110002_catalog_v2_search.sql`
3. `202612110003_catalog_v2_import.sql`
4. `202612110004_massive_catalog_pipeline.sql`

Así cada archivo tiene una versión única y la cadena V2 se ejecuta después de la migración legacy del 10 de diciembre. No se modificó ni renumeró la migración legacy.

## Verificación previa en Supabase

Antes de ejecutar `supabase db push`, comparar el historial remoto con las versiones locales. La consulta es de solo lectura.

**Nombre de la consulta:** Diagnóstico de historial de migraciones de Nutremio

```sql
select
  version,
  to_jsonb(m) - 'statements' as migration_metadata
from supabase_migrations.schema_migrations as m
where version like '20261210%'
   or version like '20261211%'
order by version;
```

Para revisar el estado general del historial:

**Nombre de la consulta:** Resumen del historial de migraciones de Nutremio

```sql
select
  count(*) as total_migraciones,
  min(version) as primera_version,
  max(version) as ultima_version
from supabase_migrations.schema_migrations;
```

Si el historial no conserva el nombre de archivo, contrastar los objetos centrales de V2. No asumir que un único objeto prueba que toda la migración se aplicó.

**Nombre de la consulta:** Comprobar columnas del catálogo V2 de Nutremio

```sql
select
  table_name,
  column_name
from information_schema.columns
where table_schema = 'public'
  and table_name = 'foods'
  and column_name in (
    'source_dataset',
    'review_status',
    'verification_level',
    'locked',
    'is_proxy_data',
    'nutrient_count'
  )
order by column_name;
```

**Nombre de la consulta:** Comprobar funciones del catálogo V2 de Nutremio

```sql
select
  n.nspname as schema_name,
  p.proname as function_name
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('source_priority', 'import_upsert_foods', 'search_foods', 'search_foods_v2')
order by p.proname;
```

## Procedimiento

1. Confirmar si `202612100001` y `202612100004` están registradas y revisar su metadata; también buscar cualquier versión `202612100002` o `202612100003`.
2. Confirmar si las versiones `202612110001` a `202612110004` ya están registradas.
3. Comparar el estado real de los objetos con el contenido de las migraciones nuevas.
4. Si aparece una versión antigua que corresponda a una migración V2 o a la migración legacy renumerada, detenerse y reconciliar el historial antes de ejecutar nuevas migraciones. En particular, no ejecutar `202612110001` si el esquema V2 ya se aplicó bajo `202612100001`, ni `202612110004` si la migración equivalente ya se aplicó bajo `202612100004`.
5. Solo si se confirma que las migraciones nuevas no están aplicadas ni equivalentes a versiones anteriores, ejecutar la cadena V2 en orden mediante el flujo normal de migraciones.

No borrar filas del historial, no insertar versiones manualmente y no ejecutar importaciones masivas durante este diagnóstico.

## Estado actual

- Las versiones locales nuevas son únicas; la migración legacy conserva su versión original.
- No se han ejecutado migraciones remotas desde este trabajo.
- No se ha iniciado una importación masiva.
- La rama de integración permanece separada de `main`.
