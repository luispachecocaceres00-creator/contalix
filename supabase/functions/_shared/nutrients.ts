export interface NormalizedNutrition {
  calories: number | null;
  protein: number | null;
  carbohydrates: number | null;
  fat: number | null;
  saturatedFat: number | null;
  monounsaturatedFat: number | null;
  polyunsaturatedFat: number | null;
  fiber: number | null;
  sugars: number | null;
  cholesterol: number | null;
  salt: number | null;
  micronutrients: Record<string, number>;
}

export interface QualityAssessment {
  valid: boolean;
  discardReason?: string;
  completenessScore: number;
  completenessLevel: 'complete' | 'high' | 'medium' | 'basic' | 'minimal';
  qualityScore: number;
  qualityFlags: string[];
}

export const USDA_NUTRIENT_MAP: Array<{
  key: keyof Omit<NormalizedNutrition, 'micronutrients'> | string;
  target: 'macro' | 'micro';
  ids: number[];
  names: string[];
  unit: 'kcal' | 'g' | 'mg' | 'ug';
}> = [
  { key: 'calories', target: 'macro', ids: [1008, 1062, 2047, 2048], names: ['energy'], unit: 'kcal' },
  { key: 'protein', target: 'macro', ids: [1003], names: ['protein'], unit: 'g' },
  { key: 'carbohydrates', target: 'macro', ids: [1005], names: ['carbohydrate, by difference'], unit: 'g' },
  { key: 'fat', target: 'macro', ids: [1004], names: ['total lipid (fat)'], unit: 'g' },
  { key: 'saturatedFat', target: 'macro', ids: [1258], names: ['fatty acids, total saturated'], unit: 'g' },
  { key: 'monounsaturatedFat', target: 'macro', ids: [1292], names: ['fatty acids, total monounsaturated'], unit: 'g' },
  { key: 'polyunsaturatedFat', target: 'macro', ids: [1293], names: ['fatty acids, total polyunsaturated'], unit: 'g' },
  { key: 'fiber', target: 'macro', ids: [1079], names: ['fiber, total dietary'], unit: 'g' },
  { key: 'sugars', target: 'macro', ids: [2000, 1063], names: ['sugars, total', 'total sugars'], unit: 'g' },
  { key: 'cholesterol', target: 'macro', ids: [1253], names: ['cholesterol'], unit: 'mg' },

  { key: 'sodium', target: 'micro', ids: [1093], names: ['sodium, na'], unit: 'mg' },
  { key: 'potassium', target: 'micro', ids: [1092], names: ['potassium, k'], unit: 'mg' },
  { key: 'calcium', target: 'micro', ids: [1087], names: ['calcium, ca'], unit: 'mg' },
  { key: 'iron', target: 'micro', ids: [1089], names: ['iron, fe'], unit: 'mg' },
  { key: 'magnesium', target: 'micro', ids: [1090], names: ['magnesium, mg'], unit: 'mg' },
  { key: 'zinc', target: 'micro', ids: [1095], names: ['zinc, zn'], unit: 'mg' },
  { key: 'phosphorus', target: 'micro', ids: [1091], names: ['phosphorus, p'], unit: 'mg' },
  { key: 'copper', target: 'micro', ids: [1098], names: ['copper, cu'], unit: 'mg' },
  { key: 'manganese', target: 'micro', ids: [1101], names: ['manganese, mn'], unit: 'mg' },
  { key: 'selenium', target: 'micro', ids: [1103], names: ['selenium, se'], unit: 'ug' },

  { key: 'vitaminA', target: 'micro', ids: [1106], names: ['vitamin a, rae'], unit: 'ug' },
  { key: 'vitaminC', target: 'micro', ids: [1162], names: ['vitamin c, total ascorbic acid'], unit: 'mg' },
  { key: 'vitaminD', target: 'micro', ids: [1114], names: ['vitamin d (d2 + d3)'], unit: 'ug' },
  { key: 'vitaminE', target: 'micro', ids: [1109], names: ['vitamin e (alpha-tocopherol)'], unit: 'mg' },
  { key: 'vitaminK', target: 'micro', ids: [1185], names: ['vitamin k (phylloquinone)'], unit: 'ug' },
  { key: 'vitaminB1', target: 'micro', ids: [1165], names: ['thiamin'], unit: 'mg' },
  { key: 'vitaminB2', target: 'micro', ids: [1166], names: ['riboflavin'], unit: 'mg' },
  { key: 'vitaminB3', target: 'micro', ids: [1167], names: ['niacin'], unit: 'mg' },
  { key: 'vitaminB5', target: 'micro', ids: [1170], names: ['pantothenic acid'], unit: 'mg' },
  { key: 'vitaminB6', target: 'micro', ids: [1175], names: ['vitamin b-6'], unit: 'mg' },
  { key: 'vitaminB9', target: 'micro', ids: [1190, 1177], names: ['folate, dfe', 'folate, total'], unit: 'ug' },
  { key: 'vitaminB12', target: 'micro', ids: [1178], names: ['vitamin b-12'], unit: 'ug' },
  { key: 'choline', target: 'micro', ids: [1180], names: ['choline, total'], unit: 'mg' },
];

