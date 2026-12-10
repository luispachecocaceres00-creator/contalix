class NutrientRange {
  final double low;
  final double high;

  const NutrientRange({
    required this.low,
    required this.high,
  });

  double get midpoint => (low + high) / 2;

  NutrientRange scaled(double factor) {
    return NutrientRange(low: low * factor, high: high * factor);
  }
}

class Nutrition {
  // Macronutrientes (por 100 g de referencia salvo tras forGrams).
  final double? calories;
  final double? protein;
  final double? carbohydrates;
  final double? fat;
  final double? saturatedFat;
  final double? monounsaturatedFat;
  final double? polyunsaturatedFat;
  final double? fiber;
  final double? sugars;
  final double? cholesterol;
  final double? salt;

  // Minerales.
  final double? sodium;
  final double? potassium;
  final double? calcium;
  final double? iron;
  final double? magnesium;
  final double? zinc;
  final double? phosphorus;
  final double? copper;
  final double? manganese;
  final double? selenium;

  // Vitaminas.
  final double? vitaminA;
  final double? vitaminC;
  final double? vitaminD;
  final double? vitaminE;
  final double? vitaminK;
  final double? vitaminB1;
  final double? vitaminB2;
  final double? vitaminB3;
  final double? vitaminB5;
  final double? vitaminB6;
  final double? vitaminB9;
  final double? vitaminB12;

  final Map<String, double> extraNutrients;
  final Map<String, NutrientRange> ranges;
  final bool isEstimated;

  // Trazabilidad y procedencia.
  final String? source;
  final String? sourceId;
  final String? sourceDescription;
  final String? preparationState;
  final String referenceUnit;
  final String? updatedAt;

  const Nutrition({
    this.calories,
    this.protein,
    this.carbohydrates,
    this.fat,
    this.saturatedFat,
    this.monounsaturatedFat,
    this.polyunsaturatedFat,
    this.fiber,
    this.sugars,
    this.cholesterol,
    this.salt,
    this.sodium,
    this.potassium,
    this.calcium,
    this.iron,
    this.magnesium,
    this.zinc,
    this.phosphorus,
    this.copper,
    this.manganese,
    this.selenium,
    this.vitaminA,
    this.vitaminC,
    this.vitaminD,
    this.vitaminE,
    this.vitaminK,
    this.vitaminB1,
    this.vitaminB2,
    this.vitaminB3,
    this.vitaminB5,
    this.vitaminB6,
    this.vitaminB9,
    this.vitaminB12,
    this.extraNutrients = const {},
    this.ranges = const {},
    this.isEstimated = false,
    this.source,
    this.sourceId,
    this.sourceDescription,
    this.preparationState,
    this.referenceUnit = '100 g',
    this.updatedAt,
  });

  double? get folate => vitaminB9;

  /// Calcula los nutrientes proporcionalmente a [grams] sobre base de 100 g.
  Nutrition forGrams(double grams) {
    if (grams <= 0) {
      throw ArgumentError('La cantidad debe ser mayor que cero.');
    }
    final factor = grams / 100.0;
    double? scale(double? v) => v == null ? null : v * factor;

    return Nutrition(
      calories: scale(calories),
      protein: scale(protein),
      carbohydrates: scale(carbohydrates),
      fat: scale(fat),
      saturatedFat: scale(saturatedFat),
      monounsaturatedFat: scale(monounsaturatedFat),
      polyunsaturatedFat: scale(polyunsaturatedFat),
      fiber: scale(fiber),
      sugars: scale(sugars),
      cholesterol: scale(cholesterol),
      salt: scale(salt),
      sodium: scale(sodium),
      potassium: scale(potassium),
      calcium: scale(calcium),
      iron: scale(iron),
      magnesium: scale(magnesium),
      zinc: scale(zinc),
      phosphorus: scale(phosphorus),
      copper: scale(copper),
      manganese: scale(manganese),
      selenium: scale(selenium),
      vitaminA: scale(vitaminA),
      vitaminC: scale(vitaminC),
      vitaminD: scale(vitaminD),
      vitaminE: scale(vitaminE),
      vitaminK: scale(vitaminK),
      vitaminB1: scale(vitaminB1),
      vitaminB2: scale(vitaminB2),
      vitaminB3: scale(vitaminB3),
      vitaminB5: scale(vitaminB5),
      vitaminB6: scale(vitaminB6),
      vitaminB9: scale(vitaminB9),
      vitaminB12: scale(vitaminB12),
      extraNutrients: extraNutrients.map(
        (k, v) => MapEntry(k, v * factor),
      ),
      ranges: ranges.map(
        (k, r) => MapEntry(k, r.scaled(factor)),
      ),
      isEstimated: isEstimated,
      source: source,
      sourceId: sourceId,
      sourceDescription: sourceDescription,
      preparationState: preparationState,
      referenceUnit: '${grams.toStringAsFixed(grams % 1 == 0 ? 0 : 1)} g',
      updatedAt: updatedAt,
    );
  }

