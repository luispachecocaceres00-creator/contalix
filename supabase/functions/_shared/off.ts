// Adaptador de Open Food Facts (productos comerciales).
// NOTA: no se pudo probar contra la API real desde el entorno de desarrollo
// (red restringida); la forma de la respuesta sigue la documentación pública.

import { atwaterEstimate, checkQuality } from './quality.ts';

const G_TO: Record<string, number> = { g: 1, mg: 1e3, ug: 1e6 };

// clave OFF (por 100 g, en gramos) → [clave interna, unidad destino]
const OFF_MICROS: Array<[string, string, 'mg' | 'ug' | 'g']> = [
  ['sodium_100g', 'sodium', 'mg'], ['salt_100g', 'salt', 'g'],
  ['potassium_100g', 'potassium', 'mg'], ['calcium_100g', 'calcium', 'mg'],
  ['iron_100g', 'iron', 'mg'], ['magnesium_100g', 'magnesium', 'mg'], ['zinc_100g', 'zinc', 'mg'],
  ['phosphorus_100g', 'phosphorus', 'mg'], ['vitamin-c_100g', 'vitaminC', 'mg'], ['vitamin-a_100g', 'vitaminA', 'ug'],
  ['vitamin-d_100g', 'vitaminD', 'ug'], ['vitamin-e_100g', 'vitaminE', 'mg'], ['vitamin-k_100g', 'vitaminK', 'ug'],
  ['vitamin-b1_100g', 'vitaminB1', 'mg'], ['vitamin-b2_100g', 'vitaminB2', 'mg'], ['vitamin-pp_100g', 'vitaminB3', 'mg'],
  ['pantothenic-acid_100g', 'vitaminB5', 'mg'], ['vitamin-b6_100g', 'vitaminB6', 'mg'], ['vitamin-b9_100g', 'vitaminB9', 'ug'],
  ['vitamin-b12_100g', 'vitaminB12', 'ug'], ['cholesterol_100g', 'cholesterol', 'mg'], ['trans-fat_100g', 'transFat', 'g'],
  ['caffeine_100g', 'caffeine', 'mg'], ['alcohol_100g', 'alcohol', 'g'],
];

const EXCLUDED_CATEGORY_TAGS = [
  // Las fórmulas infantiles requieren criterios de composición y edad específicos.
  'en:infant-formulae',
];

