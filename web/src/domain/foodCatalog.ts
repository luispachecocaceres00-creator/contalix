import {
  type Nutrition,
  nutritionFromCatalogMap,
  nutritionFromPrediction,
} from './nutrition';

export type PreparationStateCode =
  | 'raw'
  | 'dry_raw'
  | 'cooked'
  | 'boiled'
  | 'steamed'
  | 'baked'
  | 'grilled'
  | 'roasted'
  | 'fried'
  | 'dried'
  | 'canned_drained'
  | 'canned_liquid'
  | 'frozen'
  | 'sprouted_raw'
  | 'fermented'
  | 'pickled'
  | 'smoked'
  | 'prepared'
  | 'unknown';

export const PREPARATION_STATE_ORDER: readonly PreparationStateCode[] = [
  'raw',
  'dry_raw',
  'cooked',
  'boiled',
  'steamed',
  'baked',
  'grilled',
  'roasted',
  'fried',
  'dried',
  'canned_drained',
  'canned_liquid',
  'frozen',
  'sprouted_raw',
  'fermented',
  'pickled',
  'smoked',
  'prepared',
  'unknown',
] as const;

export const PREPARATION_STATE_LABELS: Record<PreparationStateCode, string> = {
  raw: 'Crudo',
  dry_raw: 'Seco / Crudo',
  cooked: 'Cocido',
  boiled: 'Hervido',
  steamed: 'Al vapor',
  baked: 'Horneado',
  grilled: 'A la parrilla',
  roasted: 'Asado',
  fried: 'Frito',
  dried: 'Deshidratado',
  canned_drained: 'En conserva (escurrido)',
  canned_liquid: 'En conserva',
  frozen: 'Congelado',
  sprouted_raw: 'Germinado / Crudo',
  fermented: 'Fermentado',
  pickled: 'Encurtido',
  smoked: 'Ahumado',
  prepared: 'Preparado',
  unknown: 'Sin especificar',
};

export function preparationStateFromCode(
  code?: string | null,
): PreparationStateCode {
  if (!code) return 'unknown';
  if (code in PREPARATION_STATE_LABELS) {
    return code as PreparationStateCode;
  }
  return 'unknown';
}

export function preparationStateLabel(state: PreparationStateCode): string {
  return PREPARATION_STATE_LABELS[state] ?? 'Sin especificar';
}

export interface FoodCategoryOption {
  id: string;
  label: string;
}

export const FOOD_CATEGORIES: readonly FoodCategoryOption[] = [
  { id: 'lacteos', label: 'Lácteos y yogures' },
  { id: 'quesos', label: 'Quesos' },
  { id: 'panes', label: 'Panes' },
  { id: 'harinas_panaderia', label: 'Harinas y panadería' },
  { id: 'cereales_granos', label: 'Arroces, avenas y granos' },
  { id: 'pastas', label: 'Pastas' },
  { id: 'carnes', label: 'Carnes' },
  { id: 'aves', label: 'Pollo y aves' },
  { id: 'embutidos', label: 'Embutidos y fiambres' },
  { id: 'pescados_mariscos', label: 'Pescados y mariscos' },
  { id: 'huevos', label: 'Huevos y derivados' },
  { id: 'legumbres', label: 'Legumbres' },
  { id: 'frutas', label: 'Frutas' },
  { id: 'verduras', label: 'Verduras y hortalizas' },
  { id: 'frutos_secos_semillas', label: 'Frutos secos y semillas' },
  { id: 'aceites_grasas', label: 'Aceites y grasas' },
  { id: 'jugos', label: 'Jugos' },
  { id: 'refrescos', label: 'Refrescos y gaseosas' },
  { id: 'bebidas_sin_azucar', label: 'Bebidas Zero y sin azúcar' },
  { id: 'cafe_te_vegetales', label: 'Café, té y bebidas vegetales' },
  { id: 'dulces_snacks', label: 'Dulces, galletas y snacks' },
  { id: 'comidas_preparadas', label: 'Comidas preparadas' },
  { id: 'salsas_condimentos', label: 'Salsas y condimentos' },
  { id: 'congelados_conservas', label: 'Congelados y conservas' },
  { id: 'suplementos', label: 'Suplementos' },
] as const;