  /// Serializa micronutrientes y fracciones lipídicas/azúcares escalados a [grams].
  /// Conserva todas las claves previas de Contalix para compatibilidad con food_entries.
  Map<String, double?> toMicronutrientsMap({double grams = 100}) {
    final factor = grams / 100.0;
    double? scale(double? v) => v == null ? null : v * factor;

    final map = <String, double?>{
      // Claves originales de Contalix:
      'fiber': scale(fiber),
      'iron': scale(iron),
      'zinc': scale(zinc),
      'magnesium': scale(magnesium),
      'vitaminC': scale(vitaminC),
      'vitaminB12': scale(vitaminB12),
      'vitaminA': scale(vitaminA),
      'calcium': scale(calcium),
      'potassium': scale(potassium),
      'sodium': scale(sodium),
      // Fracciones adicionales de macronutrientes:
      'saturatedFat': scale(saturatedFat),
      'monounsaturatedFat': scale(monounsaturatedFat),
      'polyunsaturatedFat': scale(polyunsaturatedFat),
      'sugars': scale(sugars),
      'cholesterol': scale(cholesterol),
      'salt': scale(salt),
      // Minerales adicionales:
      'phosphorus': scale(phosphorus),
      'copper': scale(copper),
      'manganese': scale(manganese),
      'selenium': scale(selenium),
      // Vitaminas adicionales:
      'vitaminD': scale(vitaminD),
      'vitaminE': scale(vitaminE),
      'vitaminK': scale(vitaminK),
      'vitaminB1': scale(vitaminB1),
      'vitaminB2': scale(vitaminB2),
      'vitaminB3': scale(vitaminB3),
      'vitaminB5': scale(vitaminB5),
      'vitaminB6': scale(vitaminB6),
      'vitaminB9': scale(vitaminB9),
    };

    for (final entry in extraNutrients.entries) {
      map.putIfAbsent(entry.key, () => entry.value * factor);
    }

    map.removeWhere((key, value) => value == null);

    return map;
  }

  static double? _parseNum(dynamic value) {
    if (value is num) return value.toDouble();
    return double.tryParse(value?.toString() ?? '');
  }

  factory Nutrition.fromCatalogMap(
    Map<String, dynamic> values, {
    String? source,
    String? sourceId,
    String? sourceDescription,
    String? preparationState,
    String referenceUnit = '100 g',
    String? updatedAt,
  }) {
    return Nutrition(
      calories: _parseNum(values['calories']),
      protein: _parseNum(values['protein']),
      carbohydrates: _parseNum(values['carbohydrates']),
      fat: _parseNum(values['fat']),
      saturatedFat: _parseNum(values['saturatedFat']),
      monounsaturatedFat: _parseNum(values['monounsaturatedFat']),
      polyunsaturatedFat: _parseNum(values['polyunsaturatedFat']),
      fiber: _parseNum(values['fiber']),
      sugars: _parseNum(values['sugars']),
      cholesterol: _parseNum(values['cholesterol']),
      salt: _parseNum(values['salt']),
      sodium: _parseNum(values['sodium']),
      potassium: _parseNum(values['potassium']),
      calcium: _parseNum(values['calcium']),
      iron: _parseNum(values['iron']),
      magnesium: _parseNum(values['magnesium']),
      zinc: _parseNum(values['zinc']),
      phosphorus: _parseNum(values['phosphorus']),
      copper: _parseNum(values['copper']),
      manganese: _parseNum(values['manganese']),
      selenium: _parseNum(values['selenium']),
      vitaminA: _parseNum(values['vitaminA']),
      vitaminC: _parseNum(values['vitaminC']),
      vitaminD: _parseNum(values['vitaminD']),
      vitaminE: _parseNum(values['vitaminE']),
      vitaminK: _parseNum(values['vitaminK']),
      vitaminB1: _parseNum(values['vitaminB1']),
      vitaminB2: _parseNum(values['vitaminB2']),
      vitaminB3: _parseNum(values['vitaminB3']),
      vitaminB5: _parseNum(values['vitaminB5']),
      vitaminB6: _parseNum(values['vitaminB6']),
      vitaminB9: _parseNum(values['vitaminB9'] ?? values['folate']),
      vitaminB12: _parseNum(values['vitaminB12']),
      isEstimated: false,
      source: source,
      sourceId: sourceId,
      sourceDescription: sourceDescription,
      preparationState: preparationState,
      referenceUnit: referenceUnit,
      updatedAt: updatedAt,
    );
  }

