# Importación Open Food Facts en Nutremio

## Estrategia de fuentes

Nutremio mantiene dos rutas:

- **API v2 Search:** importación incremental filtrada por país. Se usa porque la búsqueda estructurada por filtros está disponible en v2; la API v3 actual todavía no ofrece esa búsqueda estructurada.
- **Dump JSONL:** ruta preferida para importaciones masivas. El importador filtra localmente los productos por los países seleccionados antes de mapearlos.

Open Food Facts marca la API v2 como obsoleta, aunque todavía compatible. Hay que revisar la documentación antes de cambiar la ruta API; no sustituirla por v3 hasta que exista una alternativa de búsqueda estructurada o se mantenga el filtro local sobre el dump.

Documentación oficial:
- API y estado de versiones: https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/
- Search v2: https://openfoodfacts.github.io/documentation/docs/Product-Opener/v2/search/get-search/

## Filtro de países

El filtro localizado es `countries_tags_en`.

- Los valores separados por coma significan AND.
- Los valores separados por barra vertical (`|`) significan OR.
- Nutremio usa OR para aceptar productos de cualquiera de estos mercados: España, Chile, México, Argentina, Colombia y Perú.
- El modo JSONL aplica la misma selección leyendo `countries_tags` o `countries_tags_en` de cada producto. Los registros sin país verificable no entran en el conjunto filtrado.


## Licencia y atribución

Open Food Facts establece licencias distintas por tipo de contenido:

- La base de datos: Open Database License (ODbL) 1.0.
- Los contenidos individuales: Database Contents License (DbCL) 1.0.
- Las imágenes de productos: Creative Commons Attribution-ShareAlike (CC BY-SA), con posibles derechos adicionales sobre elementos gráficos.

El importador actual no descarga ni incorpora imágenes de producto; importa campos de texto, códigos y datos nutricionales. Por tanto, no se debe reutilizar una foto de OFF sin cumplir también su licencia específica.

Atribución recomendada para la aplicación y para cualquier exportación de datos:

> Contiene información de Open Food Facts, disponible bajo la Open Database License (ODbL). Open Food Facts y sus colaboradores.

La ODbL incluye condiciones de atribución y compartir bajo la misma licencia las bases de datos derivadas. Antes de distribuir una base combinada con USDA, CIQUAL y datos curados, revisar cómo se aplica la obligación share-alike al conjunto resultante; no asumir que la licencia CC0 de USDA elimina las obligaciones de los datos OFF.

Referencias oficiales:
- Licencias: https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/tutorials/license-be-on-the-legal-side/
- Condiciones de reutilización: https://world.openfoodfacts.org/terms-of-use
- API y atribución: https://openfoodfacts.github.io/openfoodfacts-server/api/

## Buenas prácticas

- Limitar los campos solicitados en la API.
- Usar un User-Agent identificable con nombre, versión y URL del proyecto.
- Respetar el límite documentado de 10 búsquedas por minuto por IP; Nutremio espera 6,1 segundos entre páginas de API.
- Para cientos o miles de productos, preferir el dump JSONL en vez de recorrer toda la base mediante Search.
- Mantener checkpoints y reanudar desde la última página completa; las filas ya existentes se omiten o se deduplican en el RPC V2.
- Tratar los datos de Open Food Facts como datos comunitarios que requieren controles de calidad; no convertir nutrientes ausentes en cero ni aprobar nombres con restos de inglés.
