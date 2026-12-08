
import 'package:flutter/material.dart';
import '../services/food_repository.dart';
import '../domain/nutrition.dart';

class FoodSearchScreen extends StatefulWidget {
  const FoodSearchScreen({super.key});

  @override
  State<FoodSearchScreen> createState() => _FoodSearchScreenState();
}

class _FoodSearchScreenState extends State<FoodSearchScreen> {
  final _searchController = TextEditingController();
  final _gramsController = TextEditingController(text: '100');

  List<FoodItem> _foods = [];
  FoodItem? _selectedFood;
  Nutrition? _nutrition;

  bool _loading = false;
  String? _error;

  Future<void> _search() async {
    final query = _searchController.text.trim();
    if (query.length < 2) return;

    setState(() {
      _loading = true;
      _error = null;
      _selectedFood = null;
      _nutrition = null;
      _foods = [];
    });

    try {
      final results = await FoodRepository.search(query);
      if (!mounted) return;

      setState(() {
        _foods = results;
        if (results.isEmpty) {
          _error = 'No se encontraron alimentos adecuados.';
        }
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'No se pudo realizar la búsqueda.';
      });
    } finally {
      if (mounted) {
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

    final grams = double.tryParse(
      _gramsController.text.replaceAll(',', '.'),
    );

    if (grams == null || grams <= 0) {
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

  String _format(double? value, String unit) {
    if (value == null) return 'No disponible';
    return '${value.toStringAsFixed(1)} $unit';
  }

  String _formatNutrient(
    String key,
    double? value,
    String unit,
  ) {
    if (value == null) return 'No disponible';

    final range = _nutrition?.ranges[key];

    if (range == null) {
      return _format(value, unit);
    }

    return '${value.toStringAsFixed(1)} $unit '
        '(${range.low.toStringAsFixed(1)}–'
        '${range.high.toStringAsFixed(1)} $unit)';
  }

  Widget _nutrientRow(String label, String key, double? value, String unit) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(child: Text(label)),
          const SizedBox(width: 12),
          Flexible(
            child: Text(
              _formatNutrient(key, value, unit),
              textAlign: TextAlign.end,
              style: const TextStyle(fontWeight: FontWeight.w500),
            ),
          ),
        ],
      ),
    );
  }

  @override
  void dispose() {
    _searchController.dispose();
    _gramsController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Buscar alimentos')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          TextField(
            controller: _searchController,
            textInputAction: TextInputAction.search,
            onSubmitted: (_) => _search(),
            decoration: InputDecoration(
              labelText: 'Nombre del alimento',
              hintText: 'Ej. lentejas, arroz, huevo',
              suffixIcon: IconButton(
                icon: const Icon(Icons.search),
                onPressed: _loading ? null : _search,
              ),
              border: const OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 16),

          if (_loading)
            const Center(child: CircularProgressIndicator()),

          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Text(
                _error!,
                style: const TextStyle(color: Colors.red),
              ),
            ),

          if (_selectedFood == null)
            ..._foods.map((food) {
              return ListTile(
                title: Text(food.name),
                subtitle: Text(
                  food.hasPrediction
                      ? 'Estimación nutricional'
                      : food.dataType,
                ),
                trailing: const Icon(Icons.chevron_right),
                onTap: _loading ? null : () => _selectFood(food),
              );
            }),

          if (_selectedFood != null) ...[
            Text(
              _selectedFood!.name,
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 8),

            if (_nutrition != null) ...[
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: _nutrition!.isEstimated
                      ? Colors.orange.withValues(alpha: 0.10)
                      : Colors.teal.withValues(alpha: 0.10),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Row(
                  children: [
                    Icon(
                      _nutrition!.isEstimated
                          ? Icons.insights
                          : Icons.verified_outlined,
                      size: 20,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        _nutrition!.isEstimated
                            ? 'Valores estimados por Contalix'
                            : 'Datos nutricionales de USDA',
                        style: const TextStyle(
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              const Text(
                'Valores nutricionales por cada 100 g',
                style: TextStyle(fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 8),

              _nutrientRow(
                'Calorías',
                'calories',
                _nutrition!.calories,
                'kcal',
              ),
              _nutrientRow(
                'Proteínas',
                'protein',
                _nutrition!.protein,
                'g',
              ),
              _nutrientRow(
                'Carbohidratos',
                'carbohydrates',
                _nutrition!.carbohydrates,
                'g',
              ),
              _nutrientRow(
                'Grasas',
                'fat',
                _nutrition!.fat,
                'g',
              ),
              _nutrientRow('Fibra', 'fiber', _nutrition!.fiber, 'g'),
              _nutrientRow('Hierro', 'iron', _nutrition!.iron, 'mg'),
              _nutrientRow('Zinc', 'zinc', _nutrition!.zinc, 'mg'),
              _nutrientRow(
                'Magnesio',
                'magnesium',
                _nutrition!.magnesium,
                'mg',
              ),
              _nutrientRow(
                'Vitamina C',
                'vitaminC',
                _nutrition!.vitaminC,
                'mg',
              ),
              _nutrientRow(
                'Vitamina B12',
                'vitaminB12',
                _nutrition!.vitaminB12,
                'µg',
              ),
              _nutrientRow(
                'Vitamina A',
                'vitaminA',
                _nutrition!.vitaminA,
                'µg',
              ),
              _nutrientRow(
                'Calcio',
                'calcium',
                _nutrition!.calcium,
                'mg',
              ),
              _nutrientRow(
                'Potasio',
                'potassium',
                _nutrition!.potassium,
                'mg',
              ),
              _nutrientRow(
                'Sodio',
                'sodium',
                _nutrition!.sodium,
                'mg',
              ),

              const SizedBox(height: 20),
              TextField(
                controller: _gramsController,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                decoration: const InputDecoration(
                  labelText: 'Cantidad consumida (gramos)',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  onPressed: _loading ? null : _saveFood,
                  child: const Text('Guardar alimento'),
                ),
              ),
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
        ],
      ),
    );
  }
}
