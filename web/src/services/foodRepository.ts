import legumesCatalogJson from '../../../data/legumes_catalog.json';
import {
  type FoodItem,
  type FoodNutrition,
  FoodSearchEngine,
  type PreparationStateCode,
  foodItemFromCatalogJson,
  foodItemFromUsda,
  getDeduplicationKey,
  scaleFoodNutritionForGrams,
} from '../domain/foodCatalog';
import {
  type Nutrition,
  nutritionFromUsda,
  toMicronutrientsMap,
} from '../domain/nutrition';
import { AuthService } from './authService';
import { getSupabaseClient } from './supabaseClient';

export interface FoodEntryRecord {
  id: string;
  user_id?: string;
  food_name: string;
  source?: string;
  fdc_id?: number | null;
  food_id?: string | null;
  preparation_state?: string | null;
  variety?: string | null;
  source_id?: string | null;
  source_description?: string | null;
  quantity_grams: number;
  calories: number | null;
  protein: number | null;
  carbohydrates: number | null;
  fat: number | null;
  micronutrients?: Record<string, number>;
  consumed_at: string;
}

const TRACKED_MICRONUTRIENTS = [
  'fiber',
  'iron',
  'zinc',
  'magnesium',
  'vitaminC',
  'vitaminB12',
  'vitaminA',
  'calcium',
  'potassium',
  'sodium',
  'vitaminB9',
  'vitaminD',
] as const;

let cachedLocalCatalog: FoodItem[] | null = null;

