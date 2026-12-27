# NUTREMIO — Auditoría y corrección integral

Actúa como ingeniero senior especializado en Flutter, Dart, PostgreSQL, Supabase, Edge Functions (Deno/TypeScript), USDA FoodData Central y Open Food Facts.

Tu tarea es AUDITAR, CORREGIR Y MEJORAR este proyecto completo. No te limites a dar recomendaciones: modifica los archivos necesarios, añade pruebas y entrega los archivos corregidos.

## Objetivo del producto
Nutremio es una aplicación de nutrición en Flutter + Supabase. El catálogo debe tener cobertura amplia, comparable con Cronometer, con nombres y etiquetas en español. Debe distinguir alimentos individuales por variedad y estado de preparación. No debe convertir recetas o platos preparados en alimentos genéricos.

## Requisitos funcionales
- Catálogo amplio de alimentos genéricos, variedades, legumbres, cereales, carnes, pescados, frutas, verduras, lácteos, etc.
- Diferenciar estados: crudo, seco, cocido, hervido, al vapor, horneado, asado, a la plancha, frito, en conserva escurrido/en líquido, congelado, fermentado, deshidratado, entre otros pertinentes.
- Datos nutricionales trazables a su fuente e identificador original.
- Importación desde USDA FoodData Central (Foundation, SR Legacy, FNDDS y Branded) y Open Food Facts, con atención a la cobertura de Chile.
- Traducciones al español fiables. Los términos desconocidos o clasificaciones dudosas deben quedar pendientes y ocultos, no inventarse.
- Importación por lotes, reanudable, idempotente, con control de concurrencia y límites de llamadas.
- No sobrescribir nutrientes válidos existentes. Completar únicamente valores nulos y añadir micronutrientes sin eliminar los existentes.
- Proteger los alimentos curados y bloqueados contra cambios automáticos.
- Evitar duplicados sin confundir variedades o estados de preparación diferentes.
- Buscador en español tolerante a tildes, plurales, sinónimos, nombres regionales y errores tipográficos.
- No mostrar recetas como alimentos individuales.
- La aplicación debe registrar alimentos y sumar correctamente calorías, macronutrientes y micronutrientes.

## Contexto técnico ya comprobado
- Las tres migraciones `202612110001_catalog_v2_schema.sql`, `202612110002_catalog_v2_search.sql` y `202612110003_catalog_v2_import.sql` se probaron correctamente en una base PostgreSQL 16 temporal de Docker bajo sus nombres anteriores; los mismos archivos se renumeraron posteriormente como `202612110001`–`202612110003` para evitar la colisión con la migración legacy que ya existía en `main`.
- La semilla `supabase/seed_legumes.sql` contiene 57 registros y se cargó correctamente en esa base temporal.
- Después de cargarla, los 57 alimentos estaban `approved`, `curated`, pero `locked=false`; se actualizaron a `locked=true` únicamente en la base temporal para reproducir la protección esperada.
- La prueba `supabase/tests/catalog_tests.sql` pasó las pruebas 1 a 8:
  1. búsqueda en español;
  2. orden, tildes, plurales y erratas;
  3. sinónimos y nombres regionales;
  4. variedades;
  5. preparaciones;
  6. recetas excluidas;
  7. ausencia de duplicados;
  8. importación idempotente.
- La prueba 9 se detuvo con: `ERROR: 9k: variedad con datos proxy marcada`. Hay que identificar la condición exacta y corregir la causa, no debilitar la prueba sin justificación.
- El proceso se detuvo en ese error; las pruebas posteriores no están verificadas.
- Las pruebas TypeScript existentes se ejecutaron anteriormente: 35/35 pasaron con `node --test supabase/functions/_tests/*.test.ts`.
- En el entorno de Codespaces no estaba disponible Flutter (`flutter: command not found`), ni estaba instalado Supabase CLI. Por tanto, no afirmar que Flutter compila ni que las Edge Functions se han desplegado o probado en Deno.
- No se ha desplegado esta revisión a Supabase de producción ni se han importado nuevos alimentos en producción.
- El proyecto contiene ya 57 alimentos curados que existen en producción. No se debe volver a ejecutar allí la semilla.

## Auditoría requerida