const CATEGORY_MAP: Array<[string, string, string]> = [
  // Bebidas específicas primero; la etiqueta genérica queda como último respaldo.
  ['en:carbonated-drinks', 'refrescos', 'gaseosas'], ['en:soft-drinks', 'refrescos', 'refrescos'], ['en:sodas', 'refrescos', 'gaseosas'],
  ['en:waters', 'bebidas_sin_azucar', 'aguas'], ['en:diet-sodas', 'bebidas_sin_azucar', 'gaseosas sin azúcar'],
  ['en:sugar-free-beverages', 'bebidas_sin_azucar', 'bebidas sin azúcar'], ['en:juices', 'jugos', 'jugos'], ['en:fruit-juices', 'jugos', 'jugos de fruta'], ['en:juices-and-nectars', 'jugos', 'jugos y néctares'],
  ['en:plant-based-beverages', 'cafe_te_vegetales', 'bebidas vegetales'], ['en:plant-milks', 'cafe_te_vegetales', 'bebidas vegetales'], ['en:vegetable-milks', 'cafe_te_vegetales', 'bebidas vegetales'],
  ['en:teas', 'cafe_te_vegetales', 'té'], ['en:herbal-teas', 'cafe_te_vegetales', 'infusiones'], ['en:coffees', 'cafe_te_vegetales', 'café'],
  ['en:energy-drinks', 'refrescos', 'bebidas energéticas'], ['en:sports-drinks', 'refrescos', 'bebidas deportivas'],
  ['en:lemonades', 'refrescos', 'limonadas'], ['en:colas', 'refrescos', 'refrescos de cola'],
  ['en:beverages', 'refrescos', 'bebidas'],
  // Comidas preparadas comerciales: se incluyen como alimentos, no como recetas caseras.
  ['en:meals', 'comidas_preparadas', 'comidas preparadas'], ['en:prepared-meals', 'comidas_preparadas', 'platos preparados'],
  ['en:ready-meals', 'comidas_preparadas', 'platos preparados'], ['en:pizzas', 'comidas_preparadas', 'pizzas'],
  ['en:sandwiches', 'comidas_preparadas', 'sándwiches'], ['en:soups', 'comidas_preparadas', 'sopas'],
  ['en:salads', 'comidas_preparadas', 'ensaladas'], ['en:pizza-pies-and-quiches', 'comidas_preparadas', 'pizzas y tartas saladas'],
  ['en:cheeses', 'quesos', 'quesos'], ['en:cheese', 'quesos', 'queso'],
  ['en:yogurts', 'lacteos', 'yogur'], ['en:milks', 'lacteos', 'leche'],
  ['en:milk', 'lacteos', 'leche'], ['en:dairies', 'lacteos', 'lácteos'],
  ['en:sausages', 'embutidos', 'embutidos'], ['en:sausage', 'embutidos', 'embutido'],
  ['en:poultry', 'aves', 'aves'], ['en:chickens', 'aves', 'pollo'], ['en:chicken', 'aves', 'pollo'],
  ['en:turkeys', 'aves', 'pavo'], ['en:turkey', 'aves', 'pavo'], ['en:ducks', 'aves', 'pato'],
  ['en:meats', 'carnes', 'carnes'], ['en:meat', 'carnes', 'carne'],
  ['en:fish', 'pescados_mariscos', 'pescados'], ['en:seafood', 'pescados_mariscos', 'mariscos'],
  ['en:breads', 'panes', 'pan'], ['en:bread', 'panes', 'pan'],
  ['en:flours', 'harinas_panaderia', 'harinas'], ['en:whole-grain-flours', 'harinas_panaderia', 'harinas integrales'], ['en:flour', 'harinas_panaderia', 'harina'],
  ['en:breakfast-cereals', 'cereales_granos', 'cereales'], ['en:cereals', 'cereales_granos', 'cereales'], ['en:rices', 'cereales_granos', 'arroces'], ['en:oats', 'cereales_granos', 'avena'],
  ['en:cereals-and-potatoes', 'cereales_granos', 'cereales y granos'],
  ['en:pastas', 'pastas', 'pastas'], ['en:pasta', 'pastas', 'pasta'],
  ['en:legumes', 'legumbres', 'legumbres'], ['en:legume', 'legumbres', 'legumbre'],
  ['en:beans', 'legumbres', 'porotos y frijoles'], ['en:lentils', 'legumbres', 'lentejas'],
  ['en:chickpeas', 'legumbres', 'garbanzos'], ['en:peas', 'legumbres', 'arvejas'],
  ['en:fruits', 'frutas', 'frutas'], ['en:fruit', 'frutas', 'fruta'],
  ['en:berries', 'frutas', 'bayas'], ['en:vegetables', 'verduras', 'verduras'],
  ['en:vegetable', 'verduras', 'verdura'], ['en:leafy-vegetables', 'verduras', 'hojas verdes'],
  ['en:nuts', 'frutos_secos_semillas', 'frutos secos'], ['en:seeds', 'frutos_secos_semillas', 'semillas'],
  ['en:snacks', 'dulces_snacks', 'snacks'], ['en:biscuits', 'dulces_snacks', 'galletas'],
  ['en:chocolates', 'dulces_snacks', 'chocolates'], ['en:chocolate-bars', 'dulces_snacks', 'barras de chocolate'], ['en:candies', 'dulces_snacks', 'caramelos'], ['en:confectioneries', 'dulces_snacks', 'confitería'], ['en:chocolate-products', 'dulces_snacks', 'chocolates'], ['en:desserts', 'dulces_snacks', 'postres'],
  ['en:ice-creams', 'dulces_snacks', 'helados'], ['en:cakes', 'dulces_snacks', 'pasteles'], ['en:biscuits-and-cakes', 'dulces_snacks', 'galletas y pasteles'],
  ['en:oils', 'aceites_grasas', 'aceites'], ['en:vegetable-oils', 'aceites_grasas', 'aceites vegetales'],
  ['en:fats', 'aceites_grasas', 'grasas'], ['en:butters', 'aceites_grasas', 'mantequillas'],
  ['en:frozen-foods', 'congelados_conservas', 'congelados'],
  ['en:canned-foods', 'congelados_conservas', 'conservas'],
  ['en:sauces', 'salsas_condimentos', 'salsas'], ['en:condiments', 'salsas_condimentos', 'condimentos'],
  ['en:spices', 'salsas_condimentos', 'especias'], ['en:herbs', 'salsas_condimentos', 'hierbas'],
  ['en:dietary-supplements', 'suplementos', 'suplementos'], ['en:protein-powders', 'suplementos', 'proteínas en polvo'], ['en:protein-supplements', 'suplementos', 'suplementos proteicos'], ['en:nutritional-supplements', 'suplementos', 'suplementos nutricionales'], ['en:eggs', 'huevos', 'huevos'], ['en:egg', 'huevos', 'huevo'],
];