function cleanNum(val: unknown): number | null {
  if (typeof val === 'number') {
    return Number.isFinite(val) && val >= 0 ? Math.round(val * 1000) / 1000 : null;
  }
  if (val === null || val === undefined || val === '') return null;
  const parsed = Number.parseFloat(String(val));
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 1000) / 1000 : null;
}

function convertUnit(value: number, fromUnit: string, targetUnit: 'kcal' | 'g' | 'mg' | 'ug'): number | null {
  const u = fromUnit.trim().toLowerCase();
  if (targetUnit === 'kcal') {
    if (u === 'kcal' || u === '') return value;
    if (u === 'kj') return Math.round((value / 4.184) * 100) / 100;
    return null;
  }
  if (targetUnit === 'g') {
    if (u === 'g' || u === '') return value;
    if (u === 'mg') return value / 1000;
    if (u === 'ug' || u === 'µg' || u === 'mcg') return value / 1_000_000;
    return null;
  }
  if (targetUnit === 'mg') {
    if (u === 'mg' || u === '') return value;
    if (u === 'g') return value * 1000;
    if (u === 'ug' || u === 'µg' || u === 'mcg') return value / 1000;
    return null;
  }
  if (targetUnit === 'ug') {
    if (u === 'ug' || u === 'µg' || u === 'mcg' || u === '') return value;
    if (u === 'mg') return value * 1000;
    if (u === 'g') return value * 1_000_000;
    return null;
  }
  return null;
}

