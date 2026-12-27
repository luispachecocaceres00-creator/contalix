// Construye la fila de public.foods a partir de un alimento USDA ya
// clasificado. Sin I/O: se prueba con Node.

import { extractNutrition } from './nutrients.ts';
import { classifyUsda } from './classify.ts';
import type { Classification } from './classify.ts';
import { checkQuality } from './quality.ts';
import { buildPortions } from './portions.ts';

export type UsdaDataType = 'Foundation' | 'SR Legacy' | 'Survey (FNDDS)' | 'Branded';

export const DATASETS: Record<string, { dataType: UsdaDataType; dataset: string; source: string }> = {
  foundation: { dataType: 'Foundation', dataset: 'usda_foundation', source: 'USDA FoodData Central (Foundation Foods)' },
  sr_legacy: { dataType: 'SR Legacy', dataset: 'usda_sr_legacy', source: 'USDA FoodData Central (SR Legacy)' },
  fndds: { dataType: 'Survey (FNDDS)', dataset: 'usda_fndds', source: 'USDA FoodData Central (FNDDS)' },
};

export interface UsdaFoodDetail {
  fdcId: number;
  description: string;
  dataType?: string;
  publicationDate?: string;
  foodCategory?: string | { description?: string };
  wweiaFoodCategory?: { wweiaFoodCategoryDescription?: string };
  foodNutrients?: unknown[];
  foodPortions?: unknown[];
}

export type MapOutcome =
  | { kind: 'row'; row: Record<string, unknown>; status: 'approved' | 'pending_review'; reason?: string; unknownTerms: string[] }
  | { kind: 'rejected'; reason: string; unknownTerms: string[] };

// El glosario usa familias internas más específicas que las 25 categorías
// visibles de Nutremio. Normalizamos aquí para que ninguna importación cree
// categorías paralelas que el buscador y la interfaz no muestran.
export function canonicalFoodCategory(category: string, subcategory: string): string {
  if (category === 'cereales') {
    if (subcategory === 'pasta') return 'pastas';
    if (subcategory === 'pan') return 'panes';
    if (subcategory === 'harinas') return 'harinas_panaderia';
    return 'cereales_granos';
  }
  if (category === 'lacteos') {
    if (subcategory === 'queso') return 'quesos';
    if (subcategory === 'mantequilla') return 'aceites_grasas';
    return 'lacteos';
  }
  if (category === 'hongos' || category === 'tuberculos_raices') return 'verduras';
  if (category === 'hierbas_especias') return 'salsas_condimentos';
  if (category === 'otros_ingredientes') {
    return /cacao|endulzante|azucar|miel/i.test(subcategory) ? 'dulces_snacks' : 'salsas_condimentos';
  }
  if (category === 'bebidas') {
    if (/jugo/i.test(subcategory)) return 'jugos';
    if (/alcohol/i.test(subcategory)) return 'otros';
    return 'cafe_te_vegetales';
  }
  if (category === 'carnes') {
    if (/pollo|pavo|pato|ganso|codorniz/i.test(subcategory)) return 'aves';
    if (/embutido/i.test(subcategory)) return 'embutidos';
  }
  return category;
}

function categoryText(f: UsdaFoodDetail): string | undefined {
  if (typeof f.foodCategory === 'string') return f.foodCategory;
  return f.foodCategory?.description ?? f.wweiaFoodCategory?.wweiaFoodCategoryDescription;
}

export function mapUsdaFood(f: UsdaFoodDetail, datasetKey: string): MapOutcome {
  const ds = DATASETS[datasetKey];
  if (!ds) throw new Error(`dataset desconocido: ${datasetKey}`);

  const srcCat = categoryText(f);
  const cls: Classification = classifyUsda({ description: f.description, sourceCategory: srcCat });
  if (cls.status === 'rejected') {
    return { kind: 'rejected', reason: cls.reason ?? 'rechazado', unknownTerms: [] };
  }

  const nut = extractNutrition(f.foodNutrients ?? []);
  const quality = checkQuality({ calories: nut.calories, macros: nut.macros, micronutrients: nut.micronutrients });
  if (quality.fatal.length) {
    return { kind: 'rejected', reason: `datos_imposibles:${quality.fatal.join(',')}`, unknownTerms: [] };
  }

  let status: 'approved' | 'pending_review' = 'approved';
  const reasons: string[] = [];
  if (cls.status !== 'approved') { status = 'pending_review'; reasons.push(cls.reason ?? 'clasificacion_incompleta'); }
  if (!quality.ok) { status = 'pending_review'; reasons.push(...quality.issues); }

  const id = `usda-${f.fdcId}`;
  const m = nut.macros;
  const row: Record<string, unknown> = {
    id,
    canonical_key: `usda-fdc-${f.fdcId}`,
    name_es: cls.nameEs,
    original_name: f.description,
    original_language: 'en',
    food_type: cls.foodType,
    popularity_score: 0,
    is_recipe: false,
    category: canonicalFoodCategory(cls.category, cls.subcategory),
    subcategory: cls.subcategory,
    variety: cls.variety,
    preparation_state: cls.preparationState,
    preparation_label: cls.preparationLabel,
    brand_name: null,
    is_branded: false,
    synonyms: cls.synonyms,
    regional_names: cls.regionalNames,
    source: ds.source,
    source_id: String(f.fdcId),
    source_dataset: ds.dataset,
    fdc_id: f.fdcId,
    source_description: f.description,
    source_category: srcCat ?? null,
    source_publication_date: f.publicationDate ? toIsoDate(f.publicationDate) : null,
    reference_unit: 'g',
    reference_amount: 100,
    calories: nut.calories ?? null,
    protein: m.protein ?? null,
    carbohydrates: m.carbohydrates ?? null,
    fat: m.fat ?? null,
    saturated_fat: m.saturated_fat ?? null,
    monounsaturated_fat: m.monounsaturated_fat ?? null,
    polyunsaturated_fat: m.polyunsaturated_fat ?? null,
    fiber: m.fiber ?? null,
    sugars: m.sugars ?? null,
    micronutrients: {
      ...nut.micronutrients,
      ...(nut.macros.cholesterol !== undefined ? { cholesterol: nut.macros.cholesterol } : {}),
      ...(nut.macros.salt !== undefined ? { salt: nut.macros.salt } : {}),
    },
    portions: buildPortions(f.foodPortions),
    notes: `Importado automáticamente de ${ds.source}. Traducción por reglas (${cls.method}); ` +
      `energía ${nut.energySource ?? 'no disponible'}.` +
      (status === 'pending_review' ? ` Pendiente de revisión: ${reasons.join(', ')}.` : ''),
    review_status: status,
    verification_level: status === 'approved' ? 'auto_rules' : 'unverified',
    translation_method: cls.method,
    translation_confidence: cls.confidence,
    unknown_terms: cls.unknownTerms,
  };
  return { kind: 'row', row, status, reason: reasons.join(',') || undefined, unknownTerms: cls.unknownTerms };
}

function toIsoDate(s: string): string | null {
  // USDA entrega "4/1/2019" (M/D/YYYY) o "2019-04-01".
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) return `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
  return null;
}
