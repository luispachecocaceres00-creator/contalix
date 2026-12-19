# Correcciones de la auditoría Nutremio (2026-12-17)

Rama de trabajo: `fix/nutremio-auditoria-2026-12-17` (base: `integracion/patch-nutremio-ai-studio`).
Nada de esto está desplegado ni aplicado en producción.

## Orden de despliegue (cuando el propietario lo autorice)
1. Revisar en producción que no haya aprobados duplicados por identidad (la migración 0001 solo crea el índice único si no los hay).
2. Aplicar migraciones `202612170001`, `0002`, `0003` (idempotentes) **antes** de desplegar las funciones (las funciones escriben columnas nuevas).
3. Desplegar `importar-usda`, `importar-openfoodfacts`, `detalle-alimento`.

## Cambio de contrato dryRun
En `reclassify`/`reclassify_all` con `dryRun:true`, `promoted` es siempre 0 y la proyección va en `projectedPromotions`.
Cualquier cliente que leyera `promoted` en simulaciones debe leer `projectedPromotions`.

## CLASSIFIER_VERSION v38 → v39
No modifica filas aprobadas (el upsert solo rellena nulos). Los pendientes toman v39 al reclasificarse; los rechazados con versión anterior son reevaluables con `reevaluate_rejected`.

## Decisiones de producto PENDIENTES (comportamiento actual conservado, fijado por tests)
Avena, granola, miel, azúcar, chocolate, mermeladas, palomitas, salsa marinara siguen rechazadas por `categoria_excluida:<cat>`.
Tampoco se decidió: cereales, dulces/ingredientes, snacks, comidas preparadas, restaurantes/fast food, alimentos infantiles, alcohol.

## Falsos positivos de plato corregidos (excepciones justificadas en `DISH_INGREDIENT_EXCEPTIONS`)
Taco shells, crackers con «soup» entre paréntesis, dinner/hamburger rolls, sandwich cookies → aprobados; cottonseed meal y salad dressing → pendientes de revisión; sopa miso, lasaña, pizza, etc. siguen rechazados.

## Traducciones
Nombres primarios chilenos (palta, frutilla, arvejas, maní, porotos); el término previo queda como sinónimo. Las filas ya aprobadas conservan su nombre anterior (no se tocan): un catálogo mixto hasta que el propietario autorice una migración de nombres.

## Seguridad
- Secreto de importación con `timingSafeEqual`; errores internos solo en logs.
- `importar-usda` importaba una ruta inexistente (`./_shared/`); corregida.
- CORS `*` sin cambios: las funciones privilegiadas exigen `x-import-secret`; `detalle-alimento` usa JWT en cabecera (sin cookies). Restringir orígenes no aporta frente a clientes no-navegador.
- Las RPC nuevas son `service_role` únicamente.
- No hay `config.toml` en el repo: `verify_jwt` de cada función no se pudo verificar.

## Pendiente / no corregido
- Lease no liberada en retorno temprano `completed` (P8).
- `\bbeer\b` excluye root beer en reclassify; `skippedNotPriority` silencioso.
- `fdc_id` ambiguo en filas semilla (comparten FDC 172420).
- `translator.ts`, `taxonomy.ts`, `dedup.ts` son código sin uso (no se borraron).