export const COMPLETENESS_LABELS: Record<string, string> = {
  complete: 'Perfil completo',
  high: 'Alta completitud',
  medium: 'Completitud media',
  basic: 'Datos básicos',
  minimal: 'Datos mínimos',
};

export interface FoodPortion {
  label: string;
  grams: number;
}

export interface NutrientAmount {
  value: number;
  unit: string;
}

export interface FoodNutrition {
  calories: number | null;
  protein: number | null;
  carbohydrates: number | null;
  fat: number | null;
  micronutrients: Record<string, NutrientAmount>;
}

export function scaleFoodNutritionForGrams(
  fn: FoodNutrition,
  grams: number,
): FoodNutrition {
  if (grams <= 0 || !Number.isFinite(grams)) {
    throw new Error('La cantidad debe ser mayor que cero.');
  }
  const factor = grams / 100;
  const micronutrients: Record<string, NutrientAmount> = {};
  for (const [k, v] of Object.entries(fn.micronutrients)) {
    micronutrients[k] = { value: v.value * factor, unit: v.unit };
  }
  return {
    calories: fn.calories === null ? null : fn.calories * factor,
    protein: fn.protein === null ? null : fn.protein * factor,
    carbohydrates: fn.carbohydrates === null ? null : fn.carbohydrates * factor,
    fat: fn.fat === null ? null : fn.fat * factor,
    micronutrients,
  };
}

export interface FoodItem {
  id?: string | null;
  canonicalKey?: string | null;
  fdcId: number | null;
  barcode?: string | null;
  dataset?: string | null;
  name: string;
  dataType: string;
  nutrition: FoodNutrition;
  category?: string | null;
  subcategory?: string | null;
  variety?: string | null;
  preparationState: PreparationStateCode;
  preparationLabel?: string | null;
  brandName?: string | null;
  isBranded: boolean;
  isRecipe?: boolean;
  translationStatus?: string | null;
  completenessScore?: number;
  completenessLevel?: string | null;
  qualityScore?: number;
  synonyms: string[];
  regionalNames: string[];
  source?: string | null;
  sourceId?: string | null;
  sourceDescription?: string | null;
  referenceUnit: string;
  referenceAmount: number;
  updatedAt?: string | null;
  notes?: string | null;
  portions: FoodPortion[];
  fullNutrition?: Nutrition | null;
  prediction?: Nutrition | null;
}

export function getEffectivePreparationLabel(item: FoodItem): string {
  return item.preparationLabel || preparationStateLabel(item.preparationState);
}

export function getEffectiveSource(item: FoodItem): string {
  return item.source || item.dataType;
}

export function getDeduplicationKey(item: FoodItem): string {
  if (item.canonicalKey && item.canonicalKey.length > 0) {
    return item.canonicalKey;
  }
  const normalizedName = FoodSearchEngine.normalizeText(item.name);
  if (item.fdcId !== null && item.fdcId > 0) {
    return `fdc:${item.fdcId}|${item.preparationState}|${normalizedName}`;
  }
  if (item.barcode && item.barcode.length > 0) {
    return `ean:${item.barcode}|${item.preparationState}`;
  }
  return `name:${normalizedName}|${item.preparationState}|${item.brandName ?? ''}`;
}

export function inferPreparationState(text: string): PreparationStateCode {
  const normalized = FoodSearchEngine.normalizeText(text);

  if (
    (normalized.includes('canned') && normalized.includes('drained')) ||
    normalized.includes('escurrido')
  ) {
    return 'canned_drained';
  }
  if (normalized.includes('canned') || normalized.includes('conserva')) {
    return 'canned_liquid';
  }
  if (normalized.includes('frozen') || normalized.includes('congelad')) {
    return 'frozen';
  }
  if (normalized.includes('sprouted') || normalized.includes('germinad')) {
    return 'sprouted_raw';
  }
  if (normalized.includes('fermented') || normalized.includes('fermentad')) {
    return 'fermented';
  }
  if (normalized.includes('pickled') || normalized.includes('encurtid')) {
    return 'pickled';
  }
  if (normalized.includes('smoked') || normalized.includes('ahumad')) {
    return 'smoked';
  }
  if (normalized.includes('steamed') || normalized.includes('al vapor')) {
    return 'steamed';
  }
  if (normalized.includes('boiled') || normalized.includes('hervid')) {
    return 'boiled';
  }
  if (normalized.includes('baked') || normalized.includes('hornead')) {
    return 'baked';
  }
  if (normalized.includes('grilled') || normalized.includes('parrilla')) {
    return 'grilled';
  }
  if (normalized.includes('roasted') || normalized.includes('asado')) {
    return 'roasted';
  }
  if (normalized.includes('fried') || normalized.includes('frito')) {
    return 'fried';
  }
  if (normalized.includes('dried') || normalized.includes('deshidratad')) {
    return 'dried';
  }
  if (normalized.includes('cooked') || normalized.includes('cocid')) {
    return 'cooked';
  }
  if (normalized.includes('dry') || normalized.includes('sec')) {
    return 'dry_raw';
  }
  if (normalized.includes('raw') || normalized.includes('crud')) {
    return 'raw';
  }
  return 'unknown';
}

