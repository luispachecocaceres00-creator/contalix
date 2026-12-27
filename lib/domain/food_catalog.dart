import 'nutrition.dart';

enum PreparationState {
  raw('raw', 'Crudo'),
  dryRaw('dry_raw', 'Seco / Crudo'),
  cooked('cooked', 'Cocido'),
  boiled('boiled', 'Hervido'),
  steamed('steamed', 'Al vapor'),
  baked('baked', 'Horneado'),
  grilled('grilled', 'A la parrilla'),
  roasted('roasted', 'Asado'),
  fried('fried', 'Frito'),
  dried('dried', 'Deshidratado'),
  cannedDrained('canned_drained', 'En conserva (escurrido)'),
  cannedLiquid('canned_liquid', 'En conserva'),
  frozen('frozen', 'Congelado'),
  sproutedRaw('sprouted_raw', 'Germinado / Crudo'),
  fermented('fermented', 'Fermentado'),
  pickled('pickled', 'Encurtido'),
  smoked('smoked', 'Ahumado'),
  prepared('prepared', 'Preparado'),
  asSold('as_sold', 'Tal como se vende'),
  unknown('unknown', 'Sin especificar');

  const PreparationState(this.code, this.label);

  final String code;
  final String label;

  static PreparationState fromCode(String? code) {
    if (code == null || code.isEmpty) return PreparationState.unknown;
    for (final state in PreparationState.values) {
      if (state.code == code) return state;
    }
    return PreparationState.unknown;
  }
}

class FoodCategoryOption {
  const FoodCategoryOption({required this.id, required this.label});
  final String id;
  final String label;
}

const List<FoodCategoryOption> foodCategories = <FoodCategoryOption>[
  FoodCategoryOption(id: 'lacteos', label: 'Lácteos y yogures'),
  FoodCategoryOption(id: 'quesos', label: 'Quesos'),
  FoodCategoryOption(id: 'panes', label: 'Panes'),
  FoodCategoryOption(id: 'harinas_panaderia', label: 'Harinas y panadería'),
  FoodCategoryOption(id: 'cereales_granos', label: 'Arroces, avenas y granos'),
  FoodCategoryOption(id: 'pastas', label: 'Pastas'),
  FoodCategoryOption(id: 'carnes', label: 'Carnes'),
  FoodCategoryOption(id: 'aves', label: 'Pollo y aves'),
  FoodCategoryOption(id: 'embutidos', label: 'Embutidos y fiambres'),
  FoodCategoryOption(id: 'pescados_mariscos', label: 'Pescados y mariscos'),
  FoodCategoryOption(id: 'huevos', label: 'Huevos y derivados'),
  FoodCategoryOption(id: 'legumbres', label: 'Legumbres'),
  FoodCategoryOption(id: 'frutas', label: 'Frutas'),
  FoodCategoryOption(id: 'verduras', label: 'Verduras y hortalizas'),
  FoodCategoryOption(id: 'frutos_secos_semillas', label: 'Frutos secos y semillas'),
  FoodCategoryOption(id: 'aceites_grasas', label: 'Aceites y grasas'),
  FoodCategoryOption(id: 'jugos', label: 'Jugos'),
  FoodCategoryOption(id: 'refrescos', label: 'Refrescos y gaseosas'),
  FoodCategoryOption(id: 'bebidas_sin_azucar', label: 'Bebidas Zero y sin azúcar'),
  FoodCategoryOption(id: 'cafe_te_vegetales', label: 'Café, té y bebidas vegetales'),
  FoodCategoryOption(id: 'dulces_snacks', label: 'Dulces, galletas y snacks'),
  FoodCategoryOption(id: 'comidas_preparadas', label: 'Comidas preparadas'),
  FoodCategoryOption(id: 'salsas_condimentos', label: 'Salsas y condimentos'),
  FoodCategoryOption(id: 'congelados_conservas', label: 'Congelados y conservas'),
  FoodCategoryOption(id: 'suplementos', label: 'Suplementos'),
];

class FoodPortion {
  const FoodPortion({
    required this.label,
    required this.grams,
  });

  final String label;
  final double grams;

  factory FoodPortion.fromJson(Map<String, dynamic> json) {
    return FoodPortion(
      label: (json['label'] ?? 'Porción').toString(),
      grams: (json['grams'] as num?)?.toDouble() ?? 100,
    );
  }
}

class NutrientAmount {
  const NutrientAmount({
    required this.value,
    required this.unit,
  });

