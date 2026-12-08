
import 'package:flutter/material.dart';

import '../domain/energy.dart';
import '../services/food_repository.dart';
import '../ui/format.dart';
import 'delete_account_screen.dart';
import 'food_search_screen.dart';

const Color contalixTurquoise = Color(0xFF72D6D0);
const Color contalixBackground = Color(0xFFF7FAFA);
const Color contalixText = Color(0xFF263B42);

class TodayScreen extends StatefulWidget {
  const TodayScreen({
    super.key,
    required this.profile,
    required this.onEditProfile,
    required this.onSignOut,
  });

  final UserProfile profile;
  final VoidCallback onEditProfile;
  final VoidCallback onSignOut;

  @override
  State<TodayScreen> createState() => _TodayScreenState();
}

class _TodayScreenState extends State<TodayScreen> {
  late Future<Map<String, double>> _totalsFuture;

  @override
  void initState() {
    super.initState();
    _totalsFuture = FoodRepository.getTodayTotals();
  }

  Future<void> _openFoodSearch() async {
    await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => const FoodSearchScreen(),
      ),
    );

    if (!mounted) return;

    setState(() {
      _totalsFuture = FoodRepository.getTodayTotals();
    });
  }

  String _formatGrams(double value) {
    return value.toStringAsFixed(1);
  }

  @override
  Widget build(BuildContext context) {
    final tdee = totalDailyEnergyExpenditure(widget.profile);
    final bmr = basalMetabolicRate(widget.profile);
    final bmrRange =
        Range(bmr * (1 - bmrUncertainty), bmr * (1 + bmrUncertainty));

    return Scaffold(
      backgroundColor: contalixBackground,
      appBar: AppBar(
        backgroundColor: contalixBackground,
        elevation: 0,
        title: const Text(
          'Contalix',
          style: TextStyle(
            color: contalixText,
            fontWeight: FontWeight.bold,
          ),
        ),
        actions: [
          IconButton(
            tooltip: 'Editar mis datos',
            icon: const Icon(Icons.edit_outlined),
            onPressed: widget.onEditProfile,
          ),
          IconButton(
            tooltip: 'Cerrar sesión',
            icon: const Icon(Icons.logout),
            onPressed: widget.onSignOut,
          ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(18, 12, 18, 28),
          children: [
            const Text(
              'Tu resumen diario',
              style: TextStyle(
                fontSize: 25,
                fontWeight: FontWeight.bold,
                color: contalixText,
              ),
            ),
            const SizedBox(height: 5),
            Text(
              'Una visión general de tu nutrición y actividad',
              style: TextStyle(
                fontSize: 14,
                color: Colors.blueGrey.shade500,
              ),
            ),
            const SizedBox(height: 22),

            // Gasto energético principal
            Container(
              padding: const EdgeInsets.symmetric(
                vertical: 22,
                horizontal: 16,
              ),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(24),
                boxShadow: [
                  BoxShadow(
                    color: Colors.black.withValues(alpha: 0.035),
                    blurRadius: 14,
                    offset: const Offset(0, 5),
                  ),
                ],
              ),
              child: Column(
                children: [
                  const Text(
                    'Gasto energético diario estimado',
                    style: TextStyle(
                      color: contalixText,
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 18),
                  _ProgressCircle(
                    value: formatRange(tdee),
                    label: 'kcal',
                    color: contalixTurquoise,
                    size: 174,
                    valueFontSize: 23,
                  ),
                  const SizedBox(height: 12),
                  Text(
                    'Estimación aproximada por día',
                    style: TextStyle(
                      color: Colors.blueGrey.shade500,
                      fontSize: 12,
                    ),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 26),

            const Text(
              'Macronutrientes',
              style: TextStyle(
                fontSize: 19,
                fontWeight: FontWeight.bold,
                color: contalixText,
              ),
            ),
            const SizedBox(height: 5),
            Text(
              'Tu consumo diario de nutrientes',
              style: TextStyle(
                fontSize: 13,
                color: Colors.blueGrey.shade500,
              ),
            ),
            const SizedBox(height: 18),

            // Totales nutricionales consultados en Supabase
            FutureBuilder<Map<String, double>>(
              future: _totalsFuture,
              builder: (context, snapshot) {
                final totals = snapshot.data;

                final protein = totals?['protein'];
                final carbohydrates = totals?['carbohydrates'];
                final fat = totals?['fat'];

                final loading = snapshot.connectionState ==
                    ConnectionState.waiting;

                final error = snapshot.hasError;

                return Column(
                  children: [
                    Wrap(
                      alignment: WrapAlignment.spaceEvenly,
                      runSpacing: 22,
                      children: [
                        _MetricCircle(
                          value: loading || error
                              ? '—'
                              : _formatGrams(protein ?? 0),
                          label: 'Proteínas',
                          subtitle: 'gramos',
                          color: const Color(0xFF72D6D0),
                        ),
                        _MetricCircle(
                          value: loading || error
                              ? '—'
                              : _formatGrams(carbohydrates ?? 0),
                          label: 'Carbohidratos',
                          subtitle: 'gramos',
                          color: const Color(0xFFF0C878),
                        ),
                        _MetricCircle(
                          value: loading || error
                              ? '—'
                              : _formatGrams(fat ?? 0),
                          label: 'Grasas',
                          subtitle: 'gramos',
                          color: const Color(0xFF91A9D8),
                        ),
                      ],
                    ),
                    if (error) ...[
                      const SizedBox(height: 10),
                      Text(
                        'No se pudieron cargar los totales nutricionales.',
                        style: TextStyle(
                          color: Colors.red.shade700,
                          fontSize: 12,
                        ),
                        textAlign: TextAlign.center,
                      ),
                    ],
                  ],
                );
              },
            ),

            const SizedBox(height: 28),

            const Text(
              'Actividad diaria',
              style: TextStyle(
                fontSize: 19,
                fontWeight: FontWeight.bold,
                color: contalixText,
              ),
            ),
            const SizedBox(height: 16),

            Wrap(
              alignment: WrapAlignment.spaceEvenly,
              runSpacing: 20,
              children: const [
                _MetricCircle(
                  value: '—',
                  label: 'Pasos',
                  subtitle: 'hoy',
                  color: Color(0xFF72D6D0),
                  size: 112,
                ),
                _MetricCircle(
                  value: '—',
                  label: 'Ejercicio',
                  subtitle: 'registrado',
                  color: Color(0xFFB8A0D9),
                  size: 112,
                ),
              ],
            ),

            const SizedBox(height: 28),

            // Metabolismo basal
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: const Color(0xFFE8F8F6),
                borderRadius: BorderRadius.circular(20),
              ),
              child: Row(
                children: [
                  const Icon(
                    Icons.local_fire_department_outlined,
                    color: Color(0xFF269D98),
                    size: 30,
                  ),
                  const SizedBox(width: 14),
                  const Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Metabolismo basal',
                          style: TextStyle(
                            color: contalixText,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        SizedBox(height: 3),
                        Text(
                          'Gasto energético en reposo',
                          style: TextStyle(
                            color: Colors.blueGrey,
                            fontSize: 12,
                          ),
                        ),
                      ],
                    ),
                  ),
                  Text(
                    '${formatRange(bmrRange)} kcal',
                    style: const TextStyle(
                      color: contalixText,
                      fontWeight: FontWeight.bold,
                      fontSize: 13,
                    ),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 18),

            // Registro de alimentos
            Card(
              elevation: 0,
              color: Colors.white,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(20),
              ),
              child: ListTile(
                contentPadding: const EdgeInsets.all(14),
                leading: Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color(0xFFE8F8F6),
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: const Icon(
                    Icons.restaurant_outlined,
                    color: Color(0xFF269D98),
                    size: 27,
                  ),
                ),
                title: const Text(
                  'Registro de alimentos',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    color: contalixText,
                  ),
                ),
                subtitle: const Text(
                  'Busca alimentos y registra cantidades',
                  style: TextStyle(fontSize: 12),
                ),
                trailing: const Icon(Icons.chevron_right),
                onTap: _openFoodSearch,
              ),
            ),

            const SizedBox(height: 12),

            Text(
              'Los valores energéticos se calculan mediante Mifflin-St Jeor '
              'y tu nivel de actividad habitual '
              '(${activityTitle(widget.profile.activity).toLowerCase()}). '
              'Son estimaciones, no mediciones.',
              style: TextStyle(
                color: Colors.blueGrey.shade500,
                fontSize: 11,
              ),
            ),

            const SizedBox(height: 18),

            TextButton(
              style: TextButton.styleFrom(
                foregroundColor: Theme.of(context).colorScheme.error,
              ),
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => const DeleteAccountScreen(),
                ),
              ),
              child: const Text('Eliminar mi cuenta'),
            ),
          ],
        ),
      ),
    );
  }
}

