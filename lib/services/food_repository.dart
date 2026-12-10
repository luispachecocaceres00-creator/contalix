import 'package:supabase_flutter/supabase_flutter.dart';

import '../data/legumes_catalog.dart';
import '../domain/food_catalog.dart';
import '../domain/nutrition.dart';

export '../domain/food_catalog.dart';

class FoodRepository {
  static SupabaseClient get _client => Supabase.instance.client;

  static List<FoodItem>? _cachedLocalCatalog;

  static List<FoodItem> get localCatalog {
    return _cachedLocalCatalog ??= FoodSearchEngine.deduplicate(
      legumesCatalogRaw.map(FoodItem.fromCatalogJson),
    );
  }

  /// Búsqueda determinística en el catálogo verificado local (sin red).
  static List<FoodItem> searchLocal(
    String query, {
    PreparationState? stateFilter,
    int limit = 40,
  }) {
    return FoodSearchEngine.search(
      localCatalog,
      query,
      stateFilter: stateFilter,
      limit: limit,
    );
  }

  /// Combina resultados locales y remotos evitando duplicados.
  static List<FoodItem> mergeResults(
    List<FoodItem> primary,
    List<FoodItem> secondary, {
    PreparationState? stateFilter,
    int limit = 50,
  }) {
    final merged = <FoodItem>[];
    final seenIds = <String>{};
    final seenCanonical = <String>{};
    final seenDedupe = <String>{};
    final coveredFdcIds = <int>{};

    void tryAdd(FoodItem item, {required bool isSecondary}) {
      if (stateFilter != null && item.preparationState != stateFilter) {
        return;
      }
      final itemId = item.id;
      if (itemId != null && itemId.isNotEmpty && !seenIds.add(itemId)) return;
      final canonical = item.canonicalKey;
      if (canonical != null && canonical.isNotEmpty) {
        if (!seenCanonical.add(canonical)) return;
      } else if (isSecondary &&
          item.fdcId != null &&
          coveredFdcIds.contains(item.fdcId)) {
        return;
      }

      if (!seenDedupe.add(item.deduplicationKey)) return;

      if (item.fdcId != null && item.fdcId! > 0) {
        coveredFdcIds.add(item.fdcId!);
      }
      merged.add(item);
    }

    for (final item in primary) {
      tryAdd(item, isSecondary: false);
    }
    for (final item in secondary) {
      tryAdd(item, isSecondary: true);
    }

    if (merged.length <= limit) return merged;
    return merged.sublist(0, limit);
  }

  /// Busca en el catálogo. El servidor (search_foods_v2) manda: ordena,
  /// deduplica y filtra por estado. El catálogo local de legumbres solo
  /// complementa o sirve de respaldo sin conexión.
  static Future<List<FoodItem>> search(
    String query, {
    PreparationState? stateFilter,
    Set<PreparationState>? statesFilter,
  }) async {
    final cleanQuery = query.trim();
    if (cleanQuery.length < 2) return [];

    final states = <PreparationState>{
      if (stateFilter != null) stateFilter,
      if (statesFilter != null) ...statesFilter,
    };

    bool allowed(FoodItem f) =>
        states.isEmpty || states.contains(f.preparationState);

    final localMatches = searchLocal(cleanQuery)
        .where(allowed)
        .toList();

    try {
      final remote = await _searchRemote(cleanQuery, states: states);
      // Remoto primero (mejor orden y cobertura); el local solo añade lo que falte.
      return mergeResults(remote, localMatches);
    } catch (e) {
      // Sin conexión o servicio caído: se usa lo local si hay algo.
      if (localMatches.isNotEmpty) return localMatches;
      rethrow;
    }
  }