  final double value;
  final String unit;

  NutrientAmount multipliedBy(double factor) {
    return NutrientAmount(value: value * factor, unit: unit);
  }
}

class FoodNutrition {
  const FoodNutrition({
    required this.calories,
    required this.protein,
    required this.carbohydrates,
    required this.fat,
    required this.micronutrients,
  });

  final double? calories;
  final double? protein;
  final double? carbohydrates;
  final double? fat;
  final Map<String, NutrientAmount> micronutrients;

  FoodNutrition forGrams(double grams) {
    if (grams <= 0) {
      throw ArgumentError('La cantidad debe ser mayor que cero.');
    }
    final factor = grams / 100;

    return FoodNutrition(
      calories: calories == null ? null : calories! * factor,
      protein: protein == null ? null : protein! * factor,
      carbohydrates:
          carbohydrates == null ? null : carbohydrates! * factor,
      fat: fat == null ? null : fat! * factor,
      micronutrients: micronutrients.map(
        (key, value) => MapEntry(key, value.multipliedBy(factor)),
      ),
    );
  }
}

class FoodItem {
  const FoodItem({
    required this.fdcId,
    required this.name,
    required this.dataType,
    required this.nutrition,
    this.prediction,
    this.id,
    this.canonicalKey,
    this.barcode,
    this.dataset,
    this.category,
    this.subcategory,
    this.variety,
    this.preparationState = PreparationState.unknown,
    this.preparationLabel,
    this.brandName,
    this.isBranded = false,
    this.isRecipe = false,
    this.isProxyData = false,
    this.translationStatus = 'verified',
    this.completenessScore = 0,
    this.completenessLevel,
    this.qualityScore = 0,
    this.synonyms = const [],
    this.regionalNames = const [],
    this.source,
    this.sourceId,
    this.sourceDescription,
    this.referenceUnit = 'g',
    this.referenceAmount = 100,
    this.updatedAt,
    this.notes,
    this.portions = const [],
    this.fullNutrition,
  });

  final String? id;
  final String? canonicalKey;
  final int? fdcId;
  final String? barcode;
  final String? dataset;
  final String name;
  final String dataType;
  final FoodNutrition nutrition;
  final String? category;
  final String? subcategory;
  final String? variety;
  final PreparationState preparationState;
  final String? preparationLabel;
  final String? brandName;
  final bool isBranded;
  final bool isRecipe;
  final bool isProxyData;
  final String translationStatus;
  final int completenessScore;
  final String? completenessLevel;
  final int qualityScore;
  final List<String> synonyms;
  final List<String> regionalNames;
  final String? source;
  final String? sourceId;
  final String? sourceDescription;
  final String referenceUnit;
  final double referenceAmount;
  final String? updatedAt;
  final String? notes;
  final List<FoodPortion> portions;
  final Nutrition? fullNutrition;

  // Si existe, esta predicción tiene prioridad sobre la consulta USDA.
  final Nutrition? prediction;

  bool get hasPrediction => prediction != null;

  String get effectivePreparationLabel =>
      preparationLabel ?? preparationState.label;

  String get effectiveSource => source ?? dataType;

  String get deduplicationKey {
    if (canonicalKey != null && canonicalKey!.isNotEmpty) {
      return canonicalKey!;
    }
    final normalizedName = FoodSearchEngine.normalizeText(name);
    if (fdcId != null && fdcId! > 0) {
      return 'fdc:$fdcId|${preparationState.code}|$normalizedName';
    }
    if (barcode != null && barcode!.isNotEmpty) {
      return 'ean:$barcode|${preparationState.code}';
    }
    return 'name:$normalizedName|${preparationState.code}|${brandName ?? ''}';
  }

