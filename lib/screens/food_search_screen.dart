```dart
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
          _error = 'No se encontraron alimentos genéricos.';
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
      final nutrition = await FoodRepository.getNutrition(food.fdcId);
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
      setState(() => _error = 'No se pudo guardar el alimento.');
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
            Text(_error!, style: const TextStyle(color: Colors.red)),

          if (_selectedFood == null)
            ..._foods.map((food) {
              return ListTile(
                title: Text(food.name),
                subtitle: Text(food.dataType),
                trailing: const Icon(Icons.chevron_right),
                onTap: _loading ? null : () => _selectFood(food),
              );
            }),

          if (_selectedFood != null) ...[
            Text(
              _selectedFood!.name,
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 12),

            if (_nutrition != null) ...[
              const Text('Valores nutricionales por cada 100 g'),
              const SizedBox(height: 8),
              Text('Calorías: ${_format(_nutrition!.calories, 'kcal')}'),
              Text('Proteínas: ${_format(_nutrition!.protein, 'g')}'),
              Text('Carbohidratos: ${_format(_nutrition!.carbohydrates, 'g')}'),
              Text('Grasas: ${_format(_nutrition!.fat, 'g')}'),
              Text('Fibra: ${_format(_nutrition!.fiber, 'g')}'),
              Text('Hierro: ${_format(_nutrition!.iron, 'mg')}'),
              Text('Zinc: ${_format(_nutrition!.zinc, 'mg')}'),
              Text('Magnesio: ${_format(_nutrition!.magnesium, 'mg')}'),
              Text('Vitamina C: ${_format(_nutrition!.vitaminC, 'mg')}'),
              Text('Vitamina B12: ${_format(_nutrition!.vitaminB12, 'µg')}'),
              Text('Vitamina A: ${_format(_nutrition!.vitaminA, 'µg')}'),
              Text('Calcio: ${_format(_nutrition!.calcium, 'mg')}'),
              Text('Potasio: ${_format(_nutrition!.potassium, 'mg')}'),
              Text('Sodio: ${_format(_nutrition!.sodium, 'mg')}'),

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
              ElevatedButton(
                onPressed: _loading ? null : _saveFood,
                child: const Text('Guardar alimento'),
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
```
