import 'dart:async';

import 'package:flutter/material.dart';
import '../domain/nutrition.dart';
import '../services/food_repository.dart';

const Color _bg = Color(0xFFFCFCFC);
const Color _ink = Color(0xFF263B42);
const Color _muted = Color(0xFF879397);
const Color _turquoise = Color(0xFF83D5CF);

enum _StateFilter {
  all('Todos'),
  dryRaw('Seco / Crudo'),
  cooked('Cocido'),
  canned('En conserva'),
  frozen('Congelado'),
  sprouted('Germinado'),
  prepared('Preparado');

  const _StateFilter(this.label);
  final String label;

  bool matches(PreparationState state) {
    switch (this) {
      case _StateFilter.all:
        return true;
      case _StateFilter.dryRaw:
        return state == PreparationState.raw ||
            state == PreparationState.dryRaw ||
            state == PreparationState.dried;
      case _StateFilter.cooked:
        return {
          PreparationState.cooked,
          PreparationState.boiled,
          PreparationState.steamed,
          PreparationState.baked,
          PreparationState.grilled,
          PreparationState.roasted,
          PreparationState.fried,
        }.contains(state);
      case _StateFilter.canned:
        return state == PreparationState.cannedDrained ||
            state == PreparationState.cannedLiquid;
      case _StateFilter.frozen:
        return state == PreparationState.frozen;
      case _StateFilter.sprouted:
        return state == PreparationState.sproutedRaw;
      case _StateFilter.prepared:
        return state == PreparationState.fermented ||
            state == PreparationState.pickled ||
            state == PreparationState.smoked ||
            state == PreparationState.prepared;
    }
  }
}

class FoodSearchScreen extends StatefulWidget {
  const FoodSearchScreen({super.key});

  @override
  State<FoodSearchScreen> createState() => _FoodSearchScreenState();
}

class _FoodSearchScreenState extends State<FoodSearchScreen> {
  final _searchController = TextEditingController();
  final _gramsController = TextEditingController(text: '100');

  List<FoodItem> _allFoods = [];
  FoodItem? _selectedFood;
  Nutrition? _nutrition;
  _StateFilter _stateFilter = _StateFilter.all;
  String? _categoryFilter;

  bool _loading = false;
  String? _error;
  Timer? _debounce;
  int _searchSeq = 0;

  List<FoodItem> get _filteredFoods {
    if (_stateFilter == _StateFilter.all) return _allFoods;
    return _allFoods
        .where((f) => _stateFilter.matches(f.preparationState))
        .toList();
  }

  double? get _parsedGrams {
    final parsed = double.tryParse(_gramsController.text.replaceAll(',', '.'));
    if (parsed == null || parsed <= 0) return null;
    return parsed;
  }

  /// Búsqueda mientras se escribe: espera un instante tras la última tecla.
  void _onQueryChanged(String _) {
    _debounce?.cancel();
    final query = _searchController.text.trim();
    final hasCategory = _categoryFilter != null && _categoryFilter!.isNotEmpty;
    if (query.length < 2 && !hasCategory) {
      _searchSeq++;
      setState(() {
        _allFoods = [];
        _selectedFood = null;
        _nutrition = null;
        _error = null;
        _loading = false;
      });
      return;
    }
    _debounce = Timer(const Duration(milliseconds: 300), () {
      if (mounted) _search(keepResults: true);
    });
  }

  Future<void> _search({bool keepResults = false}) async {
    _debounce?.cancel();
    final query = _searchController.text.trim();
    if (query.length < 2 && (_categoryFilter == null || _categoryFilter!.isEmpty)) {
      return;
    }

    final seq = ++_searchSeq;
    setState(() {
      _loading = true;
      _error = null;
      _selectedFood = null;
      _nutrition = null;
      if (!keepResults) _allFoods = [];
    });

    try {
      final results = await FoodRepository.search(
        query,
        categoryFilter: _categoryFilter,
      );
      if (!mounted || seq != _searchSeq) return;

      setState(() {
        _allFoods = results;
        if (results.isEmpty) {
          _error = 'No se encontraron alimentos adecuados.';
        }
      });
    } catch (e) {
      if (!mounted || seq != _searchSeq) return;
      setState(() {
        _error = 'No se pudo realizar la búsqueda.';
      });
    } finally {
      if (mounted && seq == _searchSeq) {
        setState(() => _loading = false);
      }
    }
  }