  factory FoodItem.fromCatalogJson(Map<String, dynamic> json) {
    final nestedMicros = json['micronutrients'] is Map
        ? Map<String, dynamic>.from(json['micronutrients'])
        : <String, dynamic>{};
    final rawNutrition = json['nutrition'] is Map
        ? Map<String, dynamic>.from(json['nutrition'])
        : <String, dynamic>{
            'calories': json['calories'],
            'protein': json['protein'],
            'carbohydrates': json['carbohydrates'],
            'fat': json['fat'],
            'saturatedFat': json['saturated_fat'],
            'monounsaturatedFat': json['monounsaturated_fat'],
            'polyunsaturatedFat': json['polyunsaturated_fat'],
            'fiber': json['fiber'],
            'sugars': json['sugars'],
            'cholesterol': json['cholesterol'],
            'salt': json['salt'],
            ...nestedMicros,
          };

    final state = PreparationState.fromCode(
      json['preparationState']?.toString() ??
          json['preparation_state']?.toString(),
    );
    final sourceStr =
        (json['source'] ?? json['dataType'] ?? 'USDA FoodData Central')
            .toString();
    final sourceIdStr = (json['sourceId'] ??
            json['source_id'] ??
            json['fdcId'] ??
            json['fdc_id'] ??
            '')
        .toString();
    final sourceDesc = (json['sourceDescription'] ??
            json['source_description'] ??
            json['description'] ??
            json['name'] ??
            '')
        .toString();
    double? parseNumber(Object? value) {
      if (value is num) return value.toDouble();
      return double.tryParse(value?.toString() ?? '');
    }

    final refAmount = parseNumber(json['referenceAmount']) ??
        parseNumber(json['reference_amount']) ??
        100.0;
    final refUnit =
        (json['referenceUnit'] ?? json['reference_unit'] ?? 'g').toString();
    final updatedAt =
        (json['updatedAt'] ?? json['updated_at'] ?? json['incorporated_at'])
            ?.toString();

    final full = Nutrition.fromCatalogMap(
      rawNutrition,
      source: sourceStr,
      sourceId: sourceIdStr.isEmpty ? null : sourceIdStr,
      sourceDescription: sourceDesc.isEmpty ? null : sourceDesc,
      preparationState: state.code,
      referenceUnit: '${refAmount.toStringAsFixed(0)} $refUnit',
      updatedAt: updatedAt,
    );

    final micros = <String, NutrientAmount>{};
    void addMicro(String label, double? value, String unit) {
      if (value != null) {
        micros[label] = NutrientAmount(value: value, unit: unit);
      }
    }

    addMicro('Fibra', full.fiber, 'g');
    addMicro('Azúcares', full.sugars, 'g');
    addMicro('Colesterol', full.cholesterol, 'mg');
    addMicro('Sal', full.salt, 'g');
    addMicro('Grasas saturadas', full.saturatedFat, 'g');
    addMicro('Grasas monoinsaturadas', full.monounsaturatedFat, 'g');
    addMicro('Grasas poliinsaturadas', full.polyunsaturatedFat, 'g');
    addMicro('Calcio', full.calcium, 'mg');
    addMicro('Hierro', full.iron, 'mg');
    addMicro('Magnesio', full.magnesium, 'mg');
    addMicro('Fósforo', full.phosphorus, 'mg');
    addMicro('Potasio', full.potassium, 'mg');
    addMicro('Sodio', full.sodium, 'mg');
    addMicro('Zinc', full.zinc, 'mg');
    addMicro('Cobre', full.copper, 'mg');
    addMicro('Manganeso', full.manganese, 'mg');
    addMicro('Selenio', full.selenium, 'µg');
    addMicro('Vitamina A', full.vitaminA, 'µg');
    addMicro('Vitamina C', full.vitaminC, 'mg');
    addMicro('Vitamina D', full.vitaminD, 'µg');
    addMicro('Vitamina E', full.vitaminE, 'mg');
    addMicro('Vitamina K', full.vitaminK, 'µg');
    addMicro('Vitamina B1', full.vitaminB1, 'mg');
    addMicro('Vitamina B2', full.vitaminB2, 'mg');
    addMicro('Vitamina B3', full.vitaminB3, 'mg');
    addMicro('Vitamina B5', full.vitaminB5, 'mg');
    addMicro('Vitamina B6', full.vitaminB6, 'mg');
    addMicro('Folato', full.vitaminB9, 'µg');
    addMicro('Vitamina B12', full.vitaminB12, 'µg');

    final rawPortions = (json['portions'] as List? ?? [])
        .whereType<Map>()
        .map((p) => FoodPortion.fromJson(Map<String, dynamic>.from(p)))
        .toList();

    final rawFdcId = json['fdcId'] ?? json['fdc_id'];
    final fdcIdInt = rawFdcId is num
        ? rawFdcId.toInt()
        : int.tryParse(rawFdcId?.toString() ?? '');

    return FoodItem(
      id: json['id']?.toString(),
      canonicalKey: (json['canonicalKey'] ?? json['canonical_key'])?.toString(),
      fdcId: fdcIdInt != null && fdcIdInt > 0 ? fdcIdInt : null,
      barcode: json['barcode']?.toString(),
      dataset: (json['dataset'] ?? json['source_dataset'])?.toString(),
      name: (json['displayName'] ?? json['name_es'] ?? json['name'] ?? 'Alimento').toString(),
      dataType: sourceStr,
      category: json['category']?.toString(),
      subcategory: json['subcategory']?.toString(),
      variety: json['variety']?.toString(),
      isRecipe: json['is_recipe'] == true || json['isRecipe'] == true,
      translationStatus:
          (json['translationStatus'] ?? json['translation_status'] ?? 'verified').toString(),
      completenessScore:
          parseNumber(json['completenessScore'] ?? json['completeness_score'])?.toInt() ?? 0,
      completenessLevel:
          (json['completenessLevel'] ?? json['completeness_level'])?.toString(),
      qualityScore:
          parseNumber(json['qualityScore'] ?? json['quality_score'])?.toInt() ?? 0,
      preparationState: state,
      preparationLabel:
          (json['preparationLabel'] ?? json['preparation_label'])?.toString() ??
              state.label,
      brandName: (json['brandName'] ?? json['brand_name'])?.toString(),
      isBranded: (json['isBranded'] ?? json['is_branded']) == true,
      isProxyData: (json['isProxyData'] ?? json['is_proxy_data']) == true,
      synonyms: (json['synonyms'] as List? ?? [])
          .map((e) => e.toString())
          .toList(),
      regionalNames:
          ((json['regionalNames'] ?? json['regional_names']) as List? ?? [])
              .map((e) => e.toString())
              .toList(),
      source: sourceStr,
      sourceId: sourceIdStr.isEmpty ? null : sourceIdStr,
      sourceDescription: sourceDesc.isEmpty ? null : sourceDesc,
      referenceUnit: refUnit,
      referenceAmount: refAmount,
      updatedAt: updatedAt,
      notes: json['notes']?.toString(),
      portions: rawPortions,
      fullNutrition: full,
      nutrition: FoodNutrition(
        calories: full.calories,
        protein: full.protein,
        carbohydrates: full.carbohydrates,
        fat: full.fat,
        micronutrients: micros,
      ),
    );
  }

