import 'package:flutter_test/flutter_test.dart';
import 'package:contalix/domain/energy.dart';
import 'package:contalix/ui/format.dart';

void main() {
  test('formatKcal agrega separador de miles', () {
    expect(formatKcal(2060), '2.060');
    expect(formatKcal(999), '999');
    expect(formatKcal(1234567), '1.234.567');
  });

  test('formatRange', () {
    expect(formatRange(const Range(2388, 3033)), '2.388–3.033');
  });
}
