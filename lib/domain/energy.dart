import 'dart:math';

/// Cálculo de gasto energético de Contalix.
/// Todo valor es una ESTIMACIÓN y se expone siempre como rango.

enum Sex { male, female }

enum ActivityLevel {
  sedentary(1.2),
  light(1.375),
  moderate(1.55),
  high(1.725);

  const ActivityLevel(this.factor);
  final double factor;
}

class Range {
  const Range(this.low, this.high) : assert(low <= high);
  final double low;
  final double high;

  double get mid => (low + high) / 2;

  @override
  String toString() => '${low.round()}–${high.round()}';
}

class UserProfile {
  UserProfile({
    required this.age,
    required this.sex,
    required this.weightKg,
    required this.heightCm,
    required this.activity,
  }) {
    if (age < 18 || age > 100) {
      throw ArgumentError('Edad fuera del rango soportado (18–100).');
    }
    if (weightKg < 30 || weightKg > 300) {
      throw ArgumentError('Peso fuera de rango (30–300 kg).');
    }
    if (heightCm < 120 || heightCm > 230) {
      throw ArgumentError('Altura fuera de rango (120–230 cm).');
    }
  }

  final int age;
  final Sex sex;
  final double weightKg;
  final double heightCm;
  final ActivityLevel activity;
}

/// Mifflin-St Jeor. Resultado puntual, sin incertidumbre.
double basalMetabolicRate(UserProfile p) {
  final base = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age;
  return p.sex == Sex.male ? base + 5 : base - 161;
}

/// Margen asumido para el metabolismo basal (±10 %).
/// Es una aproximación razonable, no un intervalo estadístico validado.
const double bmrUncertainty = 0.10;

/// Margen asumido para el factor de actividad habitual.
const double activityFactorMargin = 0.10;

/// Gasto energético total estimado a partir del nivel de actividad habitual.
/// Cuando existan pasos y ejercicio registrados, estos reemplazarán el factor
/// (no se suman) para evitar contar dos veces la misma actividad.
Range totalDailyEnergyExpenditure(UserProfile p) {
  final central = basalMetabolicRate(p) * p.activity.factor;
  // Errores independientes: se combinan en cuadratura, no se suman.
  final activityUncertainty = activityFactorMargin / p.activity.factor;
  final margin = sqrt(
      bmrUncertainty * bmrUncertainty + activityUncertainty * activityUncertainty);
  return Range(central * (1 - margin), central * (1 + margin));
}
