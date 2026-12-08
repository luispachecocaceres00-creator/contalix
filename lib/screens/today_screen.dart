
import 'package:flutter/material.dart';

import '../domain/energy.dart';
import '../services/food_repository.dart';
import '../ui/format.dart';
import 'delete_account_screen.dart';
import 'food_search_screen.dart';
import 'food_entries_screen.dart';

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
    _refreshData();
  }

  void _refreshData() {
    _totalsFuture = FoodRepository.getTodayTotals();
  }

  Future<void> _reloadData() async {
    setState(_refreshData);
  }

  Future<void> _openFoodSearch() async {
    await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => const FoodSearchScreen(),
      ),
    );

    if (!mounted) return;
    await _reloadData();
  }

  Future<void> _openFoodEntries() async {
    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => const FoodEntriesScreen(),
      ),
    );

    if (!mounted) return;
    await _reloadData();
  }

  String _formatGrams(double value) => value.toStringAsFixed(1);

  String _formatSigned(double value) {
    final rounded = value.round();
    if (rounded < 0) return '−${rounded.abs()}';
    if (rounded > 0) return '+$rounded';
    return '0';
  }

  String _formatEnergyRange(Range range, {bool signed = false}) {
    final low = signed
        ? _formatSigned(range.low)
        : range.low.round().toString();

    final high = signed
        ? _formatSigned(range.high)
        : range.high.round().toString();

    return '$low a $high';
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

            // Acciones principales.
            SizedBox(
              height: 58,
              child: ElevatedButton.icon(
                onPressed: _openFoodSearch,
                icon: const Icon(Icons.add_circle_outline, size: 24),
                label: const Text(
                  'Agregar alimento',
                  style: TextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                style: ElevatedButton.styleFrom(
                  backgroundColor: contalixTurquoise,
                  foregroundColor: contalixText,
                  elevation: 0,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(17),
                  ),
                ),
              ),
            ),

            const SizedBox(height: 11),

            SizedBox(
              height: 52,
              child: OutlinedButton.icon(
                onPressed: _openFoodEntries,
                icon: const Icon(Icons.restaurant_menu_outlined),
                label: const Text(
                  'Alimentos de hoy',
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                style: OutlinedButton.styleFrom(
                  foregroundColor: const Color(0xFF269D98),
                  side: const BorderSide(color: contalixTurquoise),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(17),
                  ),
                ),
              ),
            ),

            const SizedBox(height: 28),

            // Calorías consumidas y balance energético.
            FutureBuilder<Map<String, double>>(
              future: _totalsFuture,
              builder: (context, snapshot) {
                if (snapshot.connectionState == ConnectionState.waiting) {
                  return const Center(
                    child: Padding(
                      padding: EdgeInsets.all(30),
                      child: CircularProgressIndicator(
                        color: contalixTurquoise,
                      ),
                    ),
                  );
                }

                if (snapshot.hasError) {
                  return const Text(
                    'No se pudieron cargar los datos energéticos.',
                    textAlign: TextAlign.center,
                  );
                }

                final calories = snapshot.data?['calories'] ?? 0;
                final intakeRange = Range(
                  calories * 0.90,
                  calories * 1.10,
                );

                final balanceRange = Range(
                  intakeRange.low - tdee.high,
                  intakeRange.high - tdee.low,
                );

                return Column(
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: _SummaryCircle(
                            title: 'Calorías consumidas',
                            value: _formatEnergyRange(intakeRange),
                            color: contalixTurquoise,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: _SummaryCircle(
                            title: 'Balance energético',
                            value: _formatEnergyRange(
                              balanceRange,
                              signed: true,
                            ),
                            color: const Color(0xFF91A9D8),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 18),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 18,
                        vertical: 15,
                      ),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(18),
                      ),
                      child: Row(
                        children: [
                          const Icon(
                            Icons.local_fire_department_outlined,
                            color: Color(0xFF269D98),
                            size: 27,
                          ),
                          const SizedBox(width: 12),
                          const Expanded(
                            child: Text(
                              'Gasto energético estimado',
                              style: TextStyle(
                                color: contalixText,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                          Text(
                            '${formatRange(tdee)} kcal',
                            style: const TextStyle(
                              color: contalixText,
                              fontWeight: FontWeight.bold,
                              fontSize: 13,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 7),
                    Text(
                      'El consumo usa un margen provisional de ±10 %. '
                      'El balance combina ese margen con el del gasto estimado.',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: Colors.blueGrey.shade500,
                        fontSize: 11,
                      ),
                    ),
                  ],
                );
              },
            ),

            const SizedBox(height: 28),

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

            FutureBuilder<Map<String, double>>(
              future: _totalsFuture,
              builder: (context, snapshot) {
                final totals = snapshot.data;
                final loading =
                    snapshot.connectionState == ConnectionState.waiting;
                final error = snapshot.hasError;

                return Column(
                  children: [
                    Wrap(
                      alignment: WrapAlignment.spaceEvenly,
                      runSpacing: 20,
                      children: [
                        _MetricCircle(
                          value: loading || error
                              ? '—'
                              : _formatGrams(totals?['protein'] ?? 0),
                          label: 'Proteínas',
                          subtitle: 'gramos',
                          color: contalixTurquoise,
                        ),
                        _MetricCircle(
                          value: loading || error
                              ? '—'
                              : _formatGrams(
                                  totals?['carbohydrates'] ?? 0,
                                ),
                          label: 'Carbohidratos',
                          subtitle: 'gramos',
                          color: const Color(0xFFF0C878),
                        ),
                        _MetricCircle(
                          value: loading || error
                              ? '—'
                              : _formatGrams(totals?['fat'] ?? 0),
                          label: 'Grasas',
                          subtitle: 'gramos',
                          color: const Color(0xFF91A9D8),
                        ),
                      ],
                    ),
                    if (error)
                      const Padding(
                        padding: EdgeInsets.only(top: 10),
                        child: Text(
                          'No se pudieron cargar los macronutrientes.',
                          style: TextStyle(color: Colors.red, fontSize: 12),
                        ),
                      ),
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
                  color: contalixTurquoise,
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

            // Metabolismo basal.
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

            Text(
              'El gasto energético se estima mediante Mifflin-St Jeor '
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

class _SummaryCircle extends StatelessWidget {
  const _SummaryCircle({
    required this.title,
    required this.value,
    required this.color,
  });

  final String title;
  final String value;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        SizedBox(
          width: 158,
          height: 158,
          child: Stack(
            alignment: Alignment.center,
            children: [
              SizedBox(
                width: 158,
                height: 158,
                child: CircularProgressIndicator(
                  value: 1,
                  strokeWidth: 9,
                  backgroundColor: color.withValues(alpha: 0.13),
                  valueColor: AlwaysStoppedAnimation<Color>(
                    color.withValues(alpha: 0.4),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 13),
                child: Text(
                  value,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    color: contalixText,
                    fontSize: 17,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 10),
        Text(
          title,
          textAlign: TextAlign.center,
          style: const TextStyle(
            color: contalixText,
            fontSize: 13,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 3),
        Text(
          'kcal',
          style: TextStyle(
            color: Colors.blueGrey.shade500,
            fontSize: 11,
          ),
        ),
      ],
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