export function foodItemFromCatalogJson(json: Record<string, unknown>): FoodItem {
  const nestedMicros =
    json.micronutrients && typeof json.micronutrients === 'object'
      ? (json.micronutrients as Record<string, unknown>)
      : {};
  const rawNutrition =
    json.nutrition && typeof json.nutrition === 'object'
      ? (json.nutrition as Record<string, unknown>)
      : {
          calories: json.calories,
          protein: json.protein,
          carbohydrates: json.carbohydrates,
          fat: json.fat,
          saturatedFat: json.saturated_fat,
          monounsaturatedFat: json.monounsaturated_fat,
          polyunsaturatedFat: json.polyunsaturated_fat,
          fiber: json.fiber,
          sugars: json.sugars,
          cholesterol: json.cholesterol,
          salt: json.salt,
          ...nestedMicros,
        };

  const state = preparationStateFromCode(
    (json.preparationState ?? json.preparation_state) as string | undefined,
  );
  const sourceStr = String(
    json.source ?? json.dataType ?? 'USDA FoodData Central',
  );
  const sourceIdStr = String(
    json.sourceId ?? json.source_id ?? json.fdcId ?? json.fdc_id ?? '',
  );
  const sourceDesc = String(
    json.sourceDescription ??
      json.source_description ??
      json.description ??
      json.name ??
      '',
  );
  const rawRefAmount = json.referenceAmount ?? json.reference_amount;
  const refAmount =
    typeof rawRefAmount === 'number' && Number.isFinite(rawRefAmount)
      ? rawRefAmount
      : 100;
  const refUnit = String(json.referenceUnit ?? json.reference_unit ?? 'g');
  const updatedAt = (json.updatedAt ?? json.updated_at ?? json.incorporated_at) as
    | string
    | undefined;

  const full = nutritionFromCatalogMap(rawNutrition, {
    source: sourceStr,
    sourceId: sourceIdStr || null,
    sourceDescription: sourceDesc || null,
    preparationState: state,
    referenceUnit: `${refAmount.toFixed(0)} ${refUnit}`,
    updatedAt: updatedAt ?? null,
  });

  const micros: Record<string, NutrientAmount> = {};
  const addMicro = (label: string, value: number | null, unit: string) => {
    if (value !== null) {
      micros[label] = { value, unit };
    }
  };

  addMicro('Fibra', full.fiber, 'g');
  addMicro('Azúcares', full.sugars, 'g');
  addMicro('Colesterol', full.cholesterol, 'mg');
  addMicro('Sal', full.salt, 'g');
  addMicro('Grasas saturadas', full.saturatedFat, 'g');
  addMicro('Grasas monoinsaturadas', full.monounsaturatedFat, 'g');
  addMicro('Grasas poliinsaturadas', full.polyunsaturatedFat, 'g');
  addMicro('Calcio', full.calcium, 'mg');
  addMicro('Hierro', full.iron, 'mg');
  addMicro('Magnesio', full.magnesium, 'mg');
  addMicro('Fósforo', full.phosphorus, 'mg');
  addMicro('Potasio', full.potassium, 'mg');
  addMicro('Sodio', full.sodium, 'mg');
  addMicro('Zinc', full.zinc, 'mg');
  addMicro('Cobre', full.copper, 'mg');
  addMicro('Manganeso', full.manganese, 'mg');
  addMicro('Selenio', full.selenium, 'µg');
  addMicro('Vitamina A', full.vitaminA, 'µg');
  addMicro('Vitamina C', full.vitaminC, 'mg');
  addMicro('Vitamina D', full.vitaminD, 'µg');
  addMicro('Vitamina E', full.vitaminE, 'mg');
  addMicro('Vitamina K', full.vitaminK, 'µg');
  addMicro('Vitamina B1', full.vitaminB1, 'mg');
  addMicro('Vitamina B2', full.vitaminB2, 'mg');
  addMicro('Vitamina B3', full.vitaminB3, 'mg');
  addMicro('Vitamina B5', full.vitaminB5, 'mg');
  addMicro('Vitamina B6', full.vitaminB6, 'mg');
  addMicro('Folato', full.vitaminB9, 'µg');
  addMicro('Vitamina B12', full.vitaminB12, 'µg');

  const rawPortions = Array.isArray(json.portions)
    ? json.portions
        .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
        .map((p) => ({
          label: String(p.label ?? 'Porción'),
          grams: typeof p.grams === 'number' && Number.isFinite(p.grams) ? p.grams : 100,
        }))
    : [];

  const rawFdcId = json.fdcId ?? json.fdc_id;
  const fdcIdParsed =
    typeof rawFdcId === 'number'
      ? Math.trunc(rawFdcId)
      : Number.parseInt(String(rawFdcId ?? ''), 10);
  const fdcId = Number.isFinite(fdcIdParsed) && fdcIdParsed > 0 ? fdcIdParsed : null;

  return {
    id: json.id ? String(json.id) : null,
    canonicalKey: (json.canonicalKey ?? json.canonical_key)
      ? String(json.canonicalKey ?? json.canonical_key)
      : null,
    fdcId,
    barcode: json.barcode ? String(json.barcode) : null,
    dataset: json.dataset ? String(json.dataset) : null,
    name: String(json.displayName ?? json.name_es ?? json.name ?? 'Alimento'),
    dataType: sourceStr,
    category: json.category ? String(json.category) : null,
    subcategory: json.subcategory ? String(json.subcategory) : null,
    variety: json.variety ? String(json.variety) : null,
    isRecipe: json.is_recipe === true || json.isRecipe === true,
    translationStatus: (json.translationStatus ?? json.translation_status)
      ? String(json.translationStatus ?? json.translation_status)
      : 'verified',
    completenessScore: typeof (json.completenessScore ?? json.completeness_score) === 'number'
      ? Number(json.completenessScore ?? json.completeness_score)
      : 0,
    completenessLevel: (json.completenessLevel ?? json.completeness_level)
      ? String(json.completenessLevel ?? json.completeness_level)
      : null,
    qualityScore: typeof (json.qualityScore ?? json.quality_score) === 'number'
      ? Number(json.qualityScore ?? json.quality_score)
      : 0,
    preparationState: state,
    preparationLabel:
      (json.preparationLabel ?? json.preparation_label)
        ? String(json.preparationLabel ?? json.preparation_label)
        : preparationStateLabel(state),
    brandName: (json.brandName ?? json.brand_name)
      ? String(json.brandName ?? json.brand_name)
      : null,
    isBranded: (json.isBranded ?? json.is_branded) === true,
    synonyms: Array.isArray(json.synonyms) ? json.synonyms.map(String) : [],
    regionalNames: Array.isArray(json.regionalNames ?? json.regional_names)
      ? ((json.regionalNames ?? json.regional_names) as unknown[]).map(String)
      : [],
    source: sourceStr,
    sourceId: sourceIdStr || null,
    sourceDescription: sourceDesc || null,
    referenceUnit: refUnit,
    referenceAmount: refAmount,
    updatedAt: updatedAt ?? null,
    notes: json.notes ? String(json.notes) : null,
    portions: rawPortions,
    fullNutrition: full,
    nutrition: {
      calories: full.calories,
      protein: full.protein,
      carbohydrates: full.carbohydrates,
      fat: full.fat,
      micronutrients: micros,
    },
  };
}

