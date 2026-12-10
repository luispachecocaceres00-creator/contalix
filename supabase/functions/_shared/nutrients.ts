// Extracción y normalización de nutrientes de USDA FoodData Central.
//
// Reglas:
//  * Un nutriente AUSENTE se omite (undefined). Un 0 real se conserva como 0.
//  * Se identifican por id o por número de nutriente (USDA usa ambos según el
//    endpoint: «abridged» trae `number`, «full» trae `nutrient.id/number`).
//  * Se convierten las unidades al destino (g, mg, µg, kcal).
//  * Energía: kcal medidas (1008) > kJ convertidos (1062) > Atwater (2047/2048).
//  * Sin dependencias de Deno: se prueba con Node.

export type Unit = 'g' | 'mg' | 'ug' | 'kcal' | 'kj' | 'iu';

export interface RawNutrient {
  id?: number;
  number?: string;
  name?: string;
  unit?: Unit;
  amount: number;
}

export interface NutrientSpec {
  key: string;
  target: 'g' | 'mg' | 'ug' | 'kcal';
  candidates: Array<{ ids?: number[]; numbers?: string[]; iuFactor?: number }>;
}

// Macronutrientes → columnas de public.foods.
export const MACRO_SPECS: NutrientSpec[] = [
  { key: 'protein', target: 'g', candidates: [{ ids: [1003], numbers: ['203'] }] },
  { key: 'fat', target: 'g', candidates: [{ ids: [1004], numbers: ['204'] }] },
  { key: 'carbohydrates', target: 'g', candidates: [{ ids: [1005], numbers: ['205'] }] },
  { key: 'saturated_fat', target: 'g', candidates: [{ ids: [1258], numbers: ['606'] }] },
  { key: 'monounsaturated_fat', target: 'g', candidates: [{ ids: [1292], numbers: ['645'] }] },
  { key: 'polyunsaturated_fat', target: 'g', candidates: [{ ids: [1293], numbers: ['646'] }] },
  { key: 'fiber', target: 'g', candidates: [{ ids: [1079], numbers: ['291'] }] },
  {
    key: 'sugars', target: 'g',
    candidates: [{ ids: [2000], numbers: ['269.3'] }, { ids: [1063], numbers: ['269'] }],
  },
];

// Micronutrientes → claves camelCase de foods.micronutrients (las que ya
// espera Flutter en Nutrition.fromCatalogMap).
export const MICRO_SPECS: NutrientSpec[] = [
  { key: 'sodium', target: 'mg', candidates: [{ ids: [1093], numbers: ['307'] }] },
  { key: 'potassium', target: 'mg', candidates: [{ ids: [1092], numbers: ['306'] }] },
  { key: 'calcium', target: 'mg', candidates: [{ ids: [1087], numbers: ['301'] }] },
  { key: 'iron', target: 'mg', candidates: [{ ids: [1089], numbers: ['303'] }] },
  { key: 'magnesium', target: 'mg', candidates: [{ ids: [1090], numbers: ['304'] }] },
  { key: 'zinc', target: 'mg', candidates: [{ ids: [1095], numbers: ['309'] }] },
  { key: 'phosphorus', target: 'mg', candidates: [{ ids: [1091], numbers: ['305'] }] },
  { key: 'copper', target: 'mg', candidates: [{ ids: [1098], numbers: ['312'] }] },
  { key: 'manganese', target: 'mg', candidates: [{ ids: [1101], numbers: ['315'] }] },
  { key: 'selenium', target: 'ug', candidates: [{ ids: [1103], numbers: ['317'] }] },
  { key: 'vitaminA', target: 'ug', candidates: [{ ids: [1106], numbers: ['320'] }] },
  { key: 'vitaminC', target: 'mg', candidates: [{ ids: [1162], numbers: ['401'] }] },
  {
    key: 'vitaminD', target: 'ug',
    candidates: [{ ids: [1114], numbers: ['328'] }, { ids: [1110], numbers: ['324'], iuFactor: 40 }],
  },
  { key: 'vitaminE', target: 'mg', candidates: [{ ids: [1109], numbers: ['323'] }] },
  { key: 'vitaminK', target: 'ug', candidates: [{ ids: [1185], numbers: ['430'] }] },
  { key: 'vitaminB1', target: 'mg', candidates: [{ ids: [1165], numbers: ['404'] }] },
  { key: 'vitaminB2', target: 'mg', candidates: [{ ids: [1166], numbers: ['405'] }] },
  { key: 'vitaminB3', target: 'mg', candidates: [{ ids: [1167], numbers: ['406'] }] },
  { key: 'vitaminB5', target: 'mg', candidates: [{ ids: [1170], numbers: ['410'] }] },
  { key: 'vitaminB6', target: 'mg', candidates: [{ ids: [1175], numbers: ['415'] }] },
  // Folato: DFE (435) es el valor recomendado; si falta, folato total (417).
  { key: 'vitaminB9', target: 'ug', candidates: [{ ids: [1190], numbers: ['435'] }, { ids: [1177], numbers: ['417'] }] },
  { key: 'vitaminB12', target: 'ug', candidates: [{ ids: [1178], numbers: ['418'] }] },
  // Otros nutrientes disponibles (se conservan; la app los muestra si existen).
  { key: 'cholesterol', target: 'mg', candidates: [{ ids: [1253], numbers: ['601'] }] },
  { key: 'transFat', target: 'g', candidates: [{ ids: [1257], numbers: ['605'] }] },
  { key: 'water', target: 'g', candidates: [{ ids: [1051], numbers: ['255'] }] },
  { key: 'alcohol', target: 'g', candidates: [{ ids: [1018], numbers: ['221'] }] },
  { key: 'caffeine', target: 'mg', candidates: [{ ids: [1057], numbers: ['262'] }] },
  { key: 'choline', target: 'mg', candidates: [{ ids: [1180], numbers: ['421'] }] },
  { key: 'omega3Ala', target: 'g', candidates: [{ ids: [1404], numbers: ['851'] }] },
  { key: 'omega3Epa', target: 'g', candidates: [{ ids: [1278], numbers: ['629'] }] },
  { key: 'omega3Dha', target: 'g', candidates: [{ ids: [1272], numbers: ['621'] }] },
];

