// Mapeo único de public.foods → JSON de la API (buscar-alimentos y
// detalle-alimento). Un solo formato evita que Dart reciba filas crudas.

import { toLegacyUsdaNutrients } from './nutrients.ts';

export interface FoodRow {
  id: string; canonical_key: string; name: string; name_es: string; original_name: string | null;
  original_language: string | null; food_type: string; popularity_score: number; is_recipe: boolean;
  category: string; subcategory: string; variety: string; preparation_state: string; preparation_label: string;
  brand_name: string | null; is_branded: boolean; synonyms: string[]; regional_names: string[];
  source: string; source_id: string; source_dataset?: string | null; fdc_id: number | null; source_description: string;
  reference_unit: string; reference_amount: number | string;
  calories: number | string | null; protein: number | string | null; carbohydrates: number | string | null;
  fat: number | string | null; saturated_fat: number | string | null; monounsaturated_fat: number | string | null;
  polyunsaturated_fat: number | string | null; fiber: number | string | null; sugars: number | string | null;
  micronutrients: Record<string, number | null> | null;
  portions: Array<{ label: string; grams: number }> | null; notes: string | null;
  review_status?: string; verification_level?: string; is_proxy_data?: boolean;
  incorporated_at: string; updated_at: string;
}

// PostgREST devuelve numeric como número o texto según la versión; se normaliza.
const n = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  const x = typeof v === 'string' ? Number(v) : (v as number);
  return Number.isFinite(x) ? x : null;
};

const MICRO_KEYS = [
  'sodium', 'potassium', 'calcium', 'iron', 'magnesium', 'zinc', 'phosphorus', 'copper', 'manganese', 'selenium',
  'vitaminA', 'vitaminC', 'vitaminD', 'vitaminE', 'vitaminK', 'vitaminB1', 'vitaminB2', 'vitaminB3', 'vitaminB5',
  'vitaminB6', 'vitaminB9', 'vitaminB12',
];

export function mapCatalogRow(row: FoodRow) {
  const m = row.micronutrients ?? {};
  const micros: Record<string, number | null> = {};
  for (const k of MICRO_KEYS) micros[k] = n(m[k]);
  // Nutrientes adicionales (colesterol, omega-3, agua…) viajan en `extra`.
  const extra: Record<string, number> = {};
  for (const [k, v] of Object.entries(m)) {
    if (!MICRO_KEYS.includes(k) && n(v) !== null) extra[k] = n(v) as number;
  }
  const macros = {
    protein: n(row.protein), carbohydrates: n(row.carbohydrates), fat: n(row.fat),
    saturated_fat: n(row.saturated_fat), monounsaturated_fat: n(row.monounsaturated_fat),
    polyunsaturated_fat: n(row.polyunsaturated_fat), fiber: n(row.fiber), sugars: n(row.sugars),
  };
  const calories = n(row.calories);

  return {
    id: row.id,
    canonicalKey: row.canonical_key,
    fdcId: row.fdc_id,
    displayName: row.name_es,           // el nombre visible SIEMPRE es el español
    description: row.name_es,           // nunca el texto original en inglés
    dataType: row.source,
    category: row.category,
    subcategory: row.subcategory,
    variety: row.variety,
    preparationState: row.preparation_state,
    preparationLabel: row.preparation_label,
    brandName: row.brand_name,
    isBranded: row.is_branded,
    synonyms: row.synonyms ?? [],
    regionalNames: row.regional_names ?? [],
    source: row.source,
    sourceId: row.source_id,
    sourceDescription: row.source_description,
    verificationLevel: row.verification_level ?? null,
    isProxyData: row.is_proxy_data === true,
    referenceUnit: row.reference_unit,
    referenceAmount: n(row.reference_amount) ?? 100,
    portions: row.portions ?? [],
    notes: row.notes,
    updatedAt: row.updated_at ?? row.incorporated_at,
    nutrition: {
      calories,
      protein: macros.protein, carbohydrates: macros.carbohydrates, fat: macros.fat,
      saturatedFat: macros.saturated_fat, monounsaturatedFat: macros.monounsaturated_fat,
      polyunsaturatedFat: macros.polyunsaturated_fat, fiber: macros.fiber, sugars: macros.sugars,
      ...micros,
      extra,
    },
    foodNutrients: toLegacyUsdaNutrients(calories, macros, micros),
  };
}

export const ALLOWED_STATES = [
  'raw', 'dry_raw', 'cooked', 'boiled', 'steamed', 'baked', 'grilled', 'roasted', 'fried', 'dried',
  'canned_drained', 'canned_liquid', 'frozen', 'sprouted_raw', 'fermented', 'pickled', 'smoked', 'prepared', 'as_sold', 'unknown',
];

export interface SearchParams { query: string; category: string | null; states: string[] | null; limit: number; offset: number }

/** Valida y normaliza la entrada de buscar-alimentos. Lanza Error con mensaje seguro. */
export function parseSearchBody(body: any): SearchParams {
  if (!body || typeof body !== 'object') throw new Error('Cuerpo inválido');
  const query = typeof body.query === 'string' ? body.query.trim().slice(0, 120) : '';
  const category = typeof body.category === 'string' && /^[a-z_]{2,40}$/.test(body.category) ? body.category : null;
  let states: string[] | null = null;
  const rawStates = Array.isArray(body.states) ? body.states : typeof body.state === 'string' ? [body.state] : null;
  if (rawStates) {
    states = rawStates.filter((s: unknown): s is string => typeof s === 'string' && ALLOWED_STATES.includes(s)).slice(0, 20);
    if (states!.length === 0) states = null;
  }
  const limit = Math.min(Math.max(Math.trunc(Number(body.limit)) || 40, 1), 100);
  const offset = Math.min(Math.max(Math.trunc(Number(body.offset)) || 0, 0), 1000);
  return { query, category, states, limit, offset };
}