export function extractUsdaNutrition(foodNutrients: unknown[]): NormalizedNutrition {
  const result: NormalizedNutrition = {
    calories: null,
    protein: null,
    carbohydrates: null,
    fat: null,
    saturatedFat: null,
    monounsaturatedFat: null,
    polyunsaturatedFat: null,
    fiber: null,
    sugars: null,
    cholesterol: null,
    salt: null,
    micronutrients: {},
  };

  if (!Array.isArray(foodNutrients)) return result;

  // Prefer explicit kcal (1008) over kJ (1062) if both exist
  for (const spec of USDA_NUTRIENT_MAP) {
    let matchedValue: number | null = null;

    for (const idCandidate of spec.ids) {
      const hit = foodNutrients.find((raw) => {
        if (!raw || typeof raw !== 'object') return false;
        const rec = raw as Record<string, unknown>;
        const nested = rec.nutrient && typeof rec.nutrient === 'object'
          ? (rec.nutrient as Record<string, unknown>)
          : null;
        const nid = cleanNum(rec.nutrientId ?? nested?.id);
        return nid !== null && Math.trunc(nid) === idCandidate;
      }) as Record<string, unknown> | undefined;

      if (hit) {
        const nested = hit.nutrient && typeof hit.nutrient === 'object'
          ? (hit.nutrient as Record<string, unknown>)
          : null;
        const val = cleanNum(hit.amount ?? hit.value);
        const unit = String(hit.unitName ?? nested?.unitName ?? '');
        if (val !== null) {
          const converted = convertUnit(val, unit, spec.unit);
          if (converted !== null) {
            matchedValue = converted;
            break;
          }
        }
      }
    }

    if (matchedValue === null && spec.names.length > 0) {
      for (const raw of foodNutrients) {
        if (!raw || typeof raw !== 'object') continue;
        const rec = raw as Record<string, unknown>;
        const nested = rec.nutrient && typeof rec.nutrient === 'object'
          ? (rec.nutrient as Record<string, unknown>)
          : null;
        const name = String(rec.nutrientName ?? nested?.name ?? '').toLowerCase();
        if (!spec.names.some((n) => name === n || name.startsWith(n))) continue;
        const val = cleanNum(rec.amount ?? rec.value);
        const unit = String(rec.unitName ?? nested?.unitName ?? '');
        if (val !== null) {
          const converted = convertUnit(val, unit, spec.unit);
          if (converted !== null) {
            matchedValue = converted;
            break;
          }
        }
      }
    }

    if (matchedValue !== null) {
      if (spec.target === 'macro') {
        (result as unknown as Record<string, number | null>)[spec.key] = matchedValue;
      } else {
        result.micronutrients[spec.key] = matchedValue;
      }
    }
  }

  return result;
}

export function extractOffNutrition(nutriments: Record<string, unknown> | null | undefined): NormalizedNutrition {
  const result: NormalizedNutrition = {
    calories: null,
    protein: null,
    carbohydrates: null,
    fat: null,
    saturatedFat: null,
    monounsaturatedFat: null,
    polyunsaturatedFat: null,
    fiber: null,
    sugars: null,
    cholesterol: null,
    salt: null,
    micronutrients: {},
  };
  if (!nutriments || typeof nutriments !== 'object') return result;

  const get100 = (key: string): number | null => cleanNum(nutriments[`${key}_100g`]);

  const kcal = get100('energy-kcal');
  const kj = get100('energy-kj') ?? get100('energy');
  result.calories = kcal ?? (kj !== null ? Math.round((kj / 4.184) * 100) / 100 : null);
  result.protein = get100('proteins');
  result.carbohydrates = get100('carbohydrates');
  result.fat = get100('fat');
  result.saturatedFat = get100('saturated-fat');
  result.monounsaturatedFat = get100('monounsaturated-fat');
  result.polyunsaturatedFat = get100('polyunsaturated-fat');
  result.fiber = get100('fiber');
  result.sugars = get100('sugars');
  result.salt = get100('salt');

  const cholG = get100('cholesterol');
  if (cholG !== null) {
    // OFF stores *_100g in grams by convention unless unit indicates mg
    const unit = String(nutriments['cholesterol_unit'] ?? 'g').toLowerCase();
    result.cholesterol = unit === 'mg' ? cholG : Math.round(cholG * 1000 * 100) / 100;
  }

  const offMicroSpecs: Array<{ offKey: string; outKey: string; defaultUnit: 'mg' | 'ug' }> = [
    { offKey: 'sodium', outKey: 'sodium', defaultUnit: 'mg' },
    { offKey: 'potassium', outKey: 'potassium', defaultUnit: 'mg' },
    { offKey: 'calcium', outKey: 'calcium', defaultUnit: 'mg' },
    { offKey: 'iron', outKey: 'iron', defaultUnit: 'mg' },
    { offKey: 'magnesium', outKey: 'magnesium', defaultUnit: 'mg' },
    { offKey: 'zinc', outKey: 'zinc', defaultUnit: 'mg' },
    { offKey: 'phosphorus', outKey: 'phosphorus', defaultUnit: 'mg' },
    { offKey: 'copper', outKey: 'copper', defaultUnit: 'mg' },
    { offKey: 'manganese', outKey: 'manganese', defaultUnit: 'mg' },
    { offKey: 'selenium', outKey: 'selenium', defaultUnit: 'ug' },
    { offKey: 'vitamin-a', outKey: 'vitaminA', defaultUnit: 'ug' },
    { offKey: 'vitamin-c', outKey: 'vitaminC', defaultUnit: 'mg' },
    { offKey: 'vitamin-d', outKey: 'vitaminD', defaultUnit: 'ug' },
    { offKey: 'vitamin-e', outKey: 'vitaminE', defaultUnit: 'mg' },
    { offKey: 'vitamin-k', outKey: 'vitaminK', defaultUnit: 'ug' },
    { offKey: 'vitamin-b1', outKey: 'vitaminB1', defaultUnit: 'mg' },
    { offKey: 'vitamin-b2', outKey: 'vitaminB2', defaultUnit: 'mg' },
    { offKey: 'vitamin-pp', outKey: 'vitaminB3', defaultUnit: 'mg' },
    { offKey: 'pantothenic-acid', outKey: 'vitaminB5', defaultUnit: 'mg' },
    { offKey: 'vitamin-b6', outKey: 'vitaminB6', defaultUnit: 'mg' },
    { offKey: 'vitamin-b9', outKey: 'vitaminB9', defaultUnit: 'ug' },
    { offKey: 'vitamin-b12', outKey: 'vitaminB12', defaultUnit: 'ug' },
  ];

  for (const spec of offMicroSpecs) {
    const valG = get100(spec.offKey);
    if (valG === null) continue;
    // In OFF JSON, *_100g values are normalized to SI grams (e.g. sodium_100g = 0.4 means 400 mg)
    const converted = spec.defaultUnit === 'mg'
      ? Math.round(valG * 1000 * 1000) / 1000
      : Math.round(valG * 1_000_000 * 1000) / 1000;
    result.micronutrients[spec.outKey] = converted;
  }

  return result;
}

