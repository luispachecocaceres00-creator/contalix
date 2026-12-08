
class NutrientRange {
  final double low;
  final double high;

  const NutrientRange({
    required this.low,
    required this.high,
  });

  double get midpoint => (low + high) / 2;
}

class Nutrition {
  final double? calories;
  final double? protein;
  final double? carbohydrates;
  final double? fat;
  final double? fiber;
  final double? iron;
  final double? zinc;
  final double? magnesium;
  final double? vitaminC;
  final double? vitaminB12;
  final double? vitaminA;
  final double? calcium;
  final double? potassium;
  final double? sodium;

  final Map<String, NutrientRange> ranges;
  final bool isEstimated;

  const Nutrition({
    this.calories,
    this.protein,
    this.carbohydrates,
    this.fat,
    this.fiber,
    this.iron,
    this.zinc,
    this.magnesium,
    this.vitaminC,
    this.vitaminB12,
    this.vitaminA,
    this.calcium,
    this.potassium,
    this.sodium,
    this.ranges = const {},
    this.isEstimated = false,
  });

  factory Nutrition.fromPrediction(Map<String, dynamic> json) {
    double? number(dynamic value) {
      if (value is num) return value.toDouble();
      return double.tryParse(value?.toString() ?? '');
    }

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
      final low = number(range['low']);
      final high = number(range['high']);

      if (low == null || high == null || low > high) continue;

      parsedRanges[entry.key] = NutrientRange(
        low: low,
        high: high,
      );
    }

    return Nutrition(
      calories: number(values['calories']),
      protein: number(values['protein']),
      carbohydrates: number(values['carbohydrates']),
      fat: number(values['fat']),
      fiber: number(values['fiber']),
      iron: number(values['iron']),
      zinc: number(values['zinc']),
      magnesium: number(values['magnesium']),
      vitaminC: number(values['vitaminC']),
      vitaminB12: number(values['vitaminB12']),
      vitaminA: number(values['vitaminA']),
      calcium: number(values['calcium']),
      potassium: number(values['potassium']),
      sodium: number(values['sodium']),
      ranges: parsedRanges,
      isEstimated: true,
    );
  }

  factory Nutrition.fromUsda(Map<String, dynamic> food) {
    final nutrients = food['foodNutrients'];

    if (nutrients is! List) {
      throw Exception('USDA no entregó nutrientes válidos.');
    }

    double? findValue(List<String> names) {
      for (final item in nutrients) {
        if (item is! Map) continue;

        final nutrient = item['nutrient'];
        final name = (
          item['nutrientName'] ??
          (nutrient is Map ? nutrient['name'] : null) ??
          ''
        ).toString().toLowerCase();

        final amount = item['amount'] ?? item['value'];
        final unit = (
          item['unitName'] ??
          (nutrient is Map ? nutrient['unitName'] : null) ??
          ''
        ).toString().toLowerCase();

        if (!names.any((n) => name.contains(n))) continue;

        final value = double.tryParse(amount?.toString() ?? '');
        if (value == null) continue;

        if (names.contains('energy')) {
          if (unit == 'kcal') return value;
          if (unit == 'kj') return value / 4.184;
        }

        if (names.contains('iron') ||
            names.contains('zinc') ||
            names.contains('magnesium') ||
            names.contains('calcium') ||
            names.contains('potassium') ||
            names.contains('sodium') ||
            names.contains('vitamin c')) {
          if (unit == 'mg') return value;
          if (unit == 'µg' || unit == 'ug') return value / 1000;
          if (unit == 'g') return value * 1000;
        }

        if (names.contains('vitamin b-12') ||
            names.contains('vitamin a')) {
          if (unit == 'µg' || unit == 'ug') return value;
          if (unit == 'mg') return value * 1000;
        }

        if (unit == 'g') return value;
      }

      return null;
    }

    return Nutrition(
      calories: findValue(['energy']),
      protein: findValue(['protein']),
      carbohydrates: findValue(['carbohydrate']),
      fat: findValue(['total lipid']),
      fiber: findValue(['fiber']),
      iron: findValue(['iron']),
      zinc: findValue(['zinc']),
      magnesium: findValue(['magnesium']),
      vitaminC: findValue(['vitamin c']),
      vitaminB12: findValue(['vitamin b-12']),
      vitaminA: findValue(['vitamin a']),
      calcium: findValue(['calcium']),
      potassium: findValue(['potassium']),
      sodium: findValue(['sodium']),
    );
  }
}