  factory FoodItem.fromUsda(Map<String, dynamic> json) {
    if (json['nutrition'] is Map) {
      return FoodItem.fromCatalogJson(json);
    }

    final nutrients = (json['foodNutrients'] as List? ?? [])
        .whereType<Map>()
        .map((item) => Map<String, dynamic>.from(item))
        .toList();

    double? getValue(int id) {
      for (final item in nutrients) {
        if ((item['nutrientId'] as num?)?.toInt() == id) {
          return (item['value'] as num?)?.toDouble();
        }
      }
      return null;
    }

    final micronutrients = <String, NutrientAmount>{};

    const nutrientNames = <int, String>{
      1079: 'Fibra',
      1087: 'Calcio',
      1089: 'Hierro',
      1090: 'Magnesio',
      1091: 'Fósforo',
      1092: 'Potasio',
      1093: 'Sodio',
      1095: 'Zinc',
      1098: 'Cobre',
      1101: 'Manganeso',
      1103: 'Selenio',
      1162: 'Vitamina C',
      1165: 'Vitamina B1',
      1166: 'Vitamina B2',
      1167: 'Vitamina B3',
      1170: 'Vitamina B5',
      1175: 'Vitamina B6',
      1178: 'Vitamina B12',
      1190: 'Folato',
      1106: 'Vitamina A',
      1109: 'Vitamina E',
      1185: 'Vitamina K',
    };

    for (final item in nutrients) {
      final id = (item['nutrientId'] as num?)?.toInt();
      if (id == null || !nutrientNames.containsKey(id)) continue;

      final value = (item['value'] as num?)?.toDouble();
      if (value == null) continue;

      micronutrients[nutrientNames[id]!] = NutrientAmount(
        value: value,
        unit: (item['unitName'] ?? 'mg').toString(),
      );
    }

    final kcal = getValue(1008);
    final energy = kcal ?? (getValue(1062) == null
        ? null
        : getValue(1062)! / 4.184);

    final rawPrediction = json['prediction'];
    final prediction = rawPrediction is Map
        ? Nutrition.fromPrediction(
            Map<String, dynamic>.from(rawPrediction),
          )
        : null;

    final rawFdcId = (json['fdcId'] as num?)?.toInt();
    final description =
        (json['displayName'] ?? json['description'] ?? 'Alimento').toString();
    final inferredState = _inferPreparationState(description);
    final brandOwner = json['brandOwner']?.toString();
    final brandName = json['brandName']?.toString() ?? brandOwner;
    final dataType = (json['dataType'] ?? '').toString();

    return FoodItem(
      fdcId: rawFdcId != null && rawFdcId > 0 ? rawFdcId : null,
      name: description,
      dataType: dataType,
      preparationState: inferredState,
      preparationLabel: inferredState.label,
      brandName: brandName != null && brandName.isNotEmpty ? brandName : null,
      isBranded:
          dataType.toLowerCase() == 'branded' || (brandName?.isNotEmpty ?? false),
      source: dataType.isEmpty ? 'USDA FoodData Central' : dataType,
      sourceId: rawFdcId != null && rawFdcId > 0 ? rawFdcId.toString() : null,
      sourceDescription: json['description']?.toString(),
      nutrition: FoodNutrition(
        calories: energy,
        protein: getValue(1003),
        carbohydrates: getValue(1005),
        fat: getValue(1004),
        micronutrients: micronutrients,
      ),
      prediction: prediction,
    );
  }