  static Future<List<FoodItem>> _searchRemote(
    String cleanQuery, {
    Set<PreparationState> states = const {},
  }) async {
    final stateCodes = states.map((s) => s.code).toList();

    try {
      final response = await _client.functions.invoke(
        'buscar-alimentos',
        body: {
          'query': cleanQuery,
          if (stateCodes.isNotEmpty) 'states': stateCodes,
        },
      );

      final data = response.data;
      if (response.status == 200 && data is Map && data['foods'] is List) {
        return (data['foods'] as List)
            .whereType<Map>()
            .map((item) => FoodItem.fromUsda(Map<String, dynamic>.from(item)))
            .toList();
      }
    } catch (_) {
      // Edge Function no desplegada o con error: se intenta la RPC directa.
    }

    // Respaldo: filas planas de public.foods (ahora se interpretan completas).
    final rpcRows = await _client.rpc(
      'search_foods_v2',
      params: {
        'p_query': cleanQuery,
        if (stateCodes.isNotEmpty) 'p_states': stateCodes,
        'p_limit': 40,
      },
    );

    if (rpcRows is List) {
      return rpcRows
          .whereType<Map>()
          .map((row) => FoodItem.fromCatalogJson(Map<String, dynamic>.from(row)))
          .toList();
    }

    throw Exception('No se pudieron buscar los alimentos.');
  }

  static FoodNutrition calculate(FoodItem food, double grams) {
    if (grams <= 0) {
      throw ArgumentError('La cantidad debe ser mayor que cero.');
    }
    return food.nutrition.forGrams(grams);
  }

  static Future<Map<String, dynamic>> getDetails(int fdcId) async {
    final response = await _client.functions.invoke(
      'detalle-alimento',
      body: {'fdcId': fdcId},
    );

    if (response.status != 200) {
      throw Exception('No se pudo obtener el detalle del alimento.');
    }

    final data = response.data;
    if (data is! Map) {
      throw Exception('Los datos nutricionales no son válidos.');
    }

    return Map<String, dynamic>.from(data);
  }

  static Future<Nutrition> getNutrition(int fdcId) async {
    final details = await getDetails(fdcId);
    if (details['nutrition'] is Map) {
      return FoodItem.fromCatalogJson(details).fullNutrition!;
    }
    return Nutrition.fromUsda(details);
  }

  // Prioriza datos completos del catálogo local/remoto, luego predicción y por último USDA detalle.
  static Future<Nutrition> getNutritionForFood(FoodItem food) async {
    if (food.fullNutrition != null) {
      return food.fullNutrition!;
    }

    if (food.prediction != null) {
      return food.prediction!;
    }

    if (food.fdcId == null) {
      throw Exception('No hay información nutricional disponible.');
    }

    return getNutrition(food.fdcId!);
  }

  static Future<void> saveFoodEntry({
    required String foodName,
    required int? fdcId,
    required double quantityGrams,
    required Nutrition nutrition,
    String? foodId,
    String? preparationState,
    String? variety,
    String? sourceId,
    String? sourceDescription,
  }) async {
    if (quantityGrams <= 0) {
      throw Exception('La cantidad debe ser mayor que cero.');
    }

    final userId = _client.auth.currentUser?.id;
    if (userId == null) {
      throw Exception('Debes iniciar sesión.');
    }

    double? scale(double? value) =>
        value == null ? null : value * quantityGrams / 100;

    final srcLower = nutrition.source?.toLowerCase() ?? '';
    final entrySource = nutrition.isEstimated
        ? 'estimate'
        : srcLower.contains('ciqual')
            ? 'ciqual'
            : srcLower.contains('open food facts')
                ? 'openfoodfacts'
                : 'usda';

    await _client.from('food_entries').insert({
      'user_id': userId,
      'food_name': foodName,
      'source': entrySource,
      'fdc_id': fdcId,
      'food_id': foodId,
      'preparation_state': preparationState,
      'variety': variety,
      'source_id': sourceId,
      'source_description': sourceDescription,
      'quantity_grams': quantityGrams,
      'calories': scale(nutrition.calories),
      'protein': scale(nutrition.protein),
      'carbohydrates': scale(nutrition.carbohydrates),
      'fat': scale(nutrition.fat),
      'micronutrients': nutrition.toMicronutrientsMap(grams: quantityGrams),
      'consumed_at': DateTime.now().toUtc().toIso8601String(),
    });
  }

