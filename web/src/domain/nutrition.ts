export interface NutrientRange {
  low: number;
  high: number;
}

export function rangeMidpoint(r: NutrientRange): number {
  return (r.low + r.high) / 2;
}

export function scaleRange(r: NutrientRange, factor: number): NutrientRange {
  return { low: r.low * factor, high: r.high * factor };
}

export interface Nutrition {
  // Macronutrientes (por 100 g de referencia salvo tras scaleNutritionForGrams).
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

  // Minerales.
  sodium: number | null;
  potassium: number | null;
  calcium: number | null;
  iron: number | null;
  magnesium: number | null;
  zinc: number | null;
  phosphorus: number | null;
  copper: number | null;
  manganese: number | null;
  selenium: number | null;

  // Vitaminas.
  vitaminA: number | null;
  vitaminC: number | null;
  vitaminD: number | null;
  vitaminE: number | null;
  vitaminK: number | null;
  vitaminB1: number | null;
  vitaminB2: number | null;
  vitaminB3: number | null;
  vitaminB5: number | null;
  vitaminB6: number | null;
  vitaminB9: number | null;
  vitaminB12: number | null;

  extraNutrients: Record<string, number>;
  ranges: Record<string, NutrientRange>;
  isEstimated: boolean;

  // Trazabilidad y procedencia.
  source?: string | null;
  sourceId?: string | null;
  sourceDescription?: string | null;
  preparationState?: string | null;
  referenceUnit: string;
  updatedAt?: string | null;
}