export function foodItemFromUsda(json: Record<string, unknown>): FoodItem {
  if (json.nutrition && typeof json.nutrition === 'object') {
    return foodItemFromCatalogJson(json);
  }

  const nutrients = Array.isArray(json.foodNutrients)
    ? json.foodNutrients.filter(
        (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'),
      )
    : [];

  const getValue = (id: number): number | null => {
    for (const item of nutrients) {
      if (Number(item.nutrientId) === id && typeof item.value === 'number') {
        return item.value;
      }
    }
    return null;
  };

  const nutrientNames: Record<number, string> = {
    1079: 'Fibra',
    1087: 'Calcio',
    1089: 'Hierro',
    1090: 'Magnesio',
    1091: 'Fósforo',
    1092: 'Potasio',
    1093: 'Sodio',
    1095: 'Zinc',
    1098: 'Cobre',
    1101: 'Manganeso',
    1103: 'Selenio',
    1162: 'Vitamina C',
    1165: 'Vitamina B1',
    1166: 'Vitamina B2',
    1167: 'Vitamina B3',
    1170: 'Vitamina B5',
    1175: 'Vitamina B6',
    1178: 'Vitamina B12',
    1190: 'Folato',
    1106: 'Vitamina A',
    1109: 'Vitamina E',
    1185: 'Vitamina K',
  };

  const micronutrients: Record<string, NutrientAmount> = {};
  for (const item of nutrients) {
    const id = typeof item.nutrientId === 'number' ? Math.trunc(item.nutrientId) : null;
    if (id === null || !(id in nutrientNames)) continue;
    if (typeof item.value !== 'number') continue;
    micronutrients[nutrientNames[id]] = {
      value: item.value,
      unit: String(item.unitName ?? 'mg'),
    };
  }

  const kcal = getValue(1008);
  const kj = getValue(1062);
  const energy = kcal ?? (kj === null ? null : kj / 4.184);

  const prediction =
    json.prediction && typeof json.prediction === 'object'
      ? nutritionFromPrediction(json.prediction as Record<string, unknown>)
      : null;

  const rawFdcId = typeof json.fdcId === 'number' ? Math.trunc(json.fdcId) : null;
  const description = String(json.displayName ?? json.description ?? 'Alimento');
  const inferredState = inferPreparationState(description);
  const brandOwner = json.brandOwner ? String(json.brandOwner) : null;
  const brandName = json.brandName ? String(json.brandName) : brandOwner;
  const dataType = String(json.dataType ?? '');

  return {
    fdcId: rawFdcId !== null && rawFdcId > 0 ? rawFdcId : null,
    name: description,
    dataType,
    preparationState: inferredState,
    preparationLabel: preparationStateLabel(inferredState),
    brandName: brandName && brandName.length > 0 ? brandName : null,
    isBranded:
      dataType.toLowerCase() === 'branded' || Boolean(brandName && brandName.length > 0),
    source: dataType.length === 0 ? 'USDA FoodData Central' : dataType,
    sourceId: rawFdcId !== null && rawFdcId > 0 ? String(rawFdcId) : null,
    sourceDescription: json.description ? String(json.description) : null,
    synonyms: [],
    regionalNames: [],
    referenceUnit: 'g',
    referenceAmount: 100,
    portions: [],
    isBranded_fallback: undefined,
    nutrition: {
      calories: energy,
      protein: getValue(1003),
      carbohydrates: getValue(1005),
      fat: getValue(1004),
      micronutrients,
    },
    prediction,
  } as FoodItem;
}

const ACCENT_MAP: Record<string, string> = {
  á: 'a',
  à: 'a',
  â: 'a',
  ä: 'a',
  é: 'e',
  è: 'e',
  ê: 'e',
  ë: 'e',
  í: 'i',
  ì: 'i',
  î: 'i',
  ï: 'i',
  ó: 'o',
  ò: 'o',
  ô: 'o',
  ö: 'o',
  ú: 'u',
  ù: 'u',
  û: 'u',
  ü: 'u',
  ñ: 'n',
  ç: 'c',
};

export class FoodSearchEngine {
  static normalizeText(input: string): string {
    const lower = input.toLowerCase();
    let out = '';
    for (let i = 0; i < lower.length; i++) {
      const ch = lower[i];
      out += ACCENT_MAP[ch] ?? ch;
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  private static tokenVariants(token: string): string[] {
    const variants = new Set<string>([token]);
    if (token.length >= 4 && token.endsWith('ces')) {
      variants.add(`${token.slice(0, token.length - 3)}z`);
    }
    if (token.length >= 4 && token.endsWith('es')) {
      variants.add(token.slice(0, token.length - 2));
    }
    if (token.length >= 4 && token.endsWith('s')) {
      variants.add(token.slice(0, token.length - 1));
    }
    if (token.length >= 4 && token.endsWith('z')) {
      variants.add(`${token.slice(0, token.length - 1)}ces`);
    }
    return Array.from(variants);
  }

  private static scoreItem(
    item: FoodItem,
    normalizedQuery: string,
    tokens: string[],
  ): number {
    const nameNorm = FoodSearchEngine.normalizeText(item.name);
    const varietyNorm = FoodSearchEngine.normalizeText(item.variety ?? '');
    const subcatNorm = FoodSearchEngine.normalizeText(item.subcategory ?? '');
    const stateNorm = FoodSearchEngine.normalizeText(
      getEffectivePreparationLabel(item),
    );
    const brandNorm = FoodSearchEngine.normalizeText(item.brandName ?? '');
    const synonymsNorm = item.synonyms.map(FoodSearchEngine.normalizeText).join(' ');
    const regionalNorm = item.regionalNames
      .map(FoodSearchEngine.normalizeText)
      .join(' ');
    const sourceNorm = FoodSearchEngine.normalizeText(
      item.sourceDescription ?? '',
    );

    const combined = [
      nameNorm,
      varietyNorm,
      subcatNorm,
      stateNorm,
      brandNorm,
      synonymsNorm,
      regionalNorm,
      sourceNorm,
    ].join(' ');

    for (const token of tokens) {
      const variants = FoodSearchEngine.tokenVariants(token);
      if (!variants.some((v) => combined.includes(v))) {
        return -1;
      }
    }

    let score = 10;
    if (nameNorm === normalizedQuery) {
      score += 200;
    } else if (nameNorm.startsWith(normalizedQuery)) {
      score += 120;
    } else if (nameNorm.includes(normalizedQuery)) {
      score += 80;
    }

    for (const token of tokens) {
      const variants = FoodSearchEngine.tokenVariants(token);
      if (variants.some((v) => nameNorm.includes(v))) score += 30;
      if (variants.some((v) => varietyNorm.includes(v))) score += 20;
      if (variants.some((v) => regionalNorm.includes(v))) score += 18;
      if (variants.some((v) => synonymsNorm.includes(v))) score += 15;
      if (variants.some((v) => stateNorm.includes(v))) score += 12;
      if (variants.some((v) => brandNorm.includes(v))) score += 10;
    }

    if (!item.isBranded) score += 8;
    return score;
  }

  static search(
    catalog: FoodItem[],
    query: string,
    options: {
      stateFilter?: PreparationStateCode;
      categoryFilter?: string;
      limit?: number;
    } = {},
  ): FoodItem[] {
    const limit = options.limit ?? 40;
    const normalizedQuery = FoodSearchEngine.normalizeText(query);
    if (normalizedQuery.length < 2 && !options.categoryFilter) return [];

    const tokens = normalizedQuery
      ? normalizedQuery.split(' ').filter((t) => t.length > 0)
      : [];
    const scored: Array<{ item: FoodItem; score: number }> = [];

    for (const item of catalog) {
      if (item.isRecipe) continue;
      if (item.translationStatus === 'untranslated') continue;
      if (options.categoryFilter && item.category !== options.categoryFilter) {
        continue;
      }
      if (options.stateFilter && item.preparationState !== options.stateFilter) {
        continue;
      }
      const score =
        tokens.length === 0
          ? 10 + (item.completenessScore ?? 0)
          : FoodSearchEngine.scoreItem(item, normalizedQuery, tokens);
      if (score >= 0) {
        scored.push({ item, score });
      }
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const byVariety = (a.item.variety ?? '').localeCompare(b.item.variety ?? '');
      if (byVariety !== 0) return byVariety;
      return (
        PREPARATION_STATE_ORDER.indexOf(a.item.preparationState) -
        PREPARATION_STATE_ORDER.indexOf(b.item.preparationState)
      );
    });

    const deduplicated = FoodSearchEngine.deduplicate(scored.map((e) => e.item));
    return deduplicated.slice(0, limit);
  }

  static deduplicate(items: Iterable<FoodItem>): FoodItem[] {
    const seen = new Set<string>();
    const result: FoodItem[] = [];
    for (const item of items) {
      const key = getDeduplicationKey(item);
      if (!seen.has(key)) {
        seen.add(key);
        result.push(item);
      }
    }
    return result;
  }
}