  Future<void> _selectFood(FoodItem food) async {
    setState(() {
      _loading = true;
      _selectedFood = food;
      _nutrition = null;
      _error = null;
      _gramsController.text = '100';
    });

    try {
      final nutrition = await FoodRepository.getNutritionForFood(food);
      if (!mounted) return;
      setState(() => _nutrition = nutrition);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'No se pudieron obtener los nutrientes.';
      });
    } finally {
      if (mounted) {
        setState(() => _loading = false);
      }
    }
  }

  Future<void> _saveFood() async {
    final food = _selectedFood;
    final nutrition = _nutrition;
    if (food == null || nutrition == null) return;

    final grams = _parsedGrams;
    if (grams == null) {
      setState(() => _error = 'Introduce una cantidad válida en gramos.');
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      await FoodRepository.saveFoodEntry(
        foodName: food.name,
        fdcId: food.fdcId,
        quantityGrams: grams,
        nutrition: nutrition,
        foodId: food.id,
        preparationState: food.preparationState.code,
        variety: food.variety,
        sourceId: food.sourceId,
        sourceDescription: food.sourceDescription,
      );

      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Alimento guardado correctamente')),
      );

      Navigator.pop(context, true);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'Error al guardar: $e';
      });
    } finally {
      if (mounted) {
        setState(() => _loading = false);
      }
    }
  }

  String _format(double? value, String unit, {int decimals = 1}) {
    if (value == null) return 'No disponible';
    return '${value.toStringAsFixed(decimals)} $unit';
  }

  String _formatNutrient(
    String key,
    double? value,
    String unit, {
    Map<String, NutrientRange> ranges = const {},
    int decimals = 1,
  }) {
    if (value == null) return 'No disponible';

    final range = ranges[key];
    if (range == null) {
      return _format(value, unit, decimals: decimals);
    }

    return '${value.toStringAsFixed(decimals)} $unit '
        '(${range.low.toStringAsFixed(decimals)}–'
        '${range.high.toStringAsFixed(decimals)} $unit)';
  }

  Widget _nutrientRow(
    String label,
    String key,
    double? value,
    String unit, {
    Map<String, NutrientRange> ranges = const {},
    int decimals = 1,
  }) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Text(
              label,
              style: const TextStyle(color: _ink),
            ),
          ),
          const SizedBox(width: 12),
          Flexible(
            child: Text(
              _formatNutrient(
                key,
                value,
                unit,
                ranges: ranges,
                decimals: decimals,
              ),
              textAlign: TextAlign.end,
              style: TextStyle(
                fontWeight: value == null ? FontWeight.normal : FontWeight.w600,
                color: value == null ? _muted : _ink,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _sectionHeader(String title) {
    return Padding(
      padding: const EdgeInsets.only(top: 16, bottom: 6),
      child: Text(
        title,
        style: const TextStyle(
          fontSize: 15,
          fontWeight: FontWeight.bold,
          color: _ink,
        ),
      ),
    );
  }

  Color _stateBgColor(PreparationState state) {
    switch (state) {
      case PreparationState.raw:
      case PreparationState.dryRaw:
      case PreparationState.dried:
        return const Color(0xFFFFF3E0);
      case PreparationState.cooked:
      case PreparationState.boiled:
      case PreparationState.steamed:
      case PreparationState.baked:
      case PreparationState.grilled:
      case PreparationState.roasted:
      case PreparationState.fried:
        return const Color(0xFFE6F7F5);
      case PreparationState.cannedDrained:
      case PreparationState.cannedLiquid:
      case PreparationState.asSold:
        return const Color(0xFFEDF2F7);
      case PreparationState.frozen:
        return const Color(0xFFE3F2FD);
      case PreparationState.sproutedRaw:
        return const Color(0xFFE8F5E9);
      case PreparationState.fermented:
      case PreparationState.pickled:
      case PreparationState.smoked:
      case PreparationState.prepared:
        return const Color(0xFFFDF0F4);
      case PreparationState.unknown:
        return const Color(0xFFF1F3F4);
    }
  }

  Widget _stateBadge(String label, PreparationState state) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: _stateBgColor(state),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(
        label,
        style: const TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          color: _ink,
        ),
      ),
    );
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _searchController.dispose();
    _gramsController.dispose();
    super.dispose();
  }

  bool get _isApproximateFood =>
      _selectedFood?.dataset == 'nutremio_estimate';

  @override
  Widget build(BuildContext context) {
    final visibleFoods = _filteredFoods;
    final activeGrams = _parsedGrams ?? 100.0;
    final displayedNutrition =
        _nutrition == null ? null : _nutrition!.forGrams(activeGrams);

    return Scaffold(
      backgroundColor: _bg,
      appBar: AppBar(
        backgroundColor: _bg,
        elevation: 0,
        title: const Text(
          'Buscar alimentos',
          style: TextStyle(color: _ink, fontWeight: FontWeight.bold),
        ),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          TextField(
            controller: _searchController,
            textInputAction: TextInputAction.search,
            onChanged: _onQueryChanged,
            onSubmitted: (_) => _search(),
            decoration: InputDecoration(
              labelText: 'Alimento, variedad, sinónimo o estado',
              hintText: 'Ej. leche entera, pechuga de pollo, lentejas cocidas',
              suffixIcon: IconButton(
                icon: const Icon(Icons.search),
                onPressed: _loading ? null : _search,
              ),
              border: const OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 10),
          DropdownButtonFormField<String?>(
            value: _categoryFilter,
            isExpanded: true,
            decoration: const InputDecoration(
              labelText: 'Categoría alimentaria',
              border: OutlineInputBorder(),
              contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            ),
            items: [
              const DropdownMenuItem<String?>(
                value: null,
                child: Text('Todas las categorías (25)'),
              ),
              for (final cat in foodCategories)
                DropdownMenuItem<String?>(
                  value: cat.id,
                  child: Text(cat.label),
                ),
            ],
            onChanged: _loading
                ? null
                : (value) {
                    setState(() => _categoryFilter = value);
                    if (_searchController.text.trim().length >= 2 ||
                        (value != null && value.isNotEmpty)) {
                      _search();
                    }
                  },
          ),
          const SizedBox(height: 12),

          if (_selectedFood == null && _allFoods.isNotEmpty) ...[
            SizedBox(
              height: 40,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: _StateFilter.values.length,
                separatorBuilder: (_, __) => const SizedBox(width: 8),
                itemBuilder: (context, index) {
                  final filter = _StateFilter.values[index];
                  final selected = filter == _stateFilter;
                  return ChoiceChip(
                    label: Text(filter.label),
                    selected: selected,
                    selectedColor: _turquoise.withValues(alpha: 0.35),
                    onSelected: (_) {
                      setState(() => _stateFilter = filter);
                    },
                  );
                },
              ),
            ),
            const SizedBox(height: 12),
          ],

          if (_loading)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 16),
              child: Center(child: CircularProgressIndicator()),
            ),

          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Text(
                _error!,
                style: const TextStyle(color: Colors.red),
              ),
            ),

          if (_selectedFood == null) ...[
            if (_allFoods.isNotEmpty && visibleFoods.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 12),
                child: Text(
                  'No hay resultados para ese estado de preparación. '
                  'Prueba seleccionar "Todos".',
                  style: TextStyle(color: _muted),
                ),
              ),
            ...visibleFoods.map((food) {
              final kcal =
                  food.nutrition.calories?.round().toString() ?? 'Sin datos';
              final p =
                  food.nutrition.protein?.toStringAsFixed(1) ?? '—';
              final c =
                  food.nutrition.carbohydrates?.toStringAsFixed(1) ?? '—';
              final f =
                  food.nutrition.fat?.toStringAsFixed(1) ?? '—';

              return Card(
                margin: const EdgeInsets.only(bottom: 8),
                elevation: 0,
                color: Colors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                  side: const BorderSide(color: Color(0xFFE6ECEC)),
                ),
                child: ListTile(
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 6,
                  ),
                  title: Text(
                    food.name,
                    style: const TextStyle(
                      fontWeight: FontWeight.w600,
                      color: _ink,
                    ),
                  ),
                  subtitle: Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Wrap(
                          spacing: 8,
                          runSpacing: 4,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            _stateBadge(
                              food.effectivePreparationLabel,
                              food.preparationState,
                            ),
                            if (food.brandName != null)
                              Text(
                                food.brandName!,
                                style: const TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w600,
                                  color: _ink,
                                ),
                              ),
                          ],
                        ),
                        const SizedBox(height: 6),
                        Text(
                          '$kcal kcal · P $p g · C $c g · G $f g (por 100 g)',
                          style: const TextStyle(fontSize: 12, color: _ink),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          food.hasPrediction
                              ? 'Estimación nutricional'
                              : '${food.effectiveSource}'
                                  '${food.fdcId != null ? ' · FDC ${food.fdcId}' : (food.barcode != null ? ' · EAN ${food.barcode}' : '')}',
                          style: const TextStyle(fontSize: 11, color: _muted),
                        ),
                      ],
                    ),
                  ),
                  trailing: const Icon(Icons.chevron_right, color: _muted),
                  onTap: _loading ? null : () => _selectFood(food),
                ),
              );
            }),
          ],

          if (_selectedFood != null) ...[
            Row(
              children: [
                _stateBadge(
                  _selectedFood!.effectivePreparationLabel,
                  _selectedFood!.preparationState,
                ),
                if (_selectedFood!.variety != null) ...[
                  const SizedBox(width: 8),
                  Text(
                    'Variedad: ${_selectedFood!.variety}',
                    style: const TextStyle(fontSize: 12, color: _muted),
                  ),
                ],
              ],
            ),
            const SizedBox(height: 8),
            Text(
              _selectedFood!.name,
              style: Theme.of(context).textTheme.titleLarge?.copyWith(
                    color: _ink,
                    fontWeight: FontWeight.bold,
                  ),
            ),
            const SizedBox(height: 10),

            if (_nutrition != null && displayedNutrition != null) ...[
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: (_nutrition!.isEstimated || _isApproximateFood)
                      ? Colors.orange.withValues(alpha: 0.10)
                      : Colors.teal.withValues(alpha: 0.08),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Icon(
                          (_nutrition!.isEstimated || _isApproximateFood)
                              ? Icons.insights
                              : Icons.verified_outlined,
                          size: 20,
                          color: _ink,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            _isApproximateFood
                                ? 'Valor aproximado (no medido)'
                                : _nutrition!.isEstimated
                                ? 'Valores estimados por Nutremio'
                                : '${_nutrition!.source ?? 'USDA FoodData Central'}'
                                    '${_nutrition!.sourceId != null ? ' · ID ${_nutrition!.sourceId}' : ''}',
                            style: const TextStyle(
                              fontWeight: FontWeight.w600,
                              color: _ink,
                            ),
                          ),
                        ),
                      ],
                    ),
                    if (_nutrition!.sourceDescription != null) ...[
                      const SizedBox(height: 4),
                      Text(
                        'Registro original: ${_nutrition!.sourceDescription}',
                        style: const TextStyle(fontSize: 11, color: _muted),
                      ),
                    ],
                    const SizedBox(height: 4),
                    const Text(
                      'Los valores son referenciales y no reemplazan el consejo médico o nutricional. Nutremio no se hace responsable por su uso.',
                      style: TextStyle(fontSize: 11, color: _ink),
                    ),
                    if (_selectedFood!.notes != null) ...[
                      const SizedBox(height: 4),
                      Text(
                        _selectedFood!.notes!,
                        style: const TextStyle(fontSize: 11, color: _ink),
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: 16),

              TextField(
                controller: _gramsController,
                onChanged: (_) => setState(() {}),
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                decoration: const InputDecoration(
                  labelText: 'Cantidad consumida (gramos)',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 8),

              Wrap(
                spacing: 8,
                runSpacing: 6,
                children: [
                  for (final preset in const [50.0, 100.0, 150.0, 200.0])
                    ActionChip(
                      label: Text('${preset.toStringAsFixed(0)} g'),
                      onPressed: () {
                        setState(() {
                          _gramsController.text = preset.toStringAsFixed(0);
                        });
                      },
                    ),
                  for (final portion in _selectedFood!.portions)
                    if (portion.grams != 100)
                      ActionChip(
                        label: Text(portion.label),
                        onPressed: () {
                          setState(() {
                            _gramsController.text =
                                portion.grams.toStringAsFixed(0);
                          });
                        },
                      ),
                ],
              ),
              const SizedBox(height: 12),

              SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: _turquoise,
                    foregroundColor: _ink,
                  ),
                  onPressed: _loading ? null : _saveFood,
                  child: const Text(
                    'Guardar alimento',
                    style: TextStyle(fontWeight: FontWeight.bold),
                  ),
                ),
              ),
              const SizedBox(height: 14),

              Text(
                'Valores para ${activeGrams.toStringAsFixed(activeGrams % 1 == 0 ? 0 : 1)} g '
                '(referencia base: ${_nutrition!.referenceUnit})',
                style: const TextStyle(
                  fontWeight: FontWeight.bold,
                  color: _ink,
                ),
              ),

              _sectionHeader('Macronutrientes'),
              _nutrientRow(
                'Calorías',
                'calories',
                displayedNutrition.calories,
                'kcal',
                ranges: displayedNutrition.ranges,
              ),
              _nutrientRow(
                'Proteínas',
                'protein',
                displayedNutrition.protein,
                'g',
                ranges: displayedNutrition.ranges,
              ),
              _nutrientRow(
                'Carbohidratos',
                'carbohydrates',
                displayedNutrition.carbohydrates,
                'g',
                ranges: displayedNutrition.ranges,
              ),
              _nutrientRow(
                'Fibra',
                'fiber',
                displayedNutrition.fiber,
                'g',
                ranges: displayedNutrition.ranges,
              ),
              _nutrientRow(
                'Azúcares',
                'sugars',
                displayedNutrition.sugars,
                'g',
                ranges: displayedNutrition.ranges,
              ),
              _nutrientRow(
                'Grasas totales',
                'fat',
                displayedNutrition.fat,
                'g',
                ranges: displayedNutrition.ranges,
              ),
              _nutrientRow(
                'Grasas saturadas',
                'saturatedFat',
                displayedNutrition.saturatedFat,
                'g',
                decimals: 2,
              ),
              _nutrientRow(
                'Grasas monoinsaturadas',
                'monounsaturatedFat',
                displayedNutrition.monounsaturatedFat,
                'g',
                decimals: 2,
              ),
              _nutrientRow(
                'Grasas poliinsaturadas',
                'polyunsaturatedFat',
                displayedNutrition.polyunsaturatedFat,
                'g',
                decimals: 2,
              ),
              _nutrientRow(
                'Colesterol',
                'cholesterol',
                displayedNutrition.cholesterol,
                'mg',
              ),
              _nutrientRow(
                'Sal',
                'salt',
                displayedNutrition.salt,
                'g',
                decimals: 2,
              ),

              _sectionHeader('Minerales'),
              _nutrientRow('Sodio', 'sodium', displayedNutrition.sodium, 'mg'),
              _nutrientRow(
                'Potasio',
                'potassium',
                displayedNutrition.potassium,
                'mg',
              ),
              _nutrientRow(
                'Calcio',
                'calcium',
                displayedNutrition.calcium,
                'mg',
              ),
              _nutrientRow(
                'Hierro',
                'iron',
                displayedNutrition.iron,
                'mg',
                decimals: 2,
              ),
              _nutrientRow(
                'Magnesio',
                'magnesium',
                displayedNutrition.magnesium,
                'mg',
              ),
              _nutrientRow(
                'Zinc',
                'zinc',
                displayedNutrition.zinc,
                'mg',
                decimals: 2,
              ),
              _nutrientRow(
                'Fósforo',
                'phosphorus',
                displayedNutrition.phosphorus,
                'mg',
              ),
              _nutrientRow(
                'Cobre',
                'copper',
                displayedNutrition.copper,
                'mg',
                decimals: 2,
              ),
              _nutrientRow(
                'Manganeso',
                'manganese',
                displayedNutrition.manganese,
                'mg',
                decimals: 2,
              ),
              _nutrientRow(
                'Selenio',
                'selenium',
                displayedNutrition.selenium,
                'µg',
              ),

              _sectionHeader('Vitaminas'),
              _nutrientRow(
                'Vitamina A',
                'vitaminA',
                displayedNutrition.vitaminA,
                'µg',
              ),
              _nutrientRow(
                'Vitamina C',
                'vitaminC',
                displayedNutrition.vitaminC,
                'mg',
              ),
              _nutrientRow(
                'Vitamina D',
                'vitaminD',
                displayedNutrition.vitaminD,
                'µg',
              ),
              _nutrientRow(
                'Vitamina E',
                'vitaminE',
                displayedNutrition.vitaminE,
                'mg',
                decimals: 2,
              ),
              _nutrientRow(
                'Vitamina K',
                'vitaminK',
                displayedNutrition.vitaminK,
                'µg',
              ),
              _nutrientRow(
                'Vitamina B1 (Tiamina)',
                'vitaminB1',
                displayedNutrition.vitaminB1,
                'mg',
                decimals: 2,
              ),
              _nutrientRow(
                'Vitamina B2 (Riboflavina)',
                'vitaminB2',
                displayedNutrition.vitaminB2,
                'mg',
                decimals: 2,
              ),
              _nutrientRow(
                'Vitamina B3 (Niacina)',
                'vitaminB3',
                displayedNutrition.vitaminB3,
                'mg',
                decimals: 2,
              ),
              _nutrientRow(
                'Vitamina B5 (Ác. pantoténico)',
                'vitaminB5',
                displayedNutrition.vitaminB5,
                'mg',
                decimals: 2,
              ),
              _nutrientRow(
                'Vitamina B6',
                'vitaminB6',
                displayedNutrition.vitaminB6,
                'mg',
                decimals: 2,
              ),
              _nutrientRow(
                'Vitamina B9 (Folato)',
                'vitaminB9',
                displayedNutrition.vitaminB9,
                'µg',
              ),
              _nutrientRow(
                'Vitamina B12',
                'vitaminB12',
                displayedNutrition.vitaminB12,
                'µg',
                decimals: 2,
              ),
              const SizedBox(height: 12),
            ],

            TextButton(
              onPressed: _loading
                  ? null
                  : () {
                      setState(() {
                        _selectedFood = null;
                        _nutrition = null;
                        _error = null;
                      });
                    },
              child: const Text('Volver a los resultados'),
            ),
          ],
          const SizedBox(height: 24),
          const Divider(),
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Fuentes y licencias de datos',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.bold,
                    color: _ink,
                  ),
                ),
                SizedBox(height: 4),
                Text(
                  'ANSES-CIQUAL 2025: tabla francesa de composición nutricional, '
                  'bajo Licence Ouverte (Etalab). https://ciqual.anses.fr',
                  style: TextStyle(fontSize: 11, color: _muted),
                ),
                SizedBox(height: 4),
                Text(
                  'Algunos alimentos chilenos tienen valores aproximados estimados por Nutremio, '
                  'marcados como "valor aproximado (no medido)".',
                  style: TextStyle(fontSize: 11, color: _muted),
                ),
                SizedBox(height: 8),
                Text(
                  'Los valores nutricionales son referenciales y no reemplazan el consejo médico o nutricional. '
                  'Nutremio no se hace responsable por el uso que se haga de estos valores.',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: _ink,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
