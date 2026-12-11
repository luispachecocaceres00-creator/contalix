import { type NormalizedNutrition } from './nutrients.ts';
import { type PreparationStateCode } from './translator.ts';

export interface CatalogCandidate {
  id: string;
  canonical_key: string;
  name: string;
  name_es: string;
  original_name: string;
  original_language: string | null;
  food_type: 'generic' | 'ingredient' | 'branded' | 'prepared_food';
  popularity_score: number;
  is_recipe: boolean;
  category: string;
  subcategory: string;
  variety: string;
  preparation_state: PreparationStateCode;
  preparation_label: string;
  brand_name: string | null;
  is_branded: boolean;
  synonyms: string[];
  regional_names: string[];
  source: string;
  source_id: string;
  fdc_id: number | null;
  barcode: string | null;
  dataset: string;
  source_description: string;
  reference_unit: string;
  reference_amount: number;
  calories: number | null;
  protein: number | null;
  carbohydrates: number | null;
  fat: number | null;
  saturated_fat: number | null;
  monounsaturated_fat: number | null;
  polyunsaturated_fat: number | null;
  fiber: number | null;
  sugars: number | null;
  cholesterol: number | null;
  salt: number | null;
  micronutrients: Record<string, number>;
  portions: Array<{ label: string; grams: number }>;
  notes: string | null;
  completeness_score: number;
  completeness_level: 'complete' | 'high' | 'medium' | 'basic' | 'minimal';
  quality_score: number;
  quality_flags: string[];
  translation_status: 'verified' | 'translated' | 'needs_review' | 'untranslated';
  review_status: 'approved' | 'pending_review' | 'duplicate' | 'rejected';
  search_text: string;
  external_refs: Array<{ source: string; sourceId: string; dataset: string; fdcId?: number | null; barcode?: string | null }>;
}

// Debe coincidir con public.source_priority() y los importadores Python.
const DATASET_PRIORITY: Record<string, number> = {
  local_curated: 100, curated_seed: 100,
  foundation: 90, usda_foundation: 90,
  sr_legacy: 80, usda_sr_legacy: 80,
  ciqual: 75,
  fndds: 60, usda_fndds: 60,
  openfoodfacts: 40, open_food_facts: 40,
  branded: 30, usda_branded: 30,
};

