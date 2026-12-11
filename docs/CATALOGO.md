# Nutremio – Catálogo v2: diagnóstico, arquitectura y puesta en marcha

> Estado: **nada de esto se ha desplegado, ejecutado en producción ni importado.** Todo requiere tu autorización (ver "Puesta en marcha").

## 1. Diagnóstico (errores encontrados)
| # | Error | Causa | Consecuencia |
|---|---|---|---|
| 1 | Importador manual | `importar-usda` exigía clasificar cada fdcId a mano; 2 consultas + 1 insert por alimento; sin cursor, log ni control de límite | Catálogo limitado a ~57 legumbres, no escalable |
| 2 | Energía nula | Solo leía nutriente 1008; Foundation usa Atwater (2047/2048) | Alimentos sin calorías |
| 3 | Duplicados | Semilla vs `usda-<id>`; sin clave de identidad | Mismo alimento repetido |
| 4 | Búsqueda lenta e inexacta | `search_foods` normalizaba y concatenaba columnas por fila, sin índice; frase literal ("pechuga pollo" fallaba) | Resultados faltantes y lentitud |
| 5 | Macros en null | `fromCatalogJson` ignoraba filas planas del RPC | Guardar alimento perdía calorías/macros |
| 6 | `detalle-alimento` | Devolvía fila cruda; Dart lanzaba "USDA no entregó nutrientes" | Error al abrir detalle |
| 7 | Filtro de estado en cliente | Se filtraba solo entre los primeros 40 resultados | Alimentos válidos ocultos |
| 8 | Sin separación aprobado/pendiente | Todo visible | Traducciones dudosas visibles |
| 9 | `food_entries.source_id/description` solo en migración 202612090001 | Esquema disperso | Riesgo de columnas ausentes |
| 10 | Datos proxy en semilla | Lentejas verde/pardina/Beluga comparten valores USDA 172420; CIQUAL compartido en roja/amarilla cocida | Nutrición idéntica presentada como distinta → marcado `is_proxy_data` (no se alteró) |
| 11 | numeric(8,2) | Redondeo | Pérdida de precisión → numeric(12,3) |

Nota honesta: el riesgo de duplicado local/remoto queda mitigado porque el upsert reutiliza filas de la semilla por `fdc_id`.

## 2. Arquitectura
- **Fuentes**: USDA Foundation, SR Legacy, FNDDS y Branded, además de Open Food Facts para productos comerciales. Las Edge Functions cubren Foundation, SR Legacy y FNDDS; USDA Branded se procesa mediante el importador Python bulk/API, no mediante la Edge Function actual.
- **Traducción**: traductor por reglas (glosario EN→ES, sin IA). Término desconocido → `pending_review` (oculto). Platos/recetas → `rejected`.
- **Estados de revisión**: `review_status` approved/pending_review/duplicate/rejected; las 57 semillas locales revisadas se importan como `curated` y `locked`; las fuentes automáticas reciben `auto_rules` si pasan los controles o `unverified` si quedan pendientes.
- **Importación**: `import_upsert_foods` idempotente, rellena solo nulos, nunca sobrescribe datos completos; cursor en `import_jobs`; registro en `food_import_log`; lease anti-concurrencia; aislamiento de errores por fila.
- **Búsqueda**: `search_foods_v2` (SECURITY DEFINER con filtro explícito aprobado/no receta): AND por palabras, singular/plural, acentos, sinónimos/regionales, tolerancia a errores, ranking exacto > alias > prefijo; genérico antes que marca; una fila por identidad.
- **Flutter**: Edge `buscar-alimentos` → fallback RPC; formato único `mapCatalogRow`; nutrientes ausentes = null (≠ 0).