const KCAL_PER_KJ = 1 / 4.184;

export function parseUnit(raw: unknown): Unit | undefined {
  if (typeof raw !== 'string') return undefined;
  const u = raw.trim().toLowerCase().replace('µ', 'u').replace('μ', 'u');
  switch (u) {
    case 'g': return 'g';
    case 'mg': return 'mg';
    case 'ug': case 'mcg': return 'ug';
    case 'kcal': return 'kcal';
    case 'kj': return 'kj';
    case 'iu': return 'iu';
    default: return undefined;
  }
}

/** Convierte value de `from` a `to`. Devuelve undefined si no es convertible. */
export function convert(value: number, from: Unit, to: 'g' | 'mg' | 'ug' | 'kcal', iuFactor?: number): number | undefined {
  if (from === to) return value;
  const mass: Record<string, number> = { g: 1, mg: 1e-3, ug: 1e-6 };
  if (from in mass && to in mass) return (value * mass[from]) / mass[to];
  if (from === 'kj' && to === 'kcal') return value * KCAL_PER_KJ;
  if (from === 'iu' && to === 'ug' && iuFactor) return value / iuFactor;
  return undefined;
}

/**
 * Normaliza los dos formatos de USDA a una lista plana:
 *  - abridged/search/list: {nutrientId, nutrientNumber, nutrientName, unitName, value}
 *                          o {number, name, amount, unitName}
 *  - full: {nutrient:{id, number, name, unitName}, amount}
 */
export function normalizeNutrients(foodNutrients: unknown): RawNutrient[] {
  if (!Array.isArray(foodNutrients)) return [];
  const out: RawNutrient[] = [];
  for (const item of foodNutrients) {
    if (!item || typeof item !== 'object') continue;
    const it = item as Record<string, any>;
    const nut = (it.nutrient && typeof it.nutrient === 'object') ? it.nutrient : undefined;
    const amount = [it.amount, it.value].find((v) => typeof v === 'number' && Number.isFinite(v));
    if (amount === undefined) continue; // ausente ≠ cero: no inventar
    const id = [nut?.id, it.nutrientId, it.id].find((v) => typeof v === 'number');
    const numRaw = nut?.number ?? it.nutrientNumber ?? it.number;
    out.push({
      id: id as number | undefined,
      number: numRaw !== undefined ? String(numRaw) : undefined,
      name: String(nut?.name ?? it.nutrientName ?? it.name ?? ''),
      unit: parseUnit(nut?.unitName ?? it.unitName),
      amount: amount as number,
    });
  }
  return out;
}

