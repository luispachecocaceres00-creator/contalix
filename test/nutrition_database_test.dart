import 'package:contalix/domain/nutrition.dart';
import 'package:contalix/services/food_repository.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('Catálogo de legumbres y buscador', () {
    test('1. Buscar "lentejas" retorna distintas variedades y estados', () {
      final results = FoodRepository.searchLocal('lentejas');
      final names = results.map((f) => f.name.toLowerCase()).toList();

      expect(names.any((n) => n.contains('verdes') && n.contains('secas')), isTrue);
      expect(names.any((n) => n.contains('verdes') && n.contains('cocidas')), isTrue);
      expect(names.any((n) => n.contains('pardinas') && n.contains('secas')), isTrue);
      expect(names.any((n) => n.contains('pardinas') && n.contains('cocidas')), isTrue);
      expect(names.any((n) => n.contains('rojas') && n.contains('secas')), isTrue);
      expect(names.any((n) => n.contains('rojas') && n.contains('cocidas')), isTrue);
      expect(names.any((n) => n.contains('beluga') && n.contains('secas')), isTrue);
      expect(names.any((n) => n.contains('beluga') && n.contains('cocidas')), isTrue);
      expect(names.any((n) => n.contains('amarillas')), isTrue);
      expect(names.any((n) => n.contains('marrones')), isTrue);
    });

    test('2. Buscar "porotos" y sinónimos encuentra variedades requeridas', () {
      final results = FoodRepository.searchLocal('porotos', limit: 60);
      final varieties = results.map((f) => f.variety?.toLowerCase() ?? '').toSet();

      expect(varieties.any((v) => v.contains('negros')), isTrue);
      expect(varieties.any((v) => v.contains('blancos')), isTrue);
      expect(varieties.any((v) => v.contains('kidney')), isTrue);
      expect(varieties.any((v) => v.contains('pintos')), isTrue);
      expect(varieties.any((v) => v.contains('mung')), isTrue);
      expect(varieties.any((v) => v.contains('aduki')), isTrue);
      expect(varieties.any((v) => v.contains('tórtola')), isTrue);

      // Sinónimos latinoamericanos y nombres chilenos
      expect(FoodRepository.searchLocal('frijoles negros'), isNotEmpty);
      expect(FoodRepository.searchLocal('poroto tortola'), isNotEmpty);
      expect(FoodRepository.searchLocal('dientes de dragon'), isNotEmpty);
      expect(FoodRepository.searchLocal('pallares'), isNotEmpty);
    });

    test('3. Buscar "garbanzos" encuentra secos, cocidos y en conserva', () {
      final results = FoodRepository.searchLocal('garbanzos');
      final states = results.map((f) => f.preparationState).toSet();

      expect(states, contains(PreparationState.dryRaw));
      expect(states, contains(PreparationState.cooked));
      expect(states, contains(PreparationState.cannedDrained));
    });

    test('3b. Buscar arvejas y otras legumbres (soya, habas, lupinos/altramuces)', () {
      expect(FoodRepository.searchLocal('arvejas'), isNotEmpty);
      expect(FoodRepository.searchLocal('guisantes'), isNotEmpty);
      expect(FoodRepository.searchLocal('soya'), isNotEmpty);
      expect(FoodRepository.searchLocal('habas'), isNotEmpty);
      expect(FoodRepository.searchLocal('lupinos'), isNotEmpty);
      expect(FoodRepository.searchLocal('altramuz'), isNotEmpty);
      expect(FoodRepository.searchLocal('chochos'), isNotEmpty);
    });

    test('4. Valores secos y cocidos son distintos y coinciden con USDA', () {
      final dryLentils = FoodRepository.localCatalog.firstWhere(
        (f) => f.id == 'lentejas-verdes-secas',
      );
      final cookedLentils = FoodRepository.localCatalog.firstWhere(
        (f) => f.id == 'lentejas-verdes-cocidas',
      );

      expect(dryLentils.fdcId, 172420);
      expect(cookedLentils.fdcId, 172421);
      expect(dryLentils.nutrition.calories, closeTo(352, 0.01));
      expect(cookedLentils.nutrition.calories, closeTo(116, 0.01));
      expect(dryLentils.nutrition.protein, closeTo(24.63, 0.01));
      expect(cookedLentils.nutrition.protein, closeTo(9.02, 0.01));

      final dryChickpeas = FoodRepository.localCatalog.firstWhere(
        (f) => f.id == 'garbanzos-secos',
      );
      final cookedChickpeas = FoodRepository.localCatalog.firstWhere(
        (f) => f.id == 'garbanzos-cocidos',
      );
      expect(dryChickpeas.nutrition.calories, closeTo(378, 0.01));
      expect(cookedChickpeas.nutrition.calories, closeTo(164, 0.01));
    });

    test('5, 6 y 7. Cálculo proporcional para 100 g y otras cantidades (macros y micros)', () async {
      final cookedLentils = FoodRepository.localCatalog.firstWhere(
        (f) => f.id == 'lentejas-verdes-cocidas',
      );

      final baseNutrition = await FoodRepository.getNutritionForFood(cookedLentils);
      final for100 = baseNutrition.forGrams(100);
      final for150 = baseNutrition.forGrams(150);

      expect(for100.calories, closeTo(116, 0.01));
      expect(for100.protein, closeTo(9.02, 0.01));
      expect(for100.carbohydrates, closeTo(20.13, 0.01));
      expect(for100.fat, closeTo(0.38, 0.01));
      expect(for100.fiber, closeTo(7.9, 0.01));
      expect(for100.iron, closeTo(3.33, 0.01));
      expect(for100.vitaminB9, closeTo(181, 0.01));
      expect(for100.copper, closeTo(0.25, 0.01));

      expect(for150.calories, closeTo(174, 0.01));
      expect(for150.protein, closeTo(13.53, 0.01));
      expect(for150.iron, closeTo(4.995, 0.001));
      expect(for150.vitaminB9, closeTo(271.5, 0.01));

      final microsMap = baseNutrition.toMicronutrientsMap(grams: 100);
      expect(microsMap['fiber'], closeTo(7.9, 0.01));
      expect(microsMap['iron'], closeTo(3.33, 0.01));
      expect(microsMap['vitaminB9'], closeTo(181, 0.01));
      expect(microsMap['copper'], closeTo(0.25, 0.01));
      expect(microsMap['manganese'], closeTo(0.49, 0.01));
      expect(microsMap['vitaminK'], closeTo(1.7, 0.01));
    });

    test('7b. Conserva la diferencia entre nutrientes desconocidos y cero', () {
      const nutrition = Nutrition(
        protein: null,
        carbohydrates: 0,
        iron: 0,
        zinc: null,
      );

      final scaled = nutrition.forGrams(150);
      final micros = nutrition.toMicronutrientsMap(grams: 150);

      expect(scaled.protein, isNull);
      expect(scaled.carbohydrates, 0);
      expect(scaled.iron, 0);
      expect(scaled.zinc, isNull);

      expect(micros.containsKey('iron'), isTrue);
      expect(micros['iron'], 0);
      expect(micros.containsKey('zinc'), isFalse);
    });

    test('8. Compatibilidad con registros y formatos anteriores (Prediction y USDA)', () {
      final pred = Nutrition.fromPrediction({
        'values': {
          'calories': 200,
          'protein': 12,
          'carbohydrates': 30,
          'fat': 4,
          'fiber': 6,
        },
        'ranges': {
          'calories': {'low': 180, 'high': 220},
        },
      });
      expect(pred.isEstimated, isTrue);
      expect(pred.calories, 200);
      expect(pred.ranges['calories']?.midpoint, 200);

      final usdaFood = FoodItem.fromUsda({
        'fdcId': 999999,
        'description': 'Test beans, cooked',
        'dataType': 'SR Legacy',
        'foodNutrients': [
          {'nutrientId': 1008, 'value': 120, 'unitName': 'kcal'},
          {'nutrientId': 1003, 'value': 8.5, 'unitName': 'g'},
          {'nutrientId': 1005, 'value': 21.0, 'unitName': 'g'},
          {'nutrientId': 1004, 'value': 0.5, 'unitName': 'g'},
          {'nutrientId': 1089, 'value': 2.5, 'unitName': 'mg'},
        ],
      });
      final calc = FoodRepository.calculate(usdaFood, 100);
      expect(calc.calories, 120);
      expect(calc.protein, 8.5);
      expect(calc.micronutrients['Hierro']?.value, 2.5);

      final incompleteUsda = FoodItem.fromUsda({
        'fdcId': 999998,
        'description': 'Test food, incomplete data',
        'dataType': 'SR Legacy',
        'foodNutrients': [
          {'nutrientId': 1008, 'value': 90, 'unitName': 'kcal'},
          {'nutrientId': 1089, 'value': 1.2, 'unitName': 'mg'},
        ],
      });

      expect(incompleteUsda.nutrition.calories, 90);
      expect(incompleteUsda.nutrition.protein, isNull);
      expect(incompleteUsda.nutrition.carbohydrates, isNull);
      expect(incompleteUsda.nutrition.fat, isNull);
      expect(incompleteUsda.nutrition.micronutrients.containsKey('Hierro'), isTrue);
      expect(incompleteUsda.nutrition.micronutrients.containsKey('Zinc'), isFalse);
    });

    test('9. No existen duplicados en catálogo ni al combinar con resultados remotos', () {
      final ids = FoodRepository.localCatalog.map((f) => f.id).toList();
      expect(ids.toSet().length, ids.length);

      final canonicalKeys =
          FoodRepository.localCatalog.map((f) => f.canonicalKey).toList();
      expect(canonicalKeys.toSet().length, canonicalKeys.length);

      final local = FoodRepository.searchLocal('lentejas');
      final remoteDuplicate = FoodItem.fromUsda({
        'fdcId': 172420,
        'description': 'Lentils, raw',
        'dataType': 'SR Legacy',
        'foodNutrients': const [],
      });

      final merged = FoodRepository.mergeResults(local, [remoteDuplicate]);
      expect(
        merged.where((f) => f.name == 'Lentils, raw').isEmpty,
        isTrue,
      );
    });

    test('10. Buscador filtra por estado y tolera tildes/plurales', () {
      final cookedOnly = FoodRepository.searchLocal(
        'lentejas',
        stateFilter: PreparationState.cooked,
      );
      expect(cookedOnly, isNotEmpty);
      expect(
        cookedOnly.every((f) => f.preparationState == PreparationState.cooked),
        isTrue,
      );

      final withoutAccents = FoodRepository.searchLocal('lenteja pardina');
      expect(withoutAccents, isNotEmpty);
    });
  });
}