  factory Nutrition.fromPrediction(Map<String, dynamic> json) {
    final values = json['values'] is Map
        ? Map<String, dynamic>.from(json['values'])
        : <String, dynamic>{};

    final rawRanges = json['ranges'] is Map
        ? Map<String, dynamic>.from(json['ranges'])
        : <String, dynamic>{};

    final parsedRanges = <String, NutrientRange>{};

    for (final entry in rawRanges.entries) {
      if (entry.value is! Map) continue;

      final range = Map<String, dynamic>.from(entry.value);
      final low = _parseNum(range['low']);
      final high = _parseNum(range['high']);

      if (low == null || high == null || low > high) continue;

      parsedRanges[entry.key] = NutrientRange(
        low: low,
        high: high,
      );
    }

    return Nutrition(
      calories: _parseNum(values['calories']),
      protein: _parseNum(values['protein']),
      carbohydrates: _parseNum(values['carbohydrates']),
      fat: _parseNum(values['fat']),
      saturatedFat: _parseNum(values['saturatedFat']),
      monounsaturatedFat: _parseNum(values['monounsaturatedFat']),
      polyunsaturatedFat: _parseNum(values['polyunsaturatedFat']),
      fiber: _parseNum(values['fiber']),
      sugars: _parseNum(values['sugars']),
      cholesterol: _parseNum(values['cholesterol']),
      salt: _parseNum(values['salt']),
      sodium: _parseNum(values['sodium']),
      potassium: _parseNum(values['potassium']),
      calcium: _parseNum(values['calcium']),
      iron: _parseNum(values['iron']),
      magnesium: _parseNum(values['magnesium']),
      zinc: _parseNum(values['zinc']),
      phosphorus: _parseNum(values['phosphorus']),
      copper: _parseNum(values['copper']),
      manganese: _parseNum(values['manganese']),
      selenium: _parseNum(values['selenium']),
      vitaminA: _parseNum(values['vitaminA']),
      vitaminC: _parseNum(values['vitaminC']),
      vitaminD: _parseNum(values['vitaminD']),
      vitaminE: _parseNum(values['vitaminE']),
      vitaminK: _parseNum(values['vitaminK']),
      vitaminB1: _parseNum(values['vitaminB1']),
      vitaminB2: _parseNum(values['vitaminB2']),
      vitaminB3: _parseNum(values['vitaminB3']),
      vitaminB5: _parseNum(values['vitaminB5']),
      vitaminB6: _parseNum(values['vitaminB6']),
      vitaminB9: _parseNum(values['vitaminB9'] ?? values['folate']),
      vitaminB12: _parseNum(values['vitaminB12']),
      ranges: parsedRanges,
      isEstimated: true,
      source: 'Estimación Contalix',
    );
  }