export function assessNutritionQuality(
  n: NormalizedNutrition,
  dataset: string,
): QualityAssessment {
  const flags: string[] = [];

  if (
    n.calories === null &&
    n.protein === null &&
    n.carbohydrates === null &&
    n.fat === null
  ) {
    return {
      valid: false,
      discardReason: 'missing_all_core_nutrients',
      completenessScore: 0,
      completenessLevel: 'minimal',
      qualityScore: 0,
      qualityFlags: ['empty_nutrition'],
    };
  }

  // Rechazar valores corruptos imposibles por cada 100 g / 100 ml
  if (n.calories !== null && n.calories > 950) {
    return {
      valid: false,
      discardReason: 'implausible_calories_over_950',
      completenessScore: 0,
      completenessLevel: 'minimal',
      qualityScore: 0,
      qualityFlags: ['outlier_calories'],
    };
  }

  for (const [k, v] of [
    ['protein', n.protein],
    ['carbohydrates', n.carbohydrates],
    ['fat', n.fat],
    ['fiber', n.fiber],
    ['sugars', n.sugars],
  ] as const) {
    if (v !== null && v > 100) {
      return {
        valid: false,
        discardReason: `implausible_${k}_over_100g`,
        completenessScore: 0,
        completenessLevel: 'minimal',
        qualityScore: 0,
        qualityFlags: [`outlier_${k}`],
      };
    }
  }

  const macroSum = (n.protein ?? 0) + (n.carbohydrates ?? 0) + (n.fat ?? 0);
  if (macroSum > 110) {
    return {
      valid: false,
      discardReason: 'implausible_macro_sum_over_110g',
      completenessScore: 0,
      completenessLevel: 'minimal',
      qualityScore: 0,
      qualityFlags: ['outlier_macro_sum'],
    };
  }

  let score = 0;
  if (n.calories !== null) score += 15;
  else flags.push('missing_calories');
  if (n.protein !== null) score += 10;
  else flags.push('missing_protein');
  if (n.carbohydrates !== null) score += 10;
  else flags.push('missing_carbs');
  if (n.fat !== null) score += 10;
  else flags.push('missing_fat');

  if (n.fiber !== null) score += 5;
  if (n.sugars !== null) score += 5;
  if (n.saturatedFat !== null) score += 5;

  const microCount = Object.keys(n.micronutrients).length;
  score += Math.min(40, microCount * 2);
  score = Math.min(100, score);

  const level: QualityAssessment['completenessLevel'] =
    score >= 85
      ? 'complete'
      : score >= 65
      ? 'high'
      : score >= 45
      ? 'medium'
      : score >= 25
      ? 'basic'
      : 'minimal';

  const sourceTrustBase: Record<string, number> = {
    local_curated: 95,
    foundation: 95,
    sr_legacy: 92,
    fndds: 88,
    branded: 72,
    openfoodfacts: 68,
  };
  const baseTrust = sourceTrustBase[dataset] ?? 70;
  const qualityScore = Math.min(100, Math.round(baseTrust * 0.65 + score * 0.35));

  return {
    valid: true,
    completenessScore: score,
    completenessLevel: level,
    qualityScore,
    qualityFlags: flags,
  };
}