  static PreparationState _inferPreparationState(String text) {
    final normalized = FoodSearchEngine.normalizeText(text);

    if (normalized.contains('canned') && normalized.contains('drained') ||
        normalized.contains('escurrido')) {
      return PreparationState.cannedDrained;
    }
    if (normalized.contains('canned') || normalized.contains('conserva')) {
      return PreparationState.cannedLiquid;
    }
    if (normalized.contains('frozen') || normalized.contains('congelad')) {
      return PreparationState.frozen;
    }
    if (normalized.contains('sprouted') || normalized.contains('germinad')) {
      return PreparationState.sproutedRaw;
    }
    if (normalized.contains('fermented') || normalized.contains('fermentad')) {
      return PreparationState.fermented;
    }
    if (normalized.contains('pickled') || normalized.contains('encurtid')) {
      return PreparationState.pickled;
    }
    if (normalized.contains('smoked') || normalized.contains('ahumad')) {
      return PreparationState.smoked;
    }
    if (normalized.contains('steamed') || normalized.contains('al vapor')) {
      return PreparationState.steamed;
    }
    if (normalized.contains('boiled') || normalized.contains('hervid')) {
      return PreparationState.boiled;
    }
    if (normalized.contains('baked') || normalized.contains('hornead')) {
      return PreparationState.baked;
    }
    if (normalized.contains('grilled') || normalized.contains('parrilla')) {
      return PreparationState.grilled;
    }
    if (normalized.contains('roasted') || normalized.contains('asado')) {
      return PreparationState.roasted;
    }
    if (normalized.contains('fried') || normalized.contains('frito')) {
      return PreparationState.fried;
    }
    if (normalized.contains('dried') || normalized.contains('deshidratad')) {
      return PreparationState.dried;
    }
    if (normalized.contains('cooked') || normalized.contains('cocid')) {
      return PreparationState.cooked;
    }
    if (normalized.contains('dry') || normalized.contains('sec')) {
      return PreparationState.dryRaw;
    }
    if (normalized.contains('raw') || normalized.contains('crud')) {
      return PreparationState.raw;
    }
    return PreparationState.unknown;
  }
}

class FoodSearchEngine {
  static const Map<String, String> _accentMap = {
    'á': 'a',
    'à': 'a',
    'â': 'a',
    'ä': 'a',
    'é': 'e',
    'è': 'e',
    'ê': 'e',
    'ë': 'e',
    'í': 'i',
    'ì': 'i',
    'î': 'i',
    'ï': 'i',
    'ó': 'o',
    'ò': 'o',
    'ô': 'o',
    'ö': 'o',
    'ú': 'u',
    'ù': 'u',
    'û': 'u',
    'ü': 'u',
    'ñ': 'n',
    'ç': 'c',
  };

  static String normalizeText(String input) {
    final lower = input.toLowerCase();
    final buffer = StringBuffer();
    for (var i = 0; i < lower.length; i++) {
      final ch = lower[i];
      buffer.write(_accentMap[ch] ?? ch);
    }
    return buffer.toString().replaceAll(RegExp(r'\s+'), ' ').trim();
  }