  factory Nutrition.fromUsda(Map<String, dynamic> food) {
    final nutrients = food['foodNutrients'];

    if (nutrients is! List) {
      throw Exception('USDA no entregó nutrientes válidos.');
    }

    double? findByIdOrName({
      List<int> ids = const [],
      List<String> names = const [],
      required String targetUnit,
    }) {
      for (final item in nutrients) {
        if (item is! Map) continue;

        final nutrient = item['nutrient'];
        final id = (item['nutrientId'] as num?)?.toInt() ??
            (nutrient is Map ? (nutrient['id'] as num?)?.toInt() : null);

        final name = (item['nutrientName'] ??
                (nutrient is Map ? nutrient['name'] : null) ??
                '')
            .toString()
            .toLowerCase();

        final amount = item['amount'] ?? item['value'];
        final unit = (item['unitName'] ??
                (nutrient is Map ? nutrient['unitName'] : null) ??
                '')
            .toString()
            .toLowerCase();

        final matchedById = id != null && ids.contains(id);
        final matchedByName = names.any((n) => name.contains(n));
        if (!matchedById && !matchedByName) continue;

        final value = double.tryParse(amount?.toString() ?? '');
        if (value == null) continue;

        if (targetUnit == 'kcal') {
          if (unit == 'kcal') return value;
          if (unit == 'kj') return value / 4.184;
          continue;
        }
        if (targetUnit == 'g') {
          if (unit == 'g') return value;
          if (unit == 'mg') return value / 1000;
          continue;
        }
        if (targetUnit == 'mg') {
          if (unit == 'mg') return value;
          if (unit == 'µg' || unit == 'ug' || unit == 'mcg') {
            return value / 1000;
          }
          if (unit == 'g') return value * 1000;
          continue;
        }
        if (targetUnit == 'µg') {
          if (unit == 'µg' || unit == 'ug' || unit == 'mcg') return value;
          if (unit == 'mg') return value * 1000;
          continue;
        }
      }

      return null;
    }

    final rawFdcId = (food['fdcId'] as num?)?.toInt();

    return Nutrition(
      calories: findByIdOrName(
        ids: const [1008, 1062],
        names: const ['energy'],
        targetUnit: 'kcal',
      ),
      protein: findByIdOrName(
        ids: const [1003],
        names: const ['protein'],
        targetUnit: 'g',
      ),
      carbohydrates: findByIdOrName(
        ids: const [1005],
        names: const ['carbohydrate'],
        targetUnit: 'g',
      ),
      fat: findByIdOrName(
        ids: const [1004],
        names: const ['total lipid'],
        targetUnit: 'g',
      ),
      saturatedFat: findByIdOrName(
        ids: const [1258],
        names: const ['fatty acids, total saturated'],
        targetUnit: 'g',
      ),
      monounsaturatedFat: findByIdOrName(
        ids: const [1292],
        names: const ['fatty acids, total monounsaturated'],
        targetUnit: 'g',
      ),
      polyunsaturatedFat: findByIdOrName(
        ids: const [1293],
        names: const ['fatty acids, total polyunsaturated'],
        targetUnit: 'g',
      ),
      fiber: findByIdOrName(
        ids: const [1079],
        names: const ['fiber'],
        targetUnit: 'g',
      ),
      sugars: findByIdOrName(
        ids: const [2000],
        names: const ['sugars, total'],
        targetUnit: 'g',
      ),
      cholesterol: findByIdOrName(
        ids: const [1253],
        names: const ['cholesterol'],
        targetUnit: 'mg',
      ),
      sodium: findByIdOrName(
        ids: const [1093],
        names: const ['sodium'],
        targetUnit: 'mg',
      ),
      potassium: findByIdOrName(
        ids: const [1092],
        names: const ['potassium'],
        targetUnit: 'mg',
      ),
      calcium: findByIdOrName(
        ids: const [1087],
        names: const ['calcium'],
        targetUnit: 'mg',
      ),
      iron: findByIdOrName(
        ids: const [1089],
        names: const ['iron'],
        targetUnit: 'mg',
      ),
      magnesium: findByIdOrName(
        ids: const [1090],
        names: const ['magnesium'],
        targetUnit: 'mg',
      ),
      zinc: findByIdOrName(
        ids: const [1095],
        names: const ['zinc'],
        targetUnit: 'mg',
      ),
      phosphorus: findByIdOrName(
        ids: const [1091],
        names: const ['phosphorus'],
        targetUnit: 'mg',
      ),
      copper: findByIdOrName(
        ids: const [1098],
        names: const ['copper'],
        targetUnit: 'mg',
      ),
      manganese: findByIdOrName(
        ids: const [1101],
        names: const ['manganese'],
        targetUnit: 'mg',
      ),
      selenium: findByIdOrName(
        ids: const [1103],
        names: const ['selenium'],
        targetUnit: 'µg',
      ),
      vitaminA: findByIdOrName(
        ids: const [1106],
        names: const ['vitamin a, rae', 'vitamin a'],
        targetUnit: 'µg',
      ),
      vitaminC: findByIdOrName(
        ids: const [1162],
        names: const ['vitamin c'],
        targetUnit: 'mg',
      ),
      vitaminD: findByIdOrName(
        ids: const [1114],
        names: const ['vitamin d (d2 + d3)', 'vitamin d'],
        targetUnit: 'µg',
      ),
      vitaminE: findByIdOrName(
        ids: const [1109],
        names: const ['vitamin e (alpha-tocopherol)', 'vitamin e'],
        targetUnit: 'mg',
      ),
      vitaminK: findByIdOrName(
        ids: const [1185],
        names: const ['vitamin k (phylloquinone)', 'vitamin k'],
        targetUnit: 'µg',
      ),
      vitaminB1: findByIdOrName(
        ids: const [1165],
        names: const ['thiamin'],
        targetUnit: 'mg',
      ),
      vitaminB2: findByIdOrName(
        ids: const [1166],
        names: const ['riboflavin'],
        targetUnit: 'mg',
      ),
      vitaminB3: findByIdOrName(
        ids: const [1167],
        names: const ['niacin'],
        targetUnit: 'mg',
      ),
      vitaminB5: findByIdOrName(
        ids: const [1170],
        names: const ['pantothenic acid'],
        targetUnit: 'mg',
      ),
      vitaminB6: findByIdOrName(
        ids: const [1175],
        names: const ['vitamin b-6'],
        targetUnit: 'mg',
      ),
      vitaminB9: findByIdOrName(
        ids: const [1190, 1177],
        names: const ['folate, dfe', 'folate, total', 'folate'],
        targetUnit: 'µg',
      ),
      vitaminB12: findByIdOrName(
        ids: const [1178],
        names: const ['vitamin b-12'],
        targetUnit: 'µg',
      ),
      source: (food['dataType'] ?? 'USDA FoodData Central').toString(),
      sourceId: rawFdcId != null ? rawFdcId.toString() : null,
      sourceDescription: food['description']?.toString(),
    );
  }
}