export interface OffProduct {
  code?: string; product_name?: string; product_name_es?: string; brands?: string; lang?: string;
  categories_tags?: string[]; nutriments?: Record<string, any>; last_modified_t?: number;
  serving_quantity?: number | string;
}

export type OffOutcome =
  | { kind: 'row'; row: Record<string, unknown>; status: 'approved' | 'pending_review'; reason?: string }
  | { kind: 'rejected'; reason: string };

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};
const r4 = (n: number) => Math.round(n * 10000) / 10000;

export function mapOffProduct(p: OffProduct): OffOutcome {
  const code = String(p.code ?? '').trim();
  if (!/^\d{6,14}$/.test(code)) return { kind: 'rejected', reason: 'codigo_de_barras_invalido' };

  const tags = p.categories_tags ?? [];
  if (tags.some((t) => EXCLUDED_CATEGORY_TAGS.includes(t))) return { kind: 'rejected', reason: 'plato_preparado' };

  const nameEs = (p.product_name_es ?? '').trim();
  const nameAny = (p.product_name ?? '').trim();
  const englishLeak = /\b(raw|cooked|boiled|grilled|roasted|fried|frozen|dried|whole|skim|milk|cheese|bread|flour|sugar|salt|water|chicken|beef|pork|oats|rice|beans|lentils)\b/i;
  const nameCandidate = nameEs || (p.lang === 'es' ? nameAny : '');
  const isSpanish = nameCandidate.length > 0 && !englishLeak.test(nameCandidate);
  const name = nameCandidate || nameEs || nameAny;
  const brand = (p.brands ?? '').split(',')[0].trim();
  if (!nameEs && !nameAny) return { kind: 'rejected', reason: 'sin_nombre' };

  const nm = p.nutriments ?? {};
  const kcal100 = num(nm['energy-kcal_100g']);
  const kj100 = num(nm['energy_100g']);
  const calories = kcal100 ?? (kj100 !== undefined ? Math.round((kj100 / 4.184) * 100) / 100 : undefined);

  const macros: Record<string, number> = {};
  const set = (key: string, off: string) => { const v = num(nm[off]); if (v !== undefined && v >= 0) macros[key] = r4(v); };
  set('protein', 'proteins_100g'); set('carbohydrates', 'carbohydrates_100g'); set('fat', 'fat_100g');
  set('saturated_fat', 'saturated-fat_100g'); set('fiber', 'fiber_100g'); set('sugars', 'sugars_100g');
  set('monounsaturated_fat', 'monounsaturated-fat_100g'); set('polyunsaturated_fat', 'polyunsaturated-fat_100g');

  const micros: Record<string, number> = {};
  for (const [offKey, key, unit] of OFF_MICROS) {
    const v = num(nm[offKey]);
    if (v === undefined || v < 0) continue;
    micros[key] = r4(v * G_TO[unit === 'ug' ? 'ug' : unit]);
  }
  // Sodio desde sal si no viene (sal = sodio × 2,5).
  if (micros.sodium === undefined) {
    const salt = num(nm['salt_100g']);
    if (salt !== undefined && salt >= 0) micros.sodium = r4((salt / 2.5) * 1000);
  }

  const q = checkQuality({ calories, macros, micronutrients: micros });
  if (q.fatal.length) return { kind: 'rejected', reason: `datos_imposibles:${q.fatal.join(',')}` };

  const reasons: string[] = [];
  if (!isSpanish) reasons.push('nombre_no_confirmado_en_espanol');
  if (!brand) reasons.push('sin_marca');
  if (!q.ok) reasons.push(...q.issues);

  // No se aprueba un producto con una categoría ajena al catálogo de Nutremio.
  let category = 'otros', sub = 'sin_clasificar';
  let categoryMatched = false;
  for (const [tag, c, s] of CATEGORY_MAP) {
    if (tags.includes(tag)) { category = c; sub = s; categoryMatched = true; break; }
  }
  if (!categoryMatched) reasons.push('categoria_no_clasificada');
  const status: 'approved' | 'pending_review' = reasons.length === 0 ? 'approved' : 'pending_review';

  const display = name || nameAny;
  const liquid = tags.some((tag) => [
    'en:beverages', 'en:waters', 'en:juices', 'en:carbonated-drinks', 'en:sodas',
    'en:diet-sodas', 'en:sugar-free-beverages',
    'en:plant-based-beverages', 'en:teas', 'en:coffees',
  ].includes(tag));
  const row: Record<string, unknown> = {
    id: `off-${code}`, canonical_key: `off-${code}`,
    name_es: display, original_name: nameAny || display, original_language: p.lang ?? (nameEs ? 'es' : 'und'),
    food_type: 'branded', popularity_score: 0, is_recipe: false,
    category, subcategory: sub, variety: brand || 'Genérico',
    preparation_state: 'prepared', preparation_label: 'Preparado',
    brand_name: brand || null, is_branded: true, synonyms: [], regional_names: [],
    source: 'Open Food Facts', source_id: code, source_dataset: 'open_food_facts', fdc_id: null,
    source_description: nameAny || display, source_category: tags[tags.length - 1] ?? null,
    source_publication_date: p.last_modified_t ? new Date(p.last_modified_t * 1000).toISOString().slice(0, 10) : null,
    reference_unit: liquid ? 'ml' : 'g', reference_amount: 100,
    calories: calories ?? null, protein: macros.protein ?? null, carbohydrates: macros.carbohydrates ?? null,
    fat: macros.fat ?? null, saturated_fat: macros.saturated_fat ?? null,
    monounsaturated_fat: macros.monounsaturated_fat ?? null, polyunsaturated_fat: macros.polyunsaturated_fat ?? null,
    fiber: macros.fiber ?? null, sugars: macros.sugars ?? null, micronutrients: micros,
    portions: portionsFromServing(p.serving_quantity, liquid),
    notes: 'Producto comercial de Open Food Facts (datos aportados por la comunidad; pueden contener errores).' +
      (liquid ? ' Valores por 100 ml; se asume 1 ml ≈ 1 g.' : ''),
    review_status: status, verification_level: status === 'approved' ? 'auto_rules' : 'unverified',
    translation_method: !isSpanish ? 'none' : p.lang === 'es' ? 'source_es' : 'openfoodfacts_es',
    translation_confidence: !isSpanish ? 0.3 : p.lang === 'es' ? 1.0 : 0.9,
    unknown_terms: [],
  };
  const est = atwaterEstimate(macros); void est;
  return { kind: 'row', row, status, reason: reasons.join(',') || undefined };
}

function portionsFromServing(q: unknown, liquid: boolean) {
  const out = [{ label: liquid ? '100 ml' : '100 g', grams: 100 }];
  const n = num(q);
  if (n !== undefined && n > 0 && n <= 2000 && n !== 100) out.push({ label: `1 porción (${n} ${liquid ? 'ml' : 'g'})`, grams: n });
  return out;
}

export const OFF_FIELDS = 'code,product_name,product_name_es,brands,lang,categories_tags,nutriments,serving_quantity,last_modified_t';