## 3. Archivos nuevos/modificados
- SQL V2: `202612110001_catalog_v2_schema.sql`, `202612110002_catalog_v2_search.sql`, `202612110003_catalog_v2_import.sql` y `202612110004_massive_catalog_pipeline.sql`. La migración legacy `202612100001_massive_catalog_pipeline.sql` conserva su versión anterior. Tests SQL: `supabase/tests/`.
- Edge: `_shared/*` (nutrients, glossary, classify, quality, mapper, portions, usda_client, importer, off, importer_off, db_supabase, auth, catalog_api), `buscar-alimentos`, `detalle-alimento`, `importar-usda`, `importar-openfoodfacts`.
- Script: `scripts/run-import.mjs`.
- Dart: `lib/domain/food_catalog.dart`, `lib/domain/nutrition.dart`, `lib/services/food_repository.dart`, `lib/screens/food_search_screen.dart`; test `test/catalog_integration_test.dart`.
- Recomendado borrar luego: `main.dart` y `services/auth_service.dart` sueltos en la raíz (copias obsoletas) y renombrar el paquete `contalix`.

## 4. Secretos
- `USDA_API_KEY`: necesaria para importar USDA por API; no se necesita para leer los archivos bulk oficiales.
- `USDA_IMPORT_SECRET`: secreto aleatorio para autorizar las Edge Functions de importación; se configura en Supabase y se envía como `x-import-secret` desde `scripts/run-import.mjs`.
- `SUPABASE_URL` y `SUPABASE_ANON_KEY` se usan para llamar las Edge Functions desde `scripts/run-import.mjs`. `SUPABASE_SERVICE_ROLE_KEY` solo se usa en el entorno servidor o en el importador Python local; nunca en Flutter, GitHub ni archivos versionados.

## 5. Despliegue (tras tu autorización y con copia de seguridad)
1. Respaldo de la base.
2. Aplicar en orden: 202612110001 → 202612110002 → 202612110003 → 202612110004. Antes, comparar el historial remoto siguiendo `docs/NUTREMIO_MIGRATION_CHECK.md`; no ejecutar si hay una versión ya aplicada con otro contenido.
3. `supabase functions deploy buscar-alimentos detalle-alimento importar-usda importar-openfoodfacts`

## 6. Importación por etapas
Variables: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `USDA_IMPORT_SECRET`.
1. `node scripts/run-import.mjs foundation --dry-run` (revisar) → sin `--dry-run`.
2. `sr_legacy` → `fndds` → `off:chile`. Para USDA Branded en la carga inicial, usar `scripts/import_usda_bulk.py --dataset branded --mode bulk-json --input <archivo-oficial.zip>` con `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` protegidas.
3. `reclassify:<dataset>` tras ampliar el glosario; revisar la vista `import_unknown_terms`.
4. Vista `catalog_coverage` para ver avance. Se puede reanudar; `--restart` reinicia el cursor.

## 7. Resultados de pruebas
| Suite | Resultado |
|---|---|
| SQL (PostgreSQL 16 local, 17 pruebas: búsqueda, sinónimos, variedades, preparaciones, exclusión de recetas, sin duplicados, importación, no sobrescritura, nutrientes ausentes, RLS, guardar/recuperar, eliminación de cuenta) | **Todas pasaron**; migraciones aplicadas 2 veces sin error |
| TypeScript (`node --test`, 35 pruebas: mapeo, unidades, clasificador, importador con fakes, errores API/429) | **35/35** |
| Rendimiento búsqueda (300k filas sintéticas) | 3–30 ms típico; ~230 ms peor caso |
| Dart/Flutter (`test/catalog_integration_test.dart` + existentes) | **NO ejecutadas** (sin SDK Flutter aquí); solo balance de paréntesis verificado |
| Compilación de la app | **No ejecutada** |
| Runtime Deno de las Edge Functions | **No ejecutado** |
| Llamadas reales a USDA / Open Food Facts | **No ejecutadas** (red bloqueada); verificado con fixtures del formato documentado |
| `run-import.mjs` | Solo sintaxis |

## 8. Limitaciones
- Cobertura del glosario parcial: muchos alimentos USDA quedarán `pending_review` (ocultos) hasta ampliar el glosario.
- "Coca-Cola", "vienesas": dependen de la importación de Open Food Facts / término `frankfurter`.

## 9. Probar en web y Android
1. `flutter pub get` y `flutter test` (primera comprobación de las pruebas Dart).
2. Web: `flutter run -d chrome`. Buscar: pollo, pechuga de pollo, lentejas, arroz, palta, sardinas; probar chips de estado.
3. Android: `flutter run` con dispositivo conectado, o `flutter build apk`. Guardar un alimento, cambiar gramos y revisar calorías en el diario.