function parseNum(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (value === null || value === undefined) return null;
  const parsed = Number.parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

export function createEmptyNutrition(overrides: Partial<Nutrition> = {}): Nutrition {
  return {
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
    sodium: null,
    potassium: null,
    calcium: null,
    iron: null,
    magnesium: null,
    zinc: null,
    phosphorus: null,
    copper: null,
    manganese: null,
    selenium: null,
    vitaminA: null,
    vitaminC: null,
    vitaminD: null,
    vitaminE: null,
    vitaminK: null,
    vitaminB1: null,
    vitaminB2: null,
    vitaminB3: null,
    vitaminB5: null,
    vitaminB6: null,
    vitaminB9: null,
    vitaminB12: null,
    extraNutrients: {},
    ranges: {},
    isEstimated: false,
    referenceUnit: '100 g',
    ...overrides,
  };
}

/** Calcula los nutrientes proporcionalmente a grams sobre base de 100 g. */
export function scaleNutritionForGrams(n: Nutrition, grams: number): Nutrition {
  if (grams <= 0 || !Number.isFinite(grams)) {
    throw new Error('La cantidad debe ser mayor que cero.');
  }
  const factor = grams / 100;
  const scale = (v: number | null): number | null => (v === null ? null : v * factor);

  const extraNutrients: Record<string, number> = {};
  for (const [k, v] of Object.entries(n.extraNutrients)) {
    extraNutrients[k] = v * factor;
  }

  const ranges: Record<string, NutrientRange> = {};
  for (const [k, r] of Object.entries(n.ranges)) {
    ranges[k] = scaleRange(r, factor);
  }

  const formattedGrams = grams % 1 === 0 ? grams.toFixed(0) : grams.toFixed(1);

  return {
    calories: scale(n.calories),
    protein: scale(n.protein),
    carbohydrates: scale(n.carbohydrates),
    fat: scale(n.fat),
    saturatedFat: scale(n.saturatedFat),
    monounsaturatedFat: scale(n.monounsaturatedFat),
    polyunsaturatedFat: scale(n.polyunsaturatedFat),
    fiber: scale(n.fiber),
    sugars: scale(n.sugars),
    cholesterol: scale(n.cholesterol),
    salt: scale(n.salt),
    sodium: scale(n.sodium),
    potassium: scale(n.potassium),
    calcium: scale(n.calcium),
    iron: scale(n.iron),
    magnesium: scale(n.magnesium),
    zinc: scale(n.zinc),
    phosphorus: scale(n.phosphorus),
    copper: scale(n.copper),
    manganese: scale(n.manganese),
    selenium: scale(n.selenium),
    vitaminA: scale(n.vitaminA),
    vitaminC: scale(n.vitaminC),
    vitaminD: scale(n.vitaminD),
    vitaminE: scale(n.vitaminE),
    vitaminK: scale(n.vitaminK),
    vitaminB1: scale(n.vitaminB1),
    vitaminB2: scale(n.vitaminB2),
    vitaminB3: scale(n.vitaminB3),
    vitaminB5: scale(n.vitaminB5),
    vitaminB6: scale(n.vitaminB6),
    vitaminB9: scale(n.vitaminB9),
    vitaminB12: scale(n.vitaminB12),
    extraNutrients,
    ranges,
    isEstimated: n.isEstimated,
    source: n.source,
    sourceId: n.sourceId,
    sourceDescription: n.sourceDescription,
    preparationState: n.preparationState,
    referenceUnit: `${formattedGrams} g`,
    updatedAt: n.updatedAt,
  };
}

/**
 * Serializa micronutrientes y fracciones lipídicas/azúcares escalados a grams.
 * Conserva todas las claves previas de Contalix para compatibilidad con food_entries.
 */
export function toMicronutrientsMap(
  n: Nutrition,
  grams = 100,
): Record<string, number> {
  const factor = grams / 100;
  const scale = (v: number | null): number | null => (v === null ? null : v * factor);

  const candidates: Array<[string, number | null]> = [
    ['fiber', scale(n.fiber)],
    ['iron', scale(n.iron)],
    ['zinc', scale(n.zinc)],
    ['magnesium', scale(n.magnesium)],
    ['vitaminC', scale(n.vitaminC)],
    ['vitaminB12', scale(n.vitaminB12)],
    ['vitaminA', scale(n.vitaminA)],
    ['calcium', scale(n.calcium)],
    ['potassium', scale(n.potassium)],
    ['sodium', scale(n.sodium)],
    ['saturatedFat', scale(n.saturatedFat)],
    ['monounsaturatedFat', scale(n.monounsaturatedFat)],
    ['polyunsaturatedFat', scale(n.polyunsaturatedFat)],
    ['sugars', scale(n.sugars)],
    ['cholesterol', scale(n.cholesterol)],
    ['salt', scale(n.salt)],
    ['phosphorus', scale(n.phosphorus)],
    ['copper', scale(n.copper)],
    ['manganese', scale(n.manganese)],
    ['selenium', scale(n.selenium)],
    ['vitaminD', scale(n.vitaminD)],
    ['vitaminE', scale(n.vitaminE)],
    ['vitaminK', scale(n.vitaminK)],
    ['vitaminB1', scale(n.vitaminB1)],
    ['vitaminB2', scale(n.vitaminB2)],
    ['vitaminB3', scale(n.vitaminB3)],
    ['vitaminB5', scale(n.vitaminB5)],
    ['vitaminB6', scale(n.vitaminB6)],
    ['vitaminB9', scale(n.vitaminB9)],
  ];

  const map: Record<string, number> = {};
  for (const [key, val] of candidates) {
    if (val !== null && Number.isFinite(val)) {
      map[key] = val;
    }
  }

  for (const [key, val] of Object.entries(n.extraNutrients)) {
    if (!(key in map) && Number.isFinite(val)) {
      map[key] = val * factor;
    }
  }

  return map;
}

export function nutritionFromCatalogMap(
  values: Record<string, unknown>,
  meta: {
    source?: string | null;
    sourceId?: string | null;
    sourceDescription?: string | null;
    preparationState?: string | null;
    referenceUnit?: string;
    updatedAt?: string | null;
  } = {},
): Nutrition {
  return createEmptyNutrition({
    calories: parseNum(values.calories),
    protein: parseNum(values.protein),
    carbohydrates: parseNum(values.carbohydrates),
    fat: parseNum(values.fat),
    saturatedFat: parseNum(values.saturatedFat),
    monounsaturatedFat: parseNum(values.monounsaturatedFat),
    polyunsaturatedFat: parseNum(values.polyunsaturatedFat),
    fiber: parseNum(values.fiber),
    sugars: parseNum(values.sugars),
    cholesterol: parseNum(values.cholesterol),
    salt: parseNum(values.salt),
    sodium: parseNum(values.sodium),
    potassium: parseNum(values.potassium),
    calcium: parseNum(values.calcium),
    iron: parseNum(values.iron),
    magnesium: parseNum(values.magnesium),
    zinc: parseNum(values.zinc),
    phosphorus: parseNum(values.phosphorus),
    copper: parseNum(values.copper),
    manganese: parseNum(values.manganese),
    selenium: parseNum(values.selenium),
    vitaminA: parseNum(values.vitaminA),
    vitaminC: parseNum(values.vitaminC),
    vitaminD: parseNum(values.vitaminD),
    vitaminE: parseNum(values.vitaminE),
    vitaminK: parseNum(values.vitaminK),
    vitaminB1: parseNum(values.vitaminB1),
    vitaminB2: parseNum(values.vitaminB2),
    vitaminB3: parseNum(values.vitaminB3),
    vitaminB5: parseNum(values.vitaminB5),
    vitaminB6: parseNum(values.vitaminB6),
    vitaminB9: parseNum(values.vitaminB9 ?? values.folate),
    vitaminB12: parseNum(values.vitaminB12),
    isEstimated: false,
    source: meta.source ?? null,
    sourceId: meta.sourceId ?? null,
    sourceDescription: meta.sourceDescription ?? null,
    preparationState: meta.preparationState ?? null,
    referenceUnit: meta.referenceUnit ?? '100 g',
    updatedAt: meta.updatedAt ?? null,
  });
}

export function nutritionFromPrediction(json: Record<string, unknown>): Nutrition {
  const values =
    json.values && typeof json.values === 'object'
      ? (json.values as Record<string, unknown>)
      : {};
  const rawRanges =
    json.ranges && typeof json.ranges === 'object'
      ? (json.ranges as Record<string, unknown>)
      : {};

  const parsedRanges: Record<string, NutrientRange> = {};
  for (const [key, val] of Object.entries(rawRanges)) {
    if (!val || typeof val !== 'object') continue;
    const r = val as Record<string, unknown>;
    const low = parseNum(r.low);
    const high = parseNum(r.high);
    if (low === null || high === null || low > high) continue;
    parsedRanges[key] = { low, high };
  }

  return createEmptyNutrition({
    calories: parseNum(values.calories),
    protein: parseNum(values.protein),
    carbohydrates: parseNum(values.carbohydrates),
    fat: parseNum(values.fat),
    saturatedFat: parseNum(values.saturatedFat),
    monounsaturatedFat: parseNum(values.monounsaturatedFat),
    polyunsaturatedFat: parseNum(values.polyunsaturatedFat),
    fiber: parseNum(values.fiber),
    sugars: parseNum(values.sugars),
    cholesterol: parseNum(values.cholesterol),
    salt: parseNum(values.salt),
    sodium: parseNum(values.sodium),
    potassium: parseNum(values.potassium),
    calcium: parseNum(values.calcium),
    iron: parseNum(values.iron),
    magnesium: parseNum(values.magnesium),
    zinc: parseNum(values.zinc),
    phosphorus: parseNum(values.phosphorus),
    copper: parseNum(values.copper),
    manganese: parseNum(values.manganese),
    selenium: parseNum(values.selenium),
    vitaminA: parseNum(values.vitaminA),
    vitaminC: parseNum(values.vitaminC),
    vitaminD: parseNum(values.vitaminD),
    vitaminE: parseNum(values.vitaminE),
    vitaminK: parseNum(values.vitaminK),
    vitaminB1: parseNum(values.vitaminB1),
    vitaminB2: parseNum(values.vitaminB2),
    vitaminB3: parseNum(values.vitaminB3),
    vitaminB5: parseNum(values.vitaminB5),
    vitaminB6: parseNum(values.vitaminB6),
    vitaminB9: parseNum(values.vitaminB9 ?? values.folate),
    vitaminB12: parseNum(values.vitaminB12),
    ranges: parsedRanges,
    isEstimated: true,
    source: 'Estimación Contalix',
  });
}

export function nutritionFromUsda(food: Record<string, unknown>): Nutrition {
  const nutrients = food.foodNutrients;
  if (!Array.isArray(nutrients)) {
    throw new Error('USDA no entregó nutrientes válidos.');
  }

  const findByIdOrName = (opts: {
    ids?: number[];
    names?: string[];
    targetUnit: 'kcal' | 'g' | 'mg' | 'µg';
  }): number | null => {
    const ids = opts.ids ?? [];
    const names = opts.names ?? [];
    for (const item of nutrients) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const nested =
        rec.nutrient && typeof rec.nutrient === 'object'
          ? (rec.nutrient as Record<string, unknown>)
          : null;

      const id =
        parseNum(rec.nutrientId) ?? (nested ? parseNum(nested.id) : null);
      const name = String(
        rec.nutrientName ?? (nested ? nested.name : '') ?? '',
      ).toLowerCase();

      const amount = rec.amount ?? rec.value;
      const unit = String(
        rec.unitName ?? (nested ? nested.unitName : '') ?? '',
      ).toLowerCase();

      const matchedById = id !== null && ids.includes(Math.trunc(id));
      const matchedByName = names.some((n) => name.includes(n));
      if (!matchedById && !matchedByName) continue;

      const value = parseNum(amount);
      if (value === null) continue;

      if (opts.targetUnit === 'kcal') {
        if (unit === 'kcal') return value;
        if (unit === 'kj') return value / 4.184;
        continue;
      }
      if (opts.targetUnit === 'g') {
        if (unit === 'g') return value;
        if (unit === 'mg') return value / 1000;
        continue;
      }
      if (opts.targetUnit === 'mg') {
        if (unit === 'mg') return value;
        if (unit === 'µg' || unit === 'ug' || unit === 'mcg') return value / 1000;
        if (unit === 'g') return value * 1000;
        continue;
      }
      if (opts.targetUnit === 'µg') {
        if (unit === 'µg' || unit === 'ug' || unit === 'mcg') return value;
        if (unit === 'mg') return value * 1000;
        continue;
      }
    }
    return null;
  };

  const rawFdcId = parseNum(food.fdcId);

  return createEmptyNutrition({
    calories: findByIdOrName({ ids: [1008, 1062], names: ['energy'], targetUnit: 'kcal' }),
    protein: findByIdOrName({ ids: [1003], names: ['protein'], targetUnit: 'g' }),
    carbohydrates: findByIdOrName({ ids: [1005], names: ['carbohydrate'], targetUnit: 'g' }),
    fat: findByIdOrName({ ids: [1004], names: ['total lipid'], targetUnit: 'g' }),
    saturatedFat: findByIdOrName({
      ids: [1258],
      names: ['fatty acids, total saturated'],
      targetUnit: 'g',
    }),
    monounsaturatedFat: findByIdOrName({
      ids: [1292],
      names: ['fatty acids, total monounsaturated'],
      targetUnit: 'g',
    }),
    polyunsaturatedFat: findByIdOrName({
      ids: [1293],
      names: ['fatty acids, total polyunsaturated'],
      targetUnit: 'g',
    }),
    fiber: findByIdOrName({ ids: [1079], names: ['fiber'], targetUnit: 'g' }),
    sugars: findByIdOrName({ ids: [2000], names: ['sugars, total'], targetUnit: 'g' }),
    cholesterol: findByIdOrName({ ids: [1253], names: ['cholesterol'], targetUnit: 'mg' }),
    sodium: findByIdOrName({ ids: [1093], names: ['sodium'], targetUnit: 'mg' }),
    potassium: findByIdOrName({ ids: [1092], names: ['potassium'], targetUnit: 'mg' }),
    calcium: findByIdOrName({ ids: [1087], names: ['calcium'], targetUnit: 'mg' }),
    iron: findByIdOrName({ ids: [1089], names: ['iron'], targetUnit: 'mg' }),
    magnesium: findByIdOrName({ ids: [1090], names: ['magnesium'], targetUnit: 'mg' }),
    zinc: findByIdOrName({ ids: [1095], names: ['zinc'], targetUnit: 'mg' }),
    phosphorus: findByIdOrName({ ids: [1091], names: ['phosphorus'], targetUnit: 'mg' }),
    copper: findByIdOrName({ ids: [1098], names: ['copper'], targetUnit: 'mg' }),
    manganese: findByIdOrName({ ids: [1101], names: ['manganese'], targetUnit: 'mg' }),
    selenium: findByIdOrName({ ids: [1103], names: ['selenium'], targetUnit: 'µg' }),
    vitaminA: findByIdOrName({
      ids: [1106],
      names: ['vitamin a, rae', 'vitamin a'],
      targetUnit: 'µg',
    }),
    vitaminC: findByIdOrName({ ids: [1162], names: ['vitamin c'], targetUnit: 'mg' }),
    vitaminD: findByIdOrName({
      ids: [1114],
      names: ['vitamin d (d2 + d3)', 'vitamin d'],
      targetUnit: 'µg',
    }),
    vitaminE: findByIdOrName({
      ids: [1109],
      names: ['vitamin e (alpha-tocopherol)', 'vitamin e'],
      targetUnit: 'mg',
    }),
    vitaminK: findByIdOrName({
      ids: [1185],
      names: ['vitamin k (phylloquinone)', 'vitamin k'],
      targetUnit: 'µg',
    }),
    vitaminB1: findByIdOrName({ ids: [1165], names: ['thiamin'], targetUnit: 'mg' }),
    vitaminB2: findByIdOrName({ ids: [1166], names: ['riboflavin'], targetUnit: 'mg' }),
    vitaminB3: findByIdOrName({ ids: [1167], names: ['niacin'], targetUnit: 'mg' }),
    vitaminB5: findByIdOrName({ ids: [1170], names: ['pantothenic acid'], targetUnit: 'mg' }),
    vitaminB6: findByIdOrName({ ids: [1175], names: ['vitamin b-6'], targetUnit: 'mg' }),
    vitaminB9: findByIdOrName({
      ids: [1190, 1177],
      names: ['folate, dfe', 'folate, total', 'folate'],
      targetUnit: 'µg',
    }),
    vitaminB12: findByIdOrName({ ids: [1178], names: ['vitamin b-12'], targetUnit: 'µg' }),
    source: String(food.dataType ?? 'USDA FoodData Central'),
    sourceId: rawFdcId !== null ? String(Math.trunc(rawFdcId)) : null,
    sourceDescription: food.description ? String(food.description) : null,
  });
}
