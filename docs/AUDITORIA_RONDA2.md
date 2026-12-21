# Nutremio — Ronda 2 (2026-12-20)

Base: commit local `a9317e1bc26f178298643edc88f508bb4ae6bdae` (rama `fix/nutremio-auditoria-2026-12-17`).
Esta ronda **no hace commits**: el resultado es un árbol de trabajo con cambios sin confirmar.
Nada se desplegó ni se aplicó en producción.

## Pendientes resueltos
1. **Lease**: `runUsdaStep` y `runOffStep` liberan la lease en TODA salida (completed anticipado, excepción antes del bloque principal, éxito, fallo). Solo se escribe `lease_until = null`; no se altera estado ni cursor. Si liberar falla, la lease caduca sola (TTL = presupuesto + 60 s) y no se oculta el resultado.
2. **Root beer / alcohol**: `isAlcoholicBeverage` (classify.ts) evalúa la CABEZA del nombre, no cualquier «beer». Hallazgo adicional: «Alcoholic beverage, beer/wine…» se aprobaba como Cerveza/Vino porque la categoría USDA real es «Alcoholic Beverages» y la lista excluía «beverages, alcoholic». Ahora el alcohol se rechaza (`bebida_alcoholica`) hasta que producto decida. Root beer, ginger beer, beer salami, beer-battered, vinagres de vino, mezclas «whiskey sour» y vinos sin alcohol NO se tratan como alcohol. `CLASSIFIER_VERSION` → `glossary_v40`.
3. **skippedNotPriority**: significa «fila pendiente que no es candidata prioritaria; se deja intacta». Ahora se informa el motivo (`skippedReasons`) y hasta 50 ids de muestra (`skippedIds`), también agregados en `reclassify_all`. `examined = proyectadas/promovidas + stillPending + skippedNotPriority`. No se cambia ningún estado.
4. **fdc_id**: varias semillas curadas comparten FDC como referencia proxy (p. ej. 172420). `detalle-alimento` ya no devuelve una fila arbitraria: solo una coincidencia inequívoca (fila única, o única fila USDA con source_id = fdc); si no, consulta USDA en vivo. En SQL se verificó que un USDA con FDC proxy queda `duplicate` con traza, que FDC distintos no se fusionan y que mismo `source_id` en fuentes distintas no se mezcla. No se agregó índice único sobre fdc_id (rompería el uso proxy).

## Hallazgos adicionales de la auditoría
- `catalog_review_approve` (aprobación manual) no comprobaba duplicados; con el índice único un duplicado abortaba todo el lote. Nueva migración `202612200001_review_approve_block_duplicates.sql`.
- El importador de Open Food Facts tenía los mismos defectos (lease y cursor atascado ante un producto defectuoso): ahora usa lease segura, `recordFailures` y cuarentena; `dryRun` pasa por `readOnlyDb`.
- `buscar-alimentos` devolvía `err.message` al cliente: ahora mensaje genérico.
- Glosario: añadidos «sin vitaminas A y D agregadas», «negro y rojo» (caviar) y `Seeds, poppy seed`. Legumbres: sin cambios (fijadas por pruebas).

## Impacto de v40 en datos existentes
Solo afecta clasificaciones nuevas. Filas ya aprobadas NO se modifican. Para revisar a mano si hay alcohol ya aprobado (solo lectura):
```sql
select id, name_es, original_name from public.foods
where review_status = 'approved'
  and (source_category ilike 'alcoholic beverages' or original_name ilike 'alcoholic beverage%' or subcategory = 'alcohólicas');
```

## Auditoría de seguridad y datos (resultado)
| Punto | Resultado |
|---|---|
| dryRun sin escrituras | `readOnlyDb` (Proxy) en USDA, OFF, reclassify y reevaluación; pruebas con lista de escrituras vacía. |
| Promoción con duplicados | RPC de importación (ya corregida) + aprobación manual (nueva migración); índice único parcial si no hay duplicados previos. |
| Reevaluación no aprueba mal | Usa el mismo clasificador; prueba nueva: alcohol rechazado no se promueve ni forzado. |
| Reintentos sin duplicados | `import_log_record_failures` es upsert por (dataset, source_id); pruebas R1–R7 y X5. |
| Errores sin secretos | Las 4 funciones devuelven mensajes genéricos; el clave USDA no se devuelve. |
| Secretos | `timingSafeEqual` en ambas funciones de importación. |
| Migraciones | Idempotentes (aplicadas 2 veces sin pérdida de datos: 57/57/0 antes y después). |
| Concurrencia | Importación: prueba de 2 sesiones. Aprobación manual: mismo candado por identidad, SIN prueba concurrente propia. |

## Decisiones de producto pendientes (sin cambios; requieren su respuesta)
- Bebidas alcohólicas: hoy rechazadas. ¿Entran? ¿Con qué etiqueta?
- Miel, azúcar, chocolate, mermeladas, avena de «Breakfast Cereals», granola, palomitas, salsa marinara: siguen rechazadas por categoría.
- Alimentos infantiles, snacks, comidas preparadas, restaurantes/fast food.
- Productos de «Branded»: la ruta en vivo los muestra siempre sin verificar.

## Riesgos / límites
- Sin Deno: los `index.ts` de las funciones Edge no se ejecutaron ni tienen typecheck.
- Sin Flutter/Dart ni USDA/OFF reales ni datos de producción.
- Filas ya aprobadas conservan nombres anteriores (Aguacate/Frijoles) y, si existen, alcohol aprobado en v39 o anterior.
