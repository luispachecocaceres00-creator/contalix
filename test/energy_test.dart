import 'package:flutter_test/flutter_test.dart';
import 'package:contalix/domain/energy.dart';

void main() {
  test('BMR hombre 30 a, 80 kg, 175 cm = 1748.75', () {
    final p = UserProfile(
        age: 30, sex: Sex.male, weightKg: 80, heightCm: 175,
        activity: ActivityLevel.sedentary);
    expect(basalMetabolicRate(p), closeTo(1748.75, 0.01));
  });

  test('BMR mujer 30 a, 60 kg, 165 cm = 1320.25', () {
    final p = UserProfile(
        age: 30, sex: Sex.female, weightKg: 60, heightCm: 165,
        activity: ActivityLevel.sedentary);
    expect(basalMetabolicRate(p), closeTo(1320.25, 0.01));
  });

  test('TDEE es un rango que contiene el valor central clásico', () {
    final p = UserProfile(
        age: 30, sex: Sex.male, weightKg: 80, heightCm: 175,
        activity: ActivityLevel.moderate);
    final r = totalDailyEnergyExpenditure(p);
    final classic = basalMetabolicRate(p) * ActivityLevel.moderate.factor;
    expect(r.low, lessThan(classic));
    expect(r.high, greaterThan(classic));
  });

  test('rechaza datos fuera de rango', () {
    expect(
        () => UserProfile(
            age: 10, sex: Sex.male, weightKg: 80, heightCm: 175,
            activity: ActivityLevel.light),
        throwsArgumentError);
  });

  test('margen del rango ~11,9 % para actividad moderada (cuadratura)', () {
    final p = UserProfile(
        age: 40, sex: Sex.male, weightKg: 82, heightCm: 175,
        activity: ActivityLevel.moderate);
    final r = totalDailyEnergyExpenditure(p);
    final central = basalMetabolicRate(p) * ActivityLevel.moderate.factor;
    expect((r.high - r.low) / 2 / central, closeTo(0.119, 0.001));
  });
}