class _MetricCircle extends StatelessWidget {
  const _MetricCircle({
    required this.value,
    required this.label,
    required this.subtitle,
    required this.color,
    this.size = 132,
  });

  final String value;
  final String label;
  final String subtitle;
  final Color color;
  final double size;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 155,
      child: Column(
        children: [
          _ProgressCircle(
            value: value,
            label: subtitle,
            color: color,
            size: size,
            valueFontSize: 22,
          ),
          const SizedBox(height: 9),
          Text(
            label,
            textAlign: TextAlign.center,
            style: const TextStyle(
              color: contalixText,
              fontSize: 14,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ),
    );
  }
}

class _ProgressCircle extends StatelessWidget {
  const _ProgressCircle({
    required this.value,
    required this.label,
    required this.color,
    required this.size,
    required this.valueFontSize,
  });

  final String value;
  final String label;
  final Color color;
  final double size;
  final double valueFontSize;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: Stack(
        alignment: Alignment.center,
        children: [
          SizedBox(
            width: size,
            height: size,
            child: CircularProgressIndicator(
              value: 1,
              strokeWidth: 8,
              backgroundColor: color.withValues(alpha: 0.13),
              valueColor: AlwaysStoppedAnimation<Color>(
                color.withValues(alpha: 0.35),
              ),
            ),
          ),
          Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Text(
                value,
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: contalixText,
                  fontSize: valueFontSize,
                  fontWeight: FontWeight.bold,
                ),
              ),
              const SizedBox(height: 3),
              Text(
                label,
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: Colors.blueGrey.shade500,
                  fontSize: 11,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