  static Future<Map<String, double>> getTodayTotals() async {
    final userId = _client.auth.currentUser?.id;

    if (userId == null) {
      throw Exception('Debes iniciar sesión.');
    }

    final now = DateTime.now();
    final startOfDay = DateTime(now.year, now.month, now.day);
    final startOfTomorrow = startOfDay.add(const Duration(days: 1));

    final entries = await _client
        .from('food_entries')
        .select('calories, protein, carbohydrates, fat')
        .eq('user_id', userId)
        .gte('consumed_at', startOfDay.toUtc().toIso8601String())
        .lt('consumed_at', startOfTomorrow.toUtc().toIso8601String());

    final totals = <String, double>{
      'entries_count': entries.length.toDouble(),
    };

    for (final column in ['calories', 'protein', 'carbohydrates', 'fat']) {
      double total = 0;
      var known = 0;

      for (final entry in entries) {
        final value = (entry[column] as num?)?.toDouble();
        if (value == null || !value.isFinite) continue;
        total += value;
        known++;
      }

      totals[column] = total;
      totals['${column}_coverage'] =
          entries.isEmpty ? 0 : known / entries.length;
    }

    return totals;
  }

  static Future<Map<String, double>> getTodayMicronutrients() async {
    final userId = _client.auth.currentUser?.id;

    if (userId == null) {
      throw Exception('Debes iniciar sesión.');
    }

    final now = DateTime.now();
    final startOfDay = DateTime(now.year, now.month, now.day);
    final startOfTomorrow = startOfDay.add(const Duration(days: 1));

    final entries = await _client
        .from('food_entries')
        .select('micronutrients')
        .eq('user_id', userId)
        .gte('consumed_at', startOfDay.toUtc().toIso8601String())
        .lt('consumed_at', startOfTomorrow.toUtc().toIso8601String());

    final totals = <String, double>{
      'entries_count': entries.length.toDouble(),
    };
    final coverage = <String, int>{};

    const trackedNutrients = [
      'fiber', 'iron', 'zinc', 'magnesium', 'vitaminC',
      'vitaminB12', 'vitaminA', 'calcium', 'potassium',
      'sodium', 'vitaminB9', 'vitaminD',
    ];

    for (final entry in entries) {
      final raw = entry['micronutrients'];
      if (raw is! Map) continue;

      for (final kv in raw.entries) {
        final numVal = kv.value is num
            ? (kv.value as num).toDouble()
            : double.tryParse(kv.value?.toString() ?? '');

        if (numVal == null || !numVal.isFinite) continue;

        final key = kv.key.toString();
        totals[key] = (totals[key] ?? 0) + numVal;
        coverage[key] = (coverage[key] ?? 0) + 1;
      }
    }

    for (final key in trackedNutrients) {
      totals['${key}_coverage'] =
          entries.isEmpty ? 0 : (coverage[key] ?? 0) / entries.length;
      totals.putIfAbsent(key, () => 0);
    }

    return totals;
  }

  static Future<List<Map<String, dynamic>>> getTodayEntries() async {
    final userId = _client.auth.currentUser?.id;

    if (userId == null) {
      throw Exception('Debes iniciar sesión.');
    }

    final now = DateTime.now();
    final startOfDay = DateTime(now.year, now.month, now.day);
    final startOfTomorrow = startOfDay.add(const Duration(days: 1));

    final entries = await _client
        .from('food_entries')
        .select(
          'id, food_name, quantity_grams, calories, protein, '
          'carbohydrates, fat, consumed_at',
        )
        .eq('user_id', userId)
        .gte('consumed_at', startOfDay.toUtc().toIso8601String())
        .lt('consumed_at', startOfTomorrow.toUtc().toIso8601String())
        .order('consumed_at', ascending: false);

    return List<Map<String, dynamic>>.from(entries);
  }

  static Future<void> deleteFoodEntry(String id) async {
    final userId = _client.auth.currentUser?.id;

    if (userId == null) {
      throw Exception('Debes iniciar sesión.');
    }

    await _client
        .from('food_entries')
        .delete()
        .eq('id', id)
        .eq('user_id', userId);
  }
}
