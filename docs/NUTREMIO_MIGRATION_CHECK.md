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

## Cómo interpretar el resultado

1. Comprobar si aparece `202612100001` y qué nombre de migración está asociado.
2. Comprobar si aparecen `202612100002`, `202612100003` y `202612100004`.
3. Comparar esos resultados con los archivos locales de `supabase/migrations`.
4. Elegir una renumeración que no vuelva a ejecutar migraciones ya aplicadas y que mantenga el orden de dependencias V2.

La consulta es solo de lectura. No borrar filas del historial, no insertar versiones manualmente y no ejecutar migraciones hasta resolver la secuencia.

## Estado actual

- No se han ejecutado migraciones remotas desde este trabajo.
- No se ha iniciado una importación masiva.
- La rama de integración permanece separada de `main`.