  static List<String> _tokenVariants(String token) {
    final variants = <String>{token};
    if (token.length >= 4 && token.endsWith('ces')) {
      // altramuces -> altramuz
      variants.add('${token.substring(0, token.length - 3)}z');
    }
    if (token.length >= 4 && token.endsWith('es')) {
      variants.add(token.substring(0, token.length - 2));
    }
    if (token.length >= 4 && token.endsWith('s')) {
      variants.add(token.substring(0, token.length - 1));
    }
    if (token.length >= 4 && token.endsWith('z')) {
      variants.add('${token.substring(0, token.length - 1)}ces');
    }
    return variants.toList();
  }

  static int _scoreItem(FoodItem item, String normalizedQuery, List<String> tokens) {
    final nameNorm = normalizeText(item.name);
    final varietyNorm = normalizeText(item.variety ?? '');
    final subcatNorm = normalizeText(item.subcategory ?? '');
    final stateNorm = normalizeText(item.effectivePreparationLabel);
    final brandNorm = normalizeText(item.brandName ?? '');
    final synonymsNorm = item.synonyms.map(normalizeText).join(' ');
    final regionalNorm = item.regionalNames.map(normalizeText).join(' ');
    final sourceNorm = normalizeText(item.sourceDescription ?? '');

    final combined = [
      nameNorm,
      varietyNorm,
      subcatNorm,
      stateNorm,
      brandNorm,
      synonymsNorm,
      regionalNorm,
      sourceNorm,
    ].join(' ');

    for (final token in tokens) {
      final variants = _tokenVariants(token);
      final matched = variants.any((v) => combined.contains(v));
      if (!matched) return -1;
    }

    var score = 10;
    if (nameNorm == normalizedQuery) {
      score += 200;
    } else if (nameNorm.startsWith(normalizedQuery)) {
      score += 120;
    } else if (nameNorm.contains(normalizedQuery)) {
      score += 80;
    }

    for (final token in tokens) {
      final variants = _tokenVariants(token);
      if (variants.any((v) => nameNorm.contains(v))) score += 30;
      if (variants.any((v) => varietyNorm.contains(v))) score += 20;
      if (variants.any((v) => regionalNorm.contains(v))) score += 18;
      if (variants.any((v) => synonymsNorm.contains(v))) score += 15;
      if (variants.any((v) => stateNorm.contains(v))) score += 12;
      if (variants.any((v) => brandNorm.contains(v))) score += 10;
    }

    if (!item.isBranded) score += 8;

    return score;
  }

  static List<FoodItem> search(
    List<FoodItem> catalog,
    String query, {
    PreparationState? stateFilter,
    String? categoryFilter,
    int limit = 40,
  }) {
    final normalizedQuery = normalizeText(query);
    if (normalizedQuery.length < 2 &&
        (categoryFilter == null || categoryFilter.isEmpty)) {
      return const [];
    }

    final tokens = normalizedQuery.isEmpty
        ? const <String>[]
        : normalizedQuery
            .split(' ')
            .where((t) => t.isNotEmpty)
            .toList();

    final scored = <({FoodItem item, int score})>[];

    for (final item in catalog) {
      if (item.isRecipe || item.translationStatus == 'untranslated') continue;
      if (categoryFilter != null &&
          categoryFilter.isNotEmpty &&
          item.category != categoryFilter) {
        continue;
      }
      if (stateFilter != null && item.preparationState != stateFilter) {
        continue;
      }
      final score = tokens.isEmpty
          ? 10 + item.completenessScore
          : _scoreItem(item, normalizedQuery, tokens);
      if (score >= 0) {
        scored.add((item: item, score: score));
      }
    }

    scored.sort((a, b) {
      final byScore = b.score.compareTo(a.score);
      if (byScore != 0) return byScore;
      final byVariety = (a.item.variety ?? '').compareTo(b.item.variety ?? '');
      if (byVariety != 0) return byVariety;
      return a.item.preparationState.index.compareTo(b.item.preparationState.index);
    });

    final deduplicated = deduplicate(scored.map((e) => e.item));
    if (deduplicated.length <= limit) return deduplicated;
    return deduplicated.sublist(0, limit);
  }

  static List<FoodItem> deduplicate(Iterable<FoodItem> items) {
    final seenKeys = <String>{};
    final result = <FoodItem>[];
    for (final item in items) {
      final key = item.deduplicationKey;
      if (seenKeys.add(key)) {
        result.add(item);
      }
    }
    return result;
  }
}
