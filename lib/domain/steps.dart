import 'energy.dart';

/// Límite razonable de pasos en un día (coincide con la base de datos).
const int maxDailySteps = 200000;

/// Día local como AAAA-MM-DD.
String dayKey(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-'
    '${d.month.toString().padLeft(2, '0')}-'
    '${d.day.toString().padLeft(2, '0')}';

/// Estado del conteo del día. El sensor del celular entrega los pasos
/// acumulados desde el último arranque del teléfono; de ahí se calculan los
/// pasos de hoy.
class StepsState {
  const StepsState({
    required this.day,
    required this.baseline,
    required this.last,
    required this.accumulated,
  });

  /// Día local al que pertenece el conteo (AAAA-MM-DD).
  final String day;

  /// Lectura del sensor a partir de la cual se cuenta hoy.
  final int baseline;

  /// Última lectura del sensor vista.
  final int last;

  /// Pasos de hoy contados antes de un reinicio del teléfono.
  final int accumulated;

  /// Pasos de hoy, limitados a un máximo razonable.
  int get today {
    final n = accumulated + (last - baseline);
    if (n < 0) return 0;
    return n > maxDailySteps ? maxDailySteps : n;
  }

  Map<String, Object> toJson() => {
        'day': day,
        'baseline': baseline,
        'last': last,
        'accumulated': accumulated,
      };

  static StepsState? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final day = raw['day'];
    final baseline = raw['baseline'];
    final last = raw['last'];
    final acc = raw['accumulated'];
    if (day is! String || baseline is! int || last is! int || acc is! int) {
      return null;
    }
    return StepsState(
        day: day, baseline: baseline, last: last, accumulated: acc);
  }
}

/// Incorpora una lectura nueva del sensor.
///
/// - Primera vez: cuenta desde esta lectura.
/// - Día nuevo: los pasos desde la última lectura se cuentan en el día nuevo
///   (si el teléfono no se reinició); es una aproximación.
/// - Reinicio del teléfono (el sensor vuelve a cero): se conserva lo contado y
///   se sigue desde cero.
StepsState updateSteps(StepsState? prev, int sensor, DateTime now) {
  final today = dayKey(now);
  if (sensor < 0) {
    throw ArgumentError('Lectura de sensor negativa.');
  }
  if (prev == null) {
    return StepsState(day: today, baseline: sensor, last: sensor, accumulated: 0);
  }
  final rebooted = sensor < prev.last;
  if (prev.day != today) {
    return StepsState(
      day: today,
      baseline: rebooted ? 0 : prev.last,
      last: sensor,
      accumulated: 0,
    );
  }
  if (rebooted) {
    return StepsState(
      day: today,
      baseline: 0,
      last: sensor,
      accumulated: prev.accumulated + (prev.last - prev.baseline),
    );
  }
  return StepsState(
    day: today,
    baseline: prev.baseline,
    last: sensor,
    accumulated: prev.accumulated,
  );
}

/// Estimación orientativa a partir de los pasos del día.
/// Zancada ≈ 0,415 × estatura; gasto caminando ≈ 0,57 kcal por kg y km;
/// margen ±25 %. Solo informativa: no se suma al gasto diario total.
class StepsEstimate {
  const StepsEstimate(this.distanceKm, this.kcal);
  final double distanceKm;
  final Range kcal;
}

StepsEstimate estimateFromSteps(int steps, UserProfile p) {
  final safe = steps < 0 ? 0 : (steps > maxDailySteps ? maxDailySteps : steps);
  final strideM = p.heightCm * 0.415 / 100;
  final km = safe * strideM / 1000;
  final central = 0.57 * p.weightKg * km;
  return StepsEstimate(km, Range(central * 0.75, central * 1.25));
}