function readLocalEntries(userId: string): FoodEntryRecord[] {
  try {
    const raw = localStorage.getItem(`nutremio_food_entries_${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FoodEntryRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalEntries(userId: string, entries: FoodEntryRecord[]) {
  localStorage.setItem(
    `nutremio_food_entries_${userId}`,
    JSON.stringify(entries),
  );
}

function getTodayBounds(): { startIso: string; endIso: string; startMs: number; endMs: number } {
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfTomorrow = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
  );
  return {
    startIso: startOfDay.toISOString(),
    endIso: startOfTomorrow.toISOString(),
    startMs: startOfDay.getTime(),
    endMs: startOfTomorrow.getTime(),
  };
}

export class FoodRepository {
  static get localCatalog(): FoodItem[] {
    if (!cachedLocalCatalog) {
      const rawFoods = Array.isArray(legumesCatalogJson.foods)
        ? (legumesCatalogJson.foods as Array<Record<string, unknown>>)
        : [];
      cachedLocalCatalog = FoodSearchEngine.deduplicate(
        rawFoods.map(foodItemFromCatalogJson),
      );
    }
    return cachedLocalCatalog;
  }

  /** Búsqueda determinística en el catálogo verificado local (sin red). */
  static searchLocal(
    query: string,
    options: { stateFilter?: PreparationStateCode; categoryFilter?: string; limit?: number } = {},
  ): FoodItem[] {
    return FoodSearchEngine.search(FoodRepository.localCatalog, query, options);
  }

  /** Combina resultados locales y remotos evitando duplicados. */
  static mergeResults(
    primary: FoodItem[],
    secondary: FoodItem[],
    options: { stateFilter?: PreparationStateCode; categoryFilter?: string; limit?: number } = {},
  ): FoodItem[] {
    const limit = options.limit ?? 50;
    const merged: FoodItem[] = [];
    const seenCanonical = new Set<string>();
    const seenDedupe = new Set<string>();
    const coveredFdcIds = new Set<number>();

    const tryAdd = (item: FoodItem, isSecondary: boolean) => {
      if (item.isRecipe || item.translationStatus === 'untranslated') {
        return;
      }
      if (options.categoryFilter && item.category !== options.categoryFilter) {
        return;
      }
      if (options.stateFilter && item.preparationState !== options.stateFilter) {
        return;
      }
      if (item.canonicalKey && item.canonicalKey.length > 0) {
        if (seenCanonical.has(item.canonicalKey)) return;
        seenCanonical.add(item.canonicalKey);
      } else if (
        isSecondary &&
        item.fdcId !== null &&
        coveredFdcIds.has(item.fdcId)
      ) {
        return;
      }

      const dedupeKey = getDeduplicationKey(item);
      if (seenDedupe.has(dedupeKey)) return;
      seenDedupe.add(dedupeKey);

      if (item.fdcId !== null && item.fdcId > 0) {
        coveredFdcIds.add(item.fdcId);
      }
      merged.push(item);
    };

    for (const item of primary) tryAdd(item, false);
    for (const item of secondary) tryAdd(item, true);

    return merged.slice(0, limit);
  }

  static async search(
    query: string,
    options: { stateFilter?: PreparationStateCode; categoryFilter?: string } = {},
  ): Promise<FoodItem[]> {
    const cleanQuery = query.trim();
    if (cleanQuery.length < 2 && !options.categoryFilter) return [];

    const localMatches = FoodRepository.searchLocal(cleanQuery, options);

    const client = getSupabaseClient();
    if (!client) {
      return localMatches;
    }

    let remoteMatches: FoodItem[] = [];
    let remoteError: unknown = null;

    try {
      remoteMatches = await FoodRepository.searchRemote(cleanQuery, options);
    } catch (e) {
      remoteError = e;
    }

    if (localMatches.length > 0) {
      return FoodRepository.mergeResults(localMatches, remoteMatches, options);
    }

    if (remoteError) {
      throw remoteError;
    }

    return FoodRepository.mergeResults([], remoteMatches, options);
  }

  private static async searchRemote(
    cleanQuery: string,
    options: { stateFilter?: PreparationStateCode; categoryFilter?: string },
  ): Promise<FoodItem[]> {
    const client = getSupabaseClient();
    if (!client) return [];

    try {
      const { data, error } = await client.functions.invoke('buscar-alimentos', {
        body: {
          query: cleanQuery,
          ...(options.categoryFilter ? { category: options.categoryFilter } : {}),
          ...(options.stateFilter ? { state: options.stateFilter } : {}),
        },
      });
      if (!error && data && Array.isArray(data.foods)) {
        return (data.foods as Array<Record<string, unknown>>).map(
          foodItemFromUsda,
        );
      }
    } catch {
      // Fallback a RPC directa search_foods
    }

    const { data: rpcRows, error: rpcError } = await client.rpc('search_foods', {
      p_query: cleanQuery,
      ...(options.categoryFilter ? { p_category: options.categoryFilter } : {}),
      ...(options.stateFilter ? { p_state: options.stateFilter } : {}),
      p_limit: 40,
    });

    if (rpcError) throw rpcError;
    if (Array.isArray(rpcRows)) {
      return (rpcRows as Array<Record<string, unknown>>).map(
        foodItemFromCatalogJson,
      );
    }
    throw new Error('No se pudieron buscar los alimentos.');
  }

  static calculate(food: FoodItem, grams: number): FoodNutrition {
    return scaleFoodNutritionForGrams(food.nutrition, grams);
  }

  static async getDetails(
    fdcIdOrLookup: number | { id?: string | null; fdcId?: number | null; barcode?: string | null },
  ): Promise<Record<string, unknown>> {
    const client = getSupabaseClient();
    if (!client) {
      throw new Error('Detalle remoto no disponible sin Supabase.');
    }
    const body =
      typeof fdcIdOrLookup === 'number'
        ? { fdcId: fdcIdOrLookup }
        : {
            ...(fdcIdOrLookup.id ? { id: fdcIdOrLookup.id } : {}),
            ...(fdcIdOrLookup.fdcId ? { fdcId: fdcIdOrLookup.fdcId } : {}),
            ...(fdcIdOrLookup.barcode ? { barcode: fdcIdOrLookup.barcode } : {}),
          };
    const { data, error } = await client.functions.invoke('detalle-alimento', { body });
    if (error || !data || typeof data !== 'object') {
      throw new Error('No se pudo obtener el detalle del alimento.');
    }
    return data as Record<string, unknown>;
  }

  static async getNutrition(
    lookup: number | { id?: string | null; fdcId?: number | null; barcode?: string | null },
  ): Promise<Nutrition> {
    const details = await FoodRepository.getDetails(lookup);
    if (details.nutrition && typeof details.nutrition === 'object') {
      const item = foodItemFromCatalogJson(details);
      if (item.fullNutrition) return item.fullNutrition;
    }
    return nutritionFromUsda(details);
  }

  static async getNutritionForFood(food: FoodItem): Promise<Nutrition> {
    if (food.fullNutrition) return food.fullNutrition;
    if (food.prediction) return food.prediction;
    if (food.fdcId === null && !food.id && !food.barcode) {
      throw new Error('No hay información nutricional disponible.');
    }
    return FoodRepository.getNutrition({
      id: food.id,
      fdcId: food.fdcId,
      barcode: food.barcode,
    });
  }

  static async saveFoodEntry(params: {
    foodName: string;
    fdcId: number | null;
    quantityGrams: number;
    nutrition: Nutrition;
    foodId?: string | null;
    preparationState?: string | null;
    variety?: string | null;
    sourceId?: string | null;
    sourceDescription?: string | null;
  }): Promise<void> {
    if (params.quantityGrams <= 0) {
      throw new Error('La cantidad debe ser mayor que cero.');
    }

    const user = await AuthService.getCurrentUser();
    if (!user) throw new Error('Debes iniciar sesión.');

    const scale = (v: number | null): number | null =>
      v === null ? null : (v * params.quantityGrams) / 100;

    const entrySource = params.nutrition.isEstimated
      ? 'estimate'
      : params.nutrition.source?.toLowerCase().includes('ciqual')
        ? 'ciqual'
        : 'usda';

    const payload = {
      user_id: user.id,
      food_name: params.foodName,
      source: entrySource,
      fdc_id: params.fdcId,
      food_id: params.foodId ?? null,
      preparation_state: params.preparationState ?? null,
      variety: params.variety ?? null,
      source_id: params.sourceId ?? null,
      source_description: params.sourceDescription ?? null,
      quantity_grams: params.quantityGrams,
      calories: scale(params.nutrition.calories),
      protein: scale(params.nutrition.protein),
      carbohydrates: scale(params.nutrition.carbohydrates),
      fat: scale(params.nutrition.fat),
      micronutrients: toMicronutrientsMap(params.nutrition, params.quantityGrams),
      consumed_at: new Date().toISOString(),
    };

    const client = getSupabaseClient();
    if (!client) {
      const entries = readLocalEntries(user.id);
      entries.unshift({
        ...payload,
        id: crypto.randomUUID(),
      });
      writeLocalEntries(user.id, entries);
      return;
    }

    const { error } = await client.from('food_entries').insert(payload);
    if (error) throw error;
  }

  static async getTodayTotals(): Promise<Record<string, number>> {
    const user = await AuthService.getCurrentUser();
    if (!user) throw new Error('Debes iniciar sesión.');

    const { startIso, endIso, startMs, endMs } = getTodayBounds();
    const client = getSupabaseClient();

    let entries: Array<Record<string, unknown>>;
    if (!client) {
      entries = readLocalEntries(user.id).filter((e) => {
        const ts = Date.parse(e.consumed_at);
        return ts >= startMs && ts < endMs;
      }) as unknown as Array<Record<string, unknown>>;
    } else {
      const { data, error } = await client
        .from('food_entries')
        .select('calories, protein, carbohydrates, fat')
        .eq('user_id', user.id)
        .gte('consumed_at', startIso)
        .lt('consumed_at', endIso);
      if (error) throw error;
      entries = (data ?? []) as Array<Record<string, unknown>>;
    }

    const totals: Record<string, number> = {
      entries_count: entries.length,
    };

    for (const column of ['calories', 'protein', 'carbohydrates', 'fat']) {
      let total = 0;
      let known = 0;
      for (const entry of entries) {
        const raw = entry[column];
        const value =
          typeof raw === 'number'
            ? raw
            : raw !== null && raw !== undefined
              ? Number.parseFloat(String(raw))
              : Number.NaN;
        if (!Number.isFinite(value)) continue;
        total += value;
        known++;
      }
      totals[column] = total;
      totals[`${column}_coverage`] =
        entries.length === 0 ? 0 : known / entries.length;
    }

    return totals;
  }

  static async getTodayMicronutrients(): Promise<Record<string, number>> {
    const user = await AuthService.getCurrentUser();
    if (!user) throw new Error('Debes iniciar sesión.');

    const { startIso, endIso, startMs, endMs } = getTodayBounds();
    const client = getSupabaseClient();

    let entries: Array<{ micronutrients?: unknown }>;
    if (!client) {
      entries = readLocalEntries(user.id).filter((e) => {
        const ts = Date.parse(e.consumed_at);
        return ts >= startMs && ts < endMs;
      });
    } else {
      const { data, error } = await client
        .from('food_entries')
        .select('micronutrients')
        .eq('user_id', user.id)
        .gte('consumed_at', startIso)
        .lt('consumed_at', endIso);
      if (error) throw error;
      entries = (data ?? []) as Array<{ micronutrients?: unknown }>;
    }

    const totals: Record<string, number> = {
      entries_count: entries.length,
    };
    const coverage: Record<string, number> = {};

    for (const entry of entries) {
      const raw = entry.micronutrients;
      if (!raw || typeof raw !== 'object') continue;
      for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
        const numVal =
          typeof val === 'number' ? val : Number.parseFloat(String(val ?? ''));
        if (!Number.isFinite(numVal)) continue;
        totals[key] = (totals[key] ?? 0) + numVal;
        coverage[key] = (coverage[key] ?? 0) + 1;
      }
    }

    for (const key of TRACKED_MICRONUTRIENTS) {
      totals[`${key}_coverage`] =
        entries.length === 0 ? 0 : (coverage[key] ?? 0) / entries.length;
      if (!(key in totals)) {
        totals[key] = 0;
      }
    }

    return totals;
  }

  static async getTodayEntries(): Promise<FoodEntryRecord[]> {
    const user = await AuthService.getCurrentUser();
    if (!user) throw new Error('Debes iniciar sesión.');

    const { startIso, endIso, startMs, endMs } = getTodayBounds();
    const client = getSupabaseClient();

    if (!client) {
      return readLocalEntries(user.id)
        .filter((e) => {
          const ts = Date.parse(e.consumed_at);
          return ts >= startMs && ts < endMs;
        })
        .sort((a, b) => Date.parse(b.consumed_at) - Date.parse(a.consumed_at));
    }

    const { data, error } = await client
      .from('food_entries')
      .select(
        'id, food_name, quantity_grams, calories, protein, carbohydrates, fat, consumed_at',
      )
      .eq('user_id', user.id)
      .gte('consumed_at', startIso)
      .lt('consumed_at', endIso)
      .order('consumed_at', { ascending: false });

    if (error) throw error;
    return (data ?? []) as FoodEntryRecord[];
  }

  static async deleteFoodEntry(id: string): Promise<void> {
    const user = await AuthService.getCurrentUser();
    if (!user) throw new Error('Debes iniciar sesión.');

    const client = getSupabaseClient();
    if (!client) {
      const entries = readLocalEntries(user.id);
      writeLocalEntries(
        user.id,
        entries.filter((e) => e.id !== id),
      );
      return;
    }

    const { error } = await client
      .from('food_entries')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) throw error;
  }
}
