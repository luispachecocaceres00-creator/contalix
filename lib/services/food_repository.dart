
import 'package:supabase_flutter/supabase_flutter.dart';
import '../domain/nutrition.dart';

class NutrientAmount {
  const NutrientAmount({
    required this.value,
    required this.unit,
  });

  final double value;
  final String unit;

  NutrientAmount multipliedBy(double factor) {
    return NutrientAmount(value: value * factor, unit: unit);
  }
}

class FoodNutrition {
  const FoodNutrition({
    required this.calories,
    required this.protein,
    required this.carbohydrates,
    required this.fat,
    required this.micronutrients,
  });

  final double calories;
  final double protein;
  final double carbohydrates;
  final double fat;
  final Map<String, NutrientAmount> micronutrients;

  FoodNutrition forGrams(double grams) {
    final factor = grams / 100;

    return FoodNutrition(
      calories: calories * factor,
      protein: protein * factor,
      carbohydrates: carbohydrates * factor,
      fat: fat * factor,
      micronutrients: micronutrients.map(
        (key, value) => MapEntry(key, value.multipliedBy(factor)),
      ),
    );
  }
}

class FoodItem {
  const FoodItem({
    required this.fdcId,
    required this.name,
    required this.dataType,
    required this.nutrition,
    this.prediction,
  });

  final int? fdcId;
  final String name;
  final String dataType;
  final FoodNutrition nutrition;

  // Si existe, esta predicción tiene prioridad sobre la consulta USDA.
  final Nutrition? prediction;

  bool get hasPrediction => prediction != null;

  factory FoodItem.fromUsda(Map<String, dynamic> json) {
    final nutrients = (json['foodNutrients'] as List? ?? [])
        .whereType<Map>()
        .map((item) => Map<String, dynamic>.from(item))
        .toList();

    double getValue(int id) {
      for (final item in nutrients) {
        if ((item['nutrientId'] as num?)?.toInt() == id) {
          return (item['value'] as num?)?.toDouble() ?? 0;
        }
      }
      return 0;
    }

    final micronutrients = <String, NutrientAmount>{};

    const nutrientNames = <int, String>{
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
      1175: 'Vitamina B6',
      1178: 'Vitamina B12',
      1190: 'Folato',
      1106: 'Vitamina A',
      1109: 'Vitamina E',
      1185: 'Vitamina K',
    };

    for (final item in nutrients) {
      final id = (item['nutrientId'] as num?)?.toInt();
      if (id == null || !nutrientNames.containsKey(id)) continue;

      final value = (item['value'] as num?)?.toDouble();
      if (value == null) continue;

      micronutrients[nutrientNames[id]!] = NutrientAmount(
        value: value,
        unit: (item['unitName'] ?? 'mg').toString(),
      );
    }

    final kcal = getValue(1008);
    final energy = kcal > 0 ? kcal : getValue(1062) / 4.184;

    final rawPrediction = json['prediction'];
    final prediction = rawPrediction is Map
        ? Nutrition.fromPrediction(
            Map<String, dynamic>.from(rawPrediction),
          )
        : null;

    final rawFdcId = (json['fdcId'] as num?)?.toInt();

    return FoodItem(
      fdcId: rawFdcId != null && rawFdcId > 0 ? rawFdcId : null,
      name: (json['displayName'] ?? json['description'] ?? 'Alimento')
          .toString(),
      dataType: (json['dataType'] ?? '').toString(),
      nutrition: FoodNutrition(
        calories: energy,
        protein: getValue(1003),
        carbohydrates: getValue(1005),
        fat: getValue(1004),
        micronutrients: micronutrients,
      ),
      prediction: prediction,
    );
  }
}

class FoodRepository {
  static SupabaseClient get _client => Supabase.instance.client;

  static Future<List<FoodItem>> search(String query) async {
    final cleanQuery = query.trim();
    if (cleanQuery.length < 2) return [];

    final response = await _client.functions.invoke(
      'buscar-alimentos',
      body: {'query': cleanQuery},
    );

    if (response.status != 200) {
      throw Exception('No se pudieron buscar los alimentos.');
    }

    final data = response.data;
    if (data is! Map || data['foods'] is! List) {
      throw Exception('Respuesta nutricional no válida.');
    }

    return (data['foods'] as List)
        .whereType<Map>()
        .map(
          (item) => FoodItem.fromUsda(
            Map<String, dynamic>.from(item),
          ),
        )
        .toList();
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
    if (data is! Map || data['foodNutrients'] is! List) {
      throw Exception('Los datos nutricionales no son válidos.');
    }

    return Map<String, dynamic>.from(data);
  }

  static Future<Nutrition> getNutrition(int fdcId) async {
    final details = await getDetails(fdcId);
    return Nutrition.fromUsda(details);
  }

  // Prioriza la predicción de Contalix si la búsqueda la proporciona.
  // Si no existe, utiliza el detalle original de USDA.
  static Future<Nutrition> getNutritionForFood(FoodItem food) async {
    if (food.prediction != null) {
      return food.prediction!;
    }

    final id = food.fdcId;
    if (id == null) {
      throw Exception('Este alimento no tiene datos nutricionales disponibles.');
    }

    return getNutrition(id);
  }

  static Future<void> saveFoodEntry({
    required String foodName,
    required int? fdcId,
    required double quantityGrams,
    required Nutrition nutrition,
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

    await _client.from('food_entries').insert({
      'user_id': userId,
      'food_name': foodName,
      'source': nutrition.isEstimated ? 'estimate' : 'usda',
      'fdc_id': fdcId,
      'quantity_grams': quantityGrams,
      'calories': scale(nutrition.calories),
      'protein': scale(nutrition.protein),
      'carbohydrates': scale(nutrition.carbohydrates),
      'fat': scale(nutrition.fat),
      'micronutrients': {
        'fiber': scale(nutrition.fiber),
        'iron': scale(nutrition.iron),
        'zinc': scale(nutrition.zinc),
        'magnesium': scale(nutrition.magnesium),
        'vitaminC': scale(nutrition.vitaminC),
        'vitaminB12': scale(nutrition.vitaminB12),
        'vitaminA': scale(nutrition.vitaminA),
        'calcium': scale(nutrition.calcium),
        'potassium': scale(nutrition.potassium),
        'sodium': scale(nutrition.sodium),
      },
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

    double sum(String column) {
      return entries.fold<double>(
        0,
        (total, entry) =>
            total + ((entry[column] as num?)?.toDouble() ?? 0),
      );
    }

    return {
      'calories': sum('calories'),
      'protein': sum('protein'),
      'carbohydrates': sum('carbohydrates'),
      'fat': sum('fat'),
    };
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