### 1. SQL y modelo de datos
Revisa todas las migraciones, esquema, semilla y pruebas.
- Corrige el fallo de la prueba 9 y ejecuta/valida las pruebas restantes.
- Comprueba claves únicas, identidad canónica, duplicados, estados de revisión y bloqueo.
- Verifica RLS, FORCE ROW LEVEL SECURITY, SECURITY DEFINER, search_path, permisos y grants.
- Comprueba que ninguna función privilegiada pueda ser invocada por anon o authenticated.
- Comprueba el manejo de NULL frente a cero y la preservación de nutrientes.
- Comprueba que la importación no pueda sobrescribir alimentos curados ni datos nutricionales válidos.
- Revisa la lógica de `identity_key`, datos proxy y variantes.
- Asegura que la semilla no contradiga las reglas de protección.

### 2. Importadores
Audita `importar-usda`, `importar-openfoodfacts` y código compartido.
- Reanudación real tras interrupciones.
- Lease correcto, expiración, liberación y trabajos completados.
- Idempotencia ante reintentos.
- Paginación/cursor correcto y sin saltos ni duplicados.
- Límites de lotes y rate limiting.
- Manejo de errores HTTP, respuestas incompletas y datos inválidos.
- Conversión de unidades y nutrientes.
- Identificadores y procedencia de cada registro.
- Open Food Facts: paginación, filtros, idioma, países y productos chilenos.
- USDA: datasets, IDs, FDC, nutrientes y fechas.
- Seguridad de secretos: ninguna API key o token en código cliente o logs.
- No inventar traducciones ni valores nutricionales.

### 3. Buscador
Audita SQL, Edge Functions y Flutter:
- Consultas en español, tildes, singular/plural, errores tipográficos y orden de palabras.
- Sinónimos y nombres regionales.
- Distinción clara de variedades y estados de preparación.
- Evitar resultados duplicados y priorizar alimentos fiables/curados.
- Paginación y límites.
- No mostrar pendientes, rechazados, duplicados ni recetas.
- Rendimiento e índices.

### 4. Flutter
Audita toda la aplicación:
- Compatibilidad entre modelos Dart, repositorios, funciones SQL y Edge Functions.
- Búsqueda y selección de alimentos.
- Guardado de porciones y gramos.
- Suma correcta de calorías, macros y micronutrientes.
- Manejo de errores y estados de carga.
- Autenticación, RLS y eliminación de cuenta.
- No romper las pantallas o flujos existentes.

### 5. Calidad de datos
- Detecta nutrientes imposibles, unidades mezcladas, duplicados, perfiles proxy mal etiquetados y variedades sin datos específicos.
- Nunca presentes un perfil genérico como si fuera específico de una variedad.
- Mantén la trazabilidad y declara incertidumbres.
- Interfaz y nombres visibles en español.

## Forma de trabajo
1. Primero inspecciona el proyecto completo y entrega una lista priorizada de defectos reales con archivo y ubicación.
2. Después corrige los defectos directamente en los archivos.
3. Amplía las pruebas para cubrir los casos límite y regresiones.
4. Ejecuta todas las pruebas que estén disponibles en tu entorno.
5. No inventes resultados de pruebas que no hayas podido ejecutar.
6. No elimines pruebas para conseguir que todo aparezca como aprobado.
7. No reemplaces datos reales por datos ficticios para ocultar errores.
8. Conserva las funciones y flujos existentes salvo que haya una razón técnica documentada para cambiarlos.
9. Entrega un resumen de archivos modificados, causas corregidas, pruebas ejecutadas y pruebas pendientes.
10. Si una decisión requiere información externa o una clave API, deja el paso documentado y no inventes credenciales.

## Restricciones críticas
- NO ejecutar SQL contra Supabase de producción.
- NO desplegar Edge Functions.
- NO importar datos a producción.
- NO modificar ni eliminar los 57 alimentos curados existentes.
- NO incluir secretos en el código, archivos de salida ni respuestas.
- NO hacer commit ni push automáticamente.
- Trabaja sobre una copia del proyecto y devuelve los archivos completos corregidos.

El resultado debe ser un proyecto coherente y comprobable, no solamente una lista de sugerencias.
