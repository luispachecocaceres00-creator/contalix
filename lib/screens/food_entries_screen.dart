
import 'package:flutter/material.dart';

import '../services/food_repository.dart';
import 'food_search_screen.dart';

const Color _turquoise = Color(0xFF72D6D0);
const Color _background = Color(0xFFF7FAFA);
const Color _text = Color(0xFF263B42);

class FoodEntriesScreen extends StatefulWidget {
  const FoodEntriesScreen({super.key});

  @override
  State<FoodEntriesScreen> createState() => _FoodEntriesScreenState();
}

class _FoodEntriesScreenState extends State<FoodEntriesScreen> {
  late Future<List<Map<String, dynamic>>> _entriesFuture;

  @override
  void initState() {
    super.initState();
    _loadEntries();
  }

  void _loadEntries() {
    _entriesFuture = FoodRepository.getTodayEntries();
  }

  Future<void> _openFoodSearch() async {
    final saved = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => const FoodSearchScreen(),
      ),
    );

    if (!mounted) return;
    if (saved == true) {
      setState(_loadEntries);
    }
  }

  double _number(dynamic value) {
    if (value is num) return value.toDouble();
    return double.tryParse(value?.toString() ?? '') ?? 0;
  }

  Future<void> _deleteEntry(Map<String, dynamic> entry) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Eliminar alimento'),
        content: Text(
          '¿Quieres eliminar "${entry['food_name']}" de tu registro de hoy?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Cancelar'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text(
              'Eliminar',
              style: TextStyle(color: Colors.red),
            ),
          ),
        ],
      ),
    );

    if (confirmed != true || !mounted) return;

    try {
      await FoodRepository.deleteFoodEntry(entry['id'].toString());

      if (!mounted) return;

      setState(_loadEntries);

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Alimento eliminado')),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('No se pudo eliminar: $e')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: _background,
      appBar: AppBar(
        backgroundColor: _background,
        elevation: 0,
        iconTheme: const IconThemeData(color: _text),
        title: const Text(
          'Alimentos de hoy',
          style: TextStyle(
            color: _text,
            fontWeight: FontWeight.bold,
          ),
        ),
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _openFoodSearch,
        backgroundColor: _turquoise,
        foregroundColor: _text,
        icon: const Icon(Icons.add),
        label: const Text(
          'Añadir alimento',
          style: TextStyle(fontWeight: FontWeight.w700),
        ),
      ),
      body: SafeArea(
        child: FutureBuilder<List<Map<String, dynamic>>>(
          future: _entriesFuture,
          builder: (context, snapshot) {
            if (snapshot.connectionState == ConnectionState.waiting) {
              return const Center(
                child: CircularProgressIndicator(color: _turquoise),
              );
            }

            if (snapshot.hasError) {
              return const Center(
                child: Text('No se pudo cargar el registro de alimentos.'),
              );
            }

            final entries = snapshot.data ?? [];

            if (entries.isEmpty) {
              return Center(
                child: Padding(
                  padding: const EdgeInsets.all(28),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        Icons.restaurant_outlined,
                        size: 48,
                        color: Colors.blueGrey.shade300,
                      ),
                      const SizedBox(height: 14),
                      const Text(
                        'Todavía no has registrado alimentos hoy.',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          color: _text,
                          fontSize: 16,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
              );
            }

            final totalCalories = entries.fold<double>(
              0,
              (sum, entry) => sum + _number(entry['calories']),
            );

            final totalProtein = entries.fold<double>(
              0,
              (sum, entry) => sum + _number(entry['protein']),
            );

            final totalCarbs = entries.fold<double>(
              0,
              (sum, entry) => sum + _number(entry['carbohydrates']),
            );

            final totalFat = entries.fold<double>(
              0,
              (sum, entry) => sum + _number(entry['fat']),
            );

            return ListView(
              padding: const EdgeInsets.fromLTRB(18, 12, 18, 88),
              children: [
                Container(
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(
                    color: const Color(0xFFE8F8F6),
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Resumen de alimentos',
                        style: TextStyle(
                          color: _text,
                          fontWeight: FontWeight.bold,
                          fontSize: 16,
                        ),
                      ),
                      const SizedBox(height: 14),
                      Text(
                        '${totalCalories.round()} kcal',
                        style: const TextStyle(
                          color: _text,
                          fontWeight: FontWeight.bold,
                          fontSize: 27,
                        ),
                      ),
                      const SizedBox(height: 12),
                      Wrap(
                        spacing: 18,
                        runSpacing: 8,
                        children: [
                          _MacroSummary(
                            label: 'Proteínas',
                            value: totalProtein,
                          ),
                          _MacroSummary(
                            label: 'Carbohidratos',
                            value: totalCarbs,
                          ),
                          _MacroSummary(
                            label: 'Grasas',
                            value: totalFat,
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 22),
                const Text(
                  'Alimentos registrados',
                  style: TextStyle(
                    color: _text,
                    fontSize: 19,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                const SizedBox(height: 12),
                Container(
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(18),
                  ),
                  child: Column(
                    children: [
                      for (int i = 0; i < entries.length; i++) ...[
                        ListTile(
                          contentPadding: const EdgeInsets.symmetric(
                            horizontal: 16,
                            vertical: 7,
                          ),
                          title: Text(
                            entries[i]['food_name']?.toString() ?? 'Alimento',
                            style: const TextStyle(
                              color: _text,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          subtitle: Padding(
                            padding: const EdgeInsets.only(top: 5),
                            child: Text(
                              '${_number(entries[i]['quantity_grams']).toStringAsFixed(0)} g'
                              '  ·  P ${_number(entries[i]['protein']).toStringAsFixed(1)} g'
                              '  ·  C ${_number(entries[i]['carbohydrates']).toStringAsFixed(1)} g'
                              '  ·  G ${_number(entries[i]['fat']).toStringAsFixed(1)} g',
                              style: TextStyle(
                                color: Colors.blueGrey.shade500,
                                fontSize: 11,
                              ),
                            ),
                          ),
                          trailing: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                '${_number(entries[i]['calories']).round()} kcal',
                                style: const TextStyle(
                                  color: _text,
                                  fontWeight: FontWeight.bold,
                                  fontSize: 12,
                                ),
                              ),
                              IconButton(
                                tooltip: 'Eliminar alimento',
                                visualDensity: VisualDensity.compact,
                                onPressed: () => _deleteEntry(entries[i]),
                                icon: const Icon(
                                  Icons.delete_outline,
                                  color: Colors.redAccent,
                                  size: 20,
                                ),
                              ),
                            ],
                          ),
                        ),
                        if (i < entries.length - 1)
                          const Divider(height: 1, indent: 16, endIndent: 16),
                      ],
                    ],
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _MacroSummary extends StatelessWidget {
  const _MacroSummary({
    required this.label,
    required this.value,
  });

  final String label;
  final double value;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(
            color: Colors.blueGrey,
            fontSize: 11,
          ),
        ),
        Text(
          '${value.toStringAsFixed(1)} g',
          style: const TextStyle(
            color: _text,
            fontWeight: FontWeight.w600,
            fontSize: 13,
          ),
        ),
      ],
    );
  }
}
