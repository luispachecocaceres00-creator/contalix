import 'package:flutter_test/flutter_test.dart';
import 'package:contalix/domain/energy.dart';
import 'package:contalix/domain/steps.dart';

void main() {
  final morning = DateTime(2026, 12, 27, 8);
  final evening = DateTime(2026, 12, 27, 20);
  final nextDay = DateTime(2026, 12, 28, 9);

  test('la primera lectura cuenta desde cero', () {
    final s = updateSteps(null, 5000, morning);
    expect(s.today, 0);
  });

  test('los pasos del día son la diferencia con la primera lectura', () {
    var s = updateSteps(null, 5000, morning);
    s = updateSteps(s, 11200, evening);
    expect(s.today, 6200);
  });

  test('un día nuevo parte de la última lectura', () {
    var s = updateSteps(null, 5000, morning);
    s = updateSteps(s, 11200, evening);
    s = updateSteps(s, 11700, nextDay);
    expect(s.day, '2026-12-28');
    expect(s.today, 500);
  });

  test('tras reiniciar el teléfono se conserva lo contado', () {
    var s = updateSteps(null, 5000, morning);
    s = updateSteps(s, 8000, morning.add(const Duration(hours: 2)));
    s = updateSteps(s, 300, evening);
    expect(s.today, 3300);
  });

  test('un reinicio en un día nuevo cuenta desde cero', () {
    var s = updateSteps(null, 5000, morning);
    s = updateSteps(s, 8000, evening);
    s = updateSteps(s, 200, nextDay);
    expect(s.today, 200);
  });

  test('rechaza lecturas negativas', () {
    expect(() => updateSteps(null, -1, morning), throwsArgumentError);
  });

  test('guardar y leer el estado no cambia nada', () {
    final s = updateSteps(updateSteps(null, 100, morning), 900, evening);
    final back = StepsState.fromJson(s.toJson());
    expect(back, isNotNull);
    expect(back!.today, s.today);
    expect(back.day, s.day);
    expect(StepsState.fromJson('basura'), isNull);
    expect(StepsState.fromJson({'day': 5}), isNull);
  });

  test('estimación: 10.000 pasos, 175 cm, 75 kg ≈ 7,3 km', () {
    final p = UserProfile(
        age: 35, sex: Sex.male, weightKg: 75, heightCm: 175,
        activity: ActivityLevel.light);
    final e = estimateFromSteps(10000, p);
    expect(e.distanceKm, closeTo(7.2625, 0.001));
    expect(e.kcal.low, lessThan(e.kcal.high));
    expect(e.kcal.mid, closeTo(0.57 * 75 * 7.2625, 0.5));
  });
}
