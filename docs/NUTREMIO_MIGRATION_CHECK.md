# Diagnóstico seguro de migraciones de Nutremio

La rama de integración contiene dos archivos locales con la misma versión `202612100001`:

- `202612100001_catalog_v2_schema.sql`
- `202612100001_massive_catalog_pipeline.sql`

No se debe ejecutar `supabase db push`, renumerar ni importar el catálogo hasta conocer qué versiones están registradas en el proyecto remoto. El historial remoto es la fuente necesaria para elegir una secuencia compatible.

## Consulta SQL en Supabase

**Nombre de la consulta:** Diagnóstico de historial de migraciones de Nutremio

Ejecutar en SQL Editor, sin modificar datos:

```sql
select
  version,
  to_jsonb(m) - 'statements' as migration_metadata
from supabase_migrations.schema_migrations as m
where version like '20261210%'
order by version;
```

Para revisar el estado general del historial:

```sql
select
  count(*) as total_migraciones,
  min(version) as primera_version,
  max(version) as ultima_version
from supabase_migrations.schema_migrations;
```

## Si el historial remoto no guarda el nombre del archivo

**Nombre de la consulta:** Comprobar objetos del esquema V2 de Nutremio

Esta consulta de solo lectura ayuda a determinar si los objetos centrales de V2 ya existen:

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
  and p.proname in ('source_priority', 'import_upsert_foods', 'search_foods')
order by p.proname;
```

## Cómo interpretar el resultado

1. Comprobar si aparece `202612100001` y qué nombre de migración está asociado en `migration_metadata`, si está disponible.
2. Comprobar si aparecen `202612100002`, `202612100003` y `202612100004`.
3. Si no existe el nombre de archivo, usar las consultas de objetos para contrastar qué partes de V2 ya están instaladas; no asumir que un único objeto prueba que toda la migración se aplicó.
4. Comparar esos resultados con los archivos locales de `supabase/migrations`.
5. Elegir una renumeración que no vuelva a ejecutar migraciones ya aplicadas y que mantenga el orden de dependencias V2.

Todas las consultas son solo de lectura. No borrar filas del historial, no insertar versiones manualmente y no ejecutar migraciones hasta resolver la secuencia.

## Estado actual

- No se han ejecutado migraciones remotas desde este trabajo.
- No se ha iniciado una importación masiva.
- La rama de integración permanece separada de `main`.
