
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
  });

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

        // Normalizar unidades a gramos, miligramos o microgramos
        // según el nutriente que se esté buscando.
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
