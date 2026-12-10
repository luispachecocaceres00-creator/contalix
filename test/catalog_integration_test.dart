import 'package:contalix/domain/food_catalog.dart';
import 'package:contalix/domain/nutrition.dart';
import 'package:contalix/services/food_repository.dart';
import 'package:flutter_test/flutter_test.dart';

/// Fila plana tal como la devuelve PostgREST / search_foods_v2.
Map<String, dynamic> flatRow({
  String id = 'usda-171477',
  String nameEs = 'Pechuga de pollo cruda',
  dynamic calories = 120,
}) =>
    {
      'id': id,
      'canonical_key': 'usda-fdc-171477',
      'name': nameEs,
      'name_es': nameEs,
      'original_name': 'Chicken, breast, raw',
      'category': 'carnes',
      'subcategory': 'pollo',
      'variety': 'Pechuga',
      'preparation_state': 'raw',
      'preparation_label': 'Crudo',
      'source': 'USDA FoodData Central (SR Legacy)',
      'source_id': '171477',
      'fdc_id': 171477,
      'source_description': 'Chicken, breast, raw',
      'reference_unit': 'g',
      'reference_amount': '100.00', // PostgREST puede devolver numeric como texto
      'calories': calories,
      'protein': '22.500',
      'carbohydrates': 0,
      'fat': 2.62,
      'saturated_fat': null,
      'fiber': null,
      'micronutrients': {'iron': 0.37, 'sodium': '45', 'cholesterol': 73},
      'portions': [
        {'label': '100 g', 'grams': 100}
      ],
      'is_proxy_data': false,
    };

void main() {
  group('Interpretación de filas del catálogo (RPC de respaldo)', () {
    test('fila plana: conserva calorías y macros (antes quedaban en null)', () {
      final food = FoodItem.fromCatalogJson(flatRow());
      final n = food.fullNutrition!;
      expect(food.name, 'Pechuga de pollo cruda'); // español, no el original
      expect(n.calories, 120);
      expect(n.protein, 22.5); // texto numérico
      expect(n.fat, 2.62);
      expect(n.iron, 0.37);
      expect(n.sodium, 45);
      expect(food.preparationState, PreparationState.raw);
    });

    test('0 real se conserva y nutriente ausente sigue siendo null', () {
      final n = FoodItem.fromCatalogJson(flatRow()).fullNutrition!;
      expect(n.carbohydrates, 0);
      expect(n.fiber, isNull);
      expect(n.saturatedFat, isNull);
      expect(n.vitaminC, isNull);
    });

    test('calorías ausentes no se convierten en 0', () {
      final n = FoodItem.fromCatalogJson(flatRow(calories: null)).fullNutrition!;
      expect(n.calories, isNull);
    });

    test('formato de la Edge Function (nutrition) y fila plana dan lo mismo', () {
      final fromRow = FoodItem.fromCatalogJson(flatRow()).fullNutrition!;
      final fromApi = FoodItem.fromUsda({
        'id': 'usda-171477',
        'displayName': 'Pechuga de pollo cruda',
        'source': 'USDA',
        'preparationState': 'raw',
        'nutrition': {
          'calories': 120,
          'protein': 22.5,
          'carbohydrates': 0,
          'fat': 2.62,
          'iron': 0.37,
          'sodium': 45,
        },
      }).fullNutrition!;
      expect(fromApi.calories, fromRow.calories);
      expect(fromApi.protein, fromRow.protein);
      expect(fromApi.sodium, fromRow.sodium);
    });

    test('estado as_sold se reconoce; códigos raros caen en unknown', () {
      expect(PreparationState.fromCode('as_sold'), PreparationState.asSold);
      expect(PreparationState.fromCode('???'), PreparationState.unknown);
    });

    test('isProxyData se lee de la fila', () {
      final row = flatRow()..['is_proxy_data'] = true;
      expect(FoodItem.fromCatalogJson(row).isProxyData, isTrue);
    });
  });

  group('Cálculo nutricional por cantidad', () {
    final n = FoodItem.fromCatalogJson(flatRow()).fullNutrition!;

    test('100 g devuelve los valores de referencia', () {
      final r = n.forGrams(100);
      expect(r.calories, closeTo(120, 1e-9));
      expect(r.protein, closeTo(22.5, 1e-9));
    });

    test('escala lineal: 250 g = 2,5 × ; 40 g = 0,4 ×', () {
      expect(n.forGrams(250).calories, closeTo(300, 1e-9));
      expect(n.forGrams(250).protein, closeTo(56.25, 1e-9));
      expect(n.forGrams(40).fat, closeTo(1.048, 1e-9));
      expect(n.forGrams(150).iron, closeTo(0.555, 1e-9));
    });

    test('los nulos siguen nulos al escalar y el 0 sigue siendo 0', () {
      final r = n.forGrams(300);
      expect(r.fiber, isNull);
      expect(r.carbohydrates, 0);
    });
  });

  group('Fusión de resultados sin duplicados', () {
    test('no repite el mismo alimento (mismo id) aunque venga de dos fuentes', () {
      final a = FoodItem.fromCatalogJson(flatRow());
      final b = FoodItem.fromCatalogJson(flatRow());
      final merged = FoodRepository.mergeResults([a], [b]);
      expect(merged.length, 1);
    });

    test('mantiene alimentos distintos', () {
      final a = FoodItem.fromCatalogJson(flatRow());
      final b = FoodItem.fromCatalogJson(
          flatRow(id: 'usda-171478', nameEs: 'Pechuga de pollo asada')
            ..['canonical_key'] = 'usda-fdc-171478'
            ..['preparation_state'] = 'roasted');
      expect(FoodRepository.mergeResults([a], [b]).length, 2);
    });
  });
}
