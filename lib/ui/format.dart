import '../domain/energy.dart';

/// 2060 -> "2.060"
String formatKcal(double n) => n
    .round()
    .toString()
    .replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (m) => '.');

String formatRange(Range r) => '${formatKcal(r.low)}–${formatKcal(r.high)}';

String activityTitle(ActivityLevel a) => switch (a) {
      ActivityLevel.sedentary => 'Sedentario',
      ActivityLevel.light => 'Ligero',
      ActivityLevel.moderate => 'Moderado',
      ActivityLevel.high => 'Alto',
    };

String activityDescription(ActivityLevel a) => switch (a) {
      ActivityLevel.sedentary => 'Trabajo sentado, casi sin ejercicio',
      ActivityLevel.light => 'Ejercicio 1 a 3 días por semana',
      ActivityLevel.moderate => 'Ejercicio 3 a 5 días por semana',
      ActivityLevel.high => 'Ejercicio 6 a 7 días o trabajo físico',
    };
