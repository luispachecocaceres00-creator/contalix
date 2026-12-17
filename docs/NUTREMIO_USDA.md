# Importación USDA FoodData Central en Nutremio

## Fuentes incluidas

El importador contempla Foundation Foods, SR Legacy, FNDDS y Branded. La ruta API usa FoodData Central con una API key de data.gov; las rutas bulk leen los archivos descargados de cada dataset y son preferibles para una carga inicial completa.

## Límites de API

La documentación oficial indica un límite predeterminado de 1.000 solicitudes por hora y por IP. Si se excede, la clave puede quedar bloqueada temporalmente. Nutremio espera 3,7 segundos entre cada solicitud API, tanto en Python como en Edge Functions; el importador Edge persiste la hora de la última solicitud para mantener el intervalo al reanudar.

- Guía oficial: https://fdc.nal.usda.gov/api-guide/
- La API requiere una clave en cada solicitud.
- No incluir la clave en el repositorio, logs, URLs compartidas ni reportes.
- Los endpoints de listado permiten hasta 200 alimentos por página.
- Los datos de FoodData Central son CC0 1.0; se recomienda atribuir USDA FoodData Central.

## Estrategia recomendada

- **Carga inicial:** descargar los archivos bulk oficiales de Foundation, SR Legacy, FNDDS y Branded; usar modo bulk para evitar recorrer el catálogo con solicitudes API.
- **Actualizaciones incrementales:** usar modo API, con paginación, checkpoints y la pausa de 3,7 segundos.
- **Reanudación:** continuar desde la última página completa. Si el límite de una ejecución corta una página, repetirla de forma idempotente.
- **Calidad:** no convertir nutrientes ausentes en cero. Los nombres sin traducción fiable o sin categoría reconocible deben quedar pendientes de revisión.
- **Trazabilidad:** conservar FDC ID, dataset de origen y atribución USDA.

La API es útil para búsquedas y actualizaciones puntuales; los archivos bulk son la vía adecuada para integrar grandes volúmenes.