function round(v: number, decimals = 4): number {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
}

function pick(list: RawNutrient[], spec: NutrientSpec): number | undefined {
  for (const cand of spec.candidates) {
    const hit = list.find((n) =>
      (n.id !== undefined && cand.ids?.includes(n.id)) ||
      (n.number !== undefined && cand.numbers?.includes(n.number))
    );
    if (!hit) continue;
    const unit: Unit | undefined = hit.unit ?? (spec.target as Unit);
    const converted = convert(hit.amount, unit, spec.target, cand.iuFactor);
    if (converted === undefined || !Number.isFinite(converted) || converted < 0) continue;
    return round(converted);
  }
  return undefined;
}

export interface ExtractedNutrition {
  calories?: number;
  energySource?: 'measured' | 'kj' | 'atwater';
  macros: Record<string, number>;     // claves = columnas de foods
  micronutrients: Record<string, number>; // claves camelCase
  missing: string[];
}

export function extractNutrition(foodNutrients: unknown): ExtractedNutrition {
  const list = normalizeNutrients(foodNutrients);
  const macros: Record<string, number> = {};
  const micronutrients: Record<string, number> = {};
  const missing: string[] = [];

  // Energía en kcal con jerarquía explícita.
  let calories: number | undefined;
  let energySource: ExtractedNutrition['energySource'];
  const kcal = list.find((n) => n.id === 1008 || n.number === '208');
  if (kcal) {
    const c = convert(kcal.amount, kcal.unit ?? 'kcal', 'kcal');
    if (c !== undefined && c >= 0) { calories = round(c, 2); energySource = 'measured'; }
  }
  if (calories === undefined) {
    const kj = list.find((n) => n.id === 1062 || n.number === '268');
    if (kj) {
      const c = convert(kj.amount, kj.unit ?? 'kj', 'kcal');
      if (c !== undefined && c >= 0) { calories = round(c, 2); energySource = 'kj'; }
    }
  }
  if (calories === undefined) {
    // Foundation Foods no trae 1008: usa factores Atwater (general, luego específico).
    const at = list.find((n) => n.id === 2047 || n.number === '957') ??
      list.find((n) => n.id === 2048 || n.number === '958');
    if (at) {
      const c = convert(at.amount, at.unit ?? 'kcal', 'kcal');
      if (c !== undefined && c >= 0) { calories = round(c, 2); energySource = 'atwater'; }
    }
  }
  if (calories === undefined) missing.push('calories');

  for (const spec of MACRO_SPECS) {
    const v = pick(list, spec);
    if (v === undefined) missing.push(spec.key); else macros[spec.key] = v;
  }
  for (const spec of MICRO_SPECS) {
    const v = pick(list, spec);
    if (v === undefined) missing.push(spec.key); else micronutrients[spec.key] = v;
  }

  return { calories, energySource, macros, micronutrients, missing };
}

/** Lista legada {nutrientId, value, unitName} que aún consume Nutrition.fromUsda. */
export function toLegacyUsdaNutrients(
  calories: number | null,
  macros: Record<string, number | null>,
  micros: Record<string, number | null | undefined>,
): Array<{ nutrientId: number; value: number; unitName: string }> {
  const out: Array<{ nutrientId: number; value: number; unitName: string }> = [];
  const push = (id: number, v: number | null | undefined, unitName: string) => {
    if (typeof v === 'number' && Number.isFinite(v)) out.push({ nutrientId: id, value: v, unitName });
  };
  push(1008, calories, 'kcal');
  push(1003, macros.protein, 'g');
  push(1005, macros.carbohydrates, 'g');
  push(1004, macros.fat, 'g');
  push(1258, macros.saturated_fat, 'g');
  push(1292, macros.monounsaturated_fat, 'g');
  push(1293, macros.polyunsaturated_fat, 'g');
  push(1079, macros.fiber, 'g');
  push(2000, macros.sugars, 'g');
  for (const spec of MICRO_SPECS) {
    const id = spec.candidates[0].ids?.[0];
    if (id === undefined) continue;
    const unit = spec.target === 'ug' ? 'µg' : spec.target;
    // Folato: Flutter lee 1190 (DFE) primero.
    push(id, micros[spec.key], unit);
  }
  return out;
}