// API estable consumida por el mapper V2 y por las pruebas del catálogo.
// Acepta tanto el formato USDA "full" (nutrient.id) como "abridged" (nutrientId/value).
export function convert(
  value: number,
  fromUnit: string,
  targetUnit: 'kcal' | 'g' | 'mg' | 'ug',
  iuPerUg?: number,
): number | undefined {
  const from = fromUnit.trim().toLowerCase();
  if (!Number.isFinite(value) || value < 0) return undefined;
  if (from === 'iu' || from === 'ui') {
    if (targetUnit !== 'ug' || !iuPerUg || iuPerUg <= 0) return undefined;
    return value / iuPerUg;
  }
  const converted = convertUnit(value, from, targetUnit);
  return converted === null ? undefined : converted;
}

export interface ExtractedNutrition {
  calories?: number;
  energySource?: 'measured' | 'kj' | 'atwater';
  macros: Record<string, number>;
  micronutrients: Record<string, number>;
  missing: string[];
}

const USDA_NUMBER_TO_ID: Record<string, number> = {
  '203': 1003, '204': 1004, '205': 1005, '208': 1008,
  '268': 1062, '957': 2047, '958': 2048,
};

export function extractNutrition(foodNutrients: unknown[]): ExtractedNutrition {
  const normalized = (Array.isArray(foodNutrients) ? foodNutrients : []).map((item) => {
    if (!item || typeof item !== 'object') return item;
    const rec = { ...(item as Record<string, unknown>) };
    const nested = rec.nutrient && typeof rec.nutrient === 'object'
      ? { ...(rec.nutrient as Record<string, unknown>) }
      : {};
    const number = String(rec.number ?? nested.number ?? '');
    if (rec.nutrientId === undefined && nested.id === undefined && USDA_NUMBER_TO_ID[number] !== undefined) {
      rec.nutrientId = USDA_NUMBER_TO_ID[number];
    }
    if (number === '324' && Number(rec.nutrientId ?? nested.id) === 1110) {
      // USDA nutrient 1110 is vitamin D in IU; the normalized catalog stores µg.
      rec.nutrientId = 1114;
      const amount = Number(rec.amount ?? rec.value);
      if (Number.isFinite(amount) && String(rec.unitName ?? nested.unitName ?? '').toLowerCase() === 'iu') {
        rec.amount = amount / 40;
        rec.unitName = 'ug';
        rec.value = amount / 40;
      }
    }
    if (Object.keys(nested).length) rec.nutrient = nested;
    return rec;
  });

  const flat = extractUsdaNutrition(normalized as unknown[]);
  const macros: Record<string, number> = {};
  for (const key of [
    'protein', 'carbohydrates', 'fat', 'saturatedFat', 'monounsaturatedFat',
    'polyunsaturatedFat', 'fiber', 'sugars', 'cholesterol', 'salt',
  ] as const) {
    const value = flat[key];
    if (value !== null) macros[key] = value;
  }
  const energyIds = normalized.map((item) => {
    if (!item || typeof item !== 'object') return null;
    const rec = item as Record<string, unknown>;
    const nested = rec.nutrient && typeof rec.nutrient === 'object'
      ? rec.nutrient as Record<string, unknown> : {};
    const id = Number(rec.nutrientId ?? nested.id);
    return Number.isFinite(id) ? id : null;
  });
  const energySource = energyIds.includes(1008) ? 'measured'
    : energyIds.includes(1062) ? 'kj'
    : energyIds.some((id) => id === 2047 || id === 2048) ? 'atwater'
    : undefined;
  const missing = ['calories', 'protein', 'carbohydrates', 'fat', 'fiber']
    .filter((key) => key === 'calories' ? flat.calories === null : !(key in macros));
  return {
    ...(flat.calories === null ? {} : { calories: flat.calories }),
    ...(energySource ? { energySource } : {}),
    macros,
    micronutrients: flat.micronutrients,
    missing,
  };
}