function normText(s: string | null | undefined): string {
  return (s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildSemanticKey(item: Pick<CatalogCandidate, 'name_es' | 'category' | 'preparation_state' | 'brand_name' | 'is_branded'>): string {
  const brandPart = item.is_branded ? normText(item.brand_name) : 'generic';
  return `${item.category}|${normText(item.name_es)}|${item.preparation_state}|${brandPart}`;
}

/**
 * Determina si dos alimentos tienen perfiles nutricionales compatibles para deduplicación
 * (evita fusionar leche entera con descremada o alimentos crudos con cocidos).
 */
export function areNutritionallyCompatible(
  a: Pick<CatalogCandidate, 'calories' | 'protein' | 'carbohydrates' | 'fat'>,
  b: Pick<CatalogCandidate, 'calories' | 'protein' | 'carbohydrates' | 'fat'>,
): boolean {
  if (a.calories !== null && b.calories !== null) {
    const maxCal = Math.max(a.calories, b.calories, 1);
    const diffCal = Math.abs(a.calories - b.calories);
    if (diffCal > 25 && diffCal / maxCal > 0.15) {
      return false;
    }
  }
  for (const field of ['protein', 'carbohydrates', 'fat'] as const) {
    const va = a[field];
    const vb = b[field];
    if (va !== null && vb !== null && Math.abs(va - vb) > 3.0) {
      return false;
    }
  }
  return true;
}

export function chooseWinner(
  existing: CatalogCandidate,
  incoming: CatalogCandidate,
): { winner: CatalogCandidate; merged: CatalogCandidate } {
  const existingRank = (DATASET_PRIORITY[existing.dataset] ?? 50) * 1000 + existing.completeness_score;
  const incomingRank = (DATASET_PRIORITY[incoming.dataset] ?? 50) * 1000 + incoming.completeness_score;

  const primary = incomingRank > existingRank ? incoming : existing;
  const secondary = primary === incoming ? existing : incoming;

  const mergedRefs = [...(primary.external_refs ?? [])];
  for (const ref of secondary.external_refs ?? []) {
    if (!mergedRefs.some((r) => r.sourceId === ref.sourceId && r.dataset === ref.dataset)) {
      mergedRefs.push(ref);
    }
  }
  if (!mergedRefs.some((r) => r.sourceId === secondary.source_id && r.dataset === secondary.dataset)) {
    mergedRefs.push({
      source: secondary.source,
      sourceId: secondary.source_id,
      dataset: secondary.dataset,
      fdcId: secondary.fdc_id,
      barcode: secondary.barcode,
    });
  }

  return {
    winner: primary,
    merged: {
      ...primary,
      barcode: primary.barcode ?? secondary.barcode,
      fdc_id: primary.fdc_id ?? secondary.fdc_id,
      synonyms: Array.from(new Set([...primary.synonyms, ...secondary.synonyms])),
      regional_names: Array.from(new Set([...primary.regional_names, ...secondary.regional_names])),
      external_refs: mergedRefs,
    },
  };
}

export function deduplicateBatch(items: CatalogCandidate[]): {
  accepted: CatalogCandidate[];
  duplicatesCount: number;
} {
  const byId = new Map<string, number>();
  const byBarcode = new Map<string, number>();
  const bySemantic = new Map<string, number[]>();
  const accepted: CatalogCandidate[] = [];
  let duplicatesCount = 0;

  for (const item of items) {
    const existingByIdIdx = byId.get(item.id);
    if (existingByIdIdx !== undefined) {
      accepted[existingByIdIdx] = chooseWinner(accepted[existingByIdIdx], item).merged;
      duplicatesCount++;
      continue;
    }

    if (item.barcode) {
      const existingBarcodeIdx = byBarcode.get(item.barcode);
      if (existingBarcodeIdx !== undefined) {
        const existing = accepted[existingBarcodeIdx];
        if (existing.preparation_state === item.preparation_state) {
          accepted[existingBarcodeIdx] = chooseWinner(existing, item).merged;
          duplicatesCount++;
          continue;
        }
      }
    }

    const semantic = buildSemanticKey(item);
    const candidateIndices = bySemantic.get(semantic) ?? [];
    let mergedSemantic = false;
    for (const idx of candidateIndices) {
      const existing = accepted[idx];
      if (
        existing.preparation_state === item.preparation_state &&
        areNutritionallyCompatible(existing, item)
      ) {
        accepted[idx] = chooseWinner(existing, item).merged;
        duplicatesCount++;
        mergedSemantic = true;
        break;
      }
    }
    if (mergedSemantic) continue;

    const newIdx = accepted.length;
    accepted.push(item);
    byId.set(item.id, newIdx);
    if (item.barcode) byBarcode.set(item.barcode, newIdx);
    candidateIndices.push(newIdx);
    bySemantic.set(semantic, candidateIndices);
  }

  return { accepted, duplicatesCount };
}

export function buildCatalogCandidate(params: {
  id: string;
  canonicalKey: string;
  nameEs: string;
  originalName: string;
  originalLanguage: string;
  foodType: CatalogCandidate['food_type'];
  isRecipe: boolean;
  category: string;
  subcategory: string;
  variety: string;
  preparationState: PreparationStateCode;
  preparationLabel: string;
  brandName: string | null;
  isBranded: boolean;
  synonyms: string[];
  regionalNames?: string[];
  source: string;
  sourceId: string;
  fdcId: number | null;
  barcode: string | null;
  dataset: string;
  sourceDescription: string;
  referenceUnit: string;
  referenceAmount: number;
  nutrition: NormalizedNutrition;
  portions: Array<{ label: string; grams: number }>;
  notes: string | null;
  completenessScore: number;
  completenessLevel: CatalogCandidate['completeness_level'];
  qualityScore: number;
  qualityFlags: string[];
  translationStatus: CatalogCandidate['translation_status'];
}): CatalogCandidate {
  const searchText = [
    params.nameEs,
    params.originalName,
    params.category,
    params.subcategory,
    params.variety,
    params.preparationLabel,
    params.brandName ?? '',
    params.barcode ?? '',
    ...params.synonyms,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return {
    id: params.id,
    canonical_key: params.canonicalKey,
    name: params.nameEs,
    name_es: params.nameEs,
    original_name: params.originalName,
    original_language: params.originalLanguage,
    food_type: params.foodType,
    popularity_score: Math.round(params.qualityScore / 10),
    is_recipe: params.isRecipe,
    category: params.category,
    subcategory: params.subcategory,
    variety: params.variety,
    preparation_state: params.preparationState,
    preparation_label: params.preparationLabel,
    brand_name: params.brandName,
    is_branded: params.isBranded,
    synonyms: params.synonyms,
    regional_names: params.regionalNames ?? [],
    source: params.source,
    source_id: params.sourceId,
    fdc_id: params.fdcId,
    barcode: params.barcode,
    dataset: params.dataset,
    source_description: params.sourceDescription,
    reference_unit: params.referenceUnit,
    reference_amount: params.referenceAmount,
    calories: params.nutrition.calories,
    protein: params.nutrition.protein,
    carbohydrates: params.nutrition.carbohydrates,
    fat: params.nutrition.fat,
    saturated_fat: params.nutrition.saturatedFat,
    monounsaturated_fat: params.nutrition.monounsaturatedFat,
    polyunsaturated_fat: params.nutrition.polyunsaturatedFat,
    fiber: params.nutrition.fiber,
    sugars: params.nutrition.sugars,
    cholesterol: params.nutrition.cholesterol,
    salt: params.nutrition.salt,
    micronutrients: params.nutrition.micronutrients,
    portions: params.portions,
    notes: params.notes,
    completeness_score: params.completenessScore,
    completeness_level: params.completenessLevel,
    quality_score: params.qualityScore,
    quality_flags: params.qualityFlags,
    translation_status: params.translationStatus,
    review_status: params.translationStatus === 'untranslated' ? 'pending_review' : 'approved',
    search_text: searchText,
    external_refs: [
      {
        source: params.source,
        sourceId: params.sourceId,
        dataset: params.dataset,
        fdcId: params.fdcId,
        barcode: params.barcode,
      },
    ],
  };
}