/** Convierte los nutrientes normalizados al arreglo compatible con el cliente Flutter antiguo. */
export function toLegacyUsdaNutrients(
  calories: number | null,
  macros: Record<string, number | null>,
  micronutrients: Record<string, number | null>,
): Array<{ nutrientId: number; value: number; unitName: string }> {
  const result: Array<{ nutrientId: number; value: number; unitName: string }> = [];
  const add = (nutrientId: number, value: number | null | undefined, unitName: string) => {
    if (typeof value === 'number' && Number.isFinite(value)) result.push({ nutrientId, value, unitName });
  };
  add(1008, calories, 'kcal');
  const macroSpecs: Array<[string, number, string]> = [
    ['protein', 1003, 'g'], ['fat', 1004, 'g'], ['carbohydrates', 1005, 'g'],
    ['fiber', 1079, 'g'], ['sugars', 2000, 'g'], ['saturated_fat', 1258, 'g'],
    ['monounsaturated_fat', 1292, 'g'], ['polyunsaturated_fat', 1293, 'g'],
  ];
  for (const [key, id, unit] of macroSpecs) add(id, macros[key], unit);
  const microSpecs: Array<[string, number, string]> = [
    ['sodium', 1093, 'mg'], ['potassium', 1092, 'mg'], ['calcium', 1087, 'mg'],
    ['iron', 1089, 'mg'], ['magnesium', 1090, 'mg'], ['zinc', 1095, 'mg'],
    ['phosphorus', 1091, 'mg'], ['copper', 1098, 'mg'], ['manganese', 1101, 'mg'],
    ['selenium', 1103, 'µg'], ['vitaminA', 1106, 'µg'], ['vitaminC', 1162, 'mg'],
    ['vitaminD', 1114, 'µg'], ['vitaminE', 1109, 'mg'], ['vitaminK', 1185, 'µg'],
    ['vitaminB1', 1165, 'mg'], ['vitaminB2', 1166, 'mg'], ['vitaminB3', 1167, 'mg'],
    ['vitaminB5', 1170, 'mg'], ['vitaminB6', 1175, 'mg'], ['vitaminB9', 1190, 'µg'],
    ['vitaminB12', 1178, 'µg'], ['choline', 1180, 'mg'],
  ];
  for (const [key, id, unit] of microSpecs) add(id, micronutrients[key], unit);
  return result;
}
