
import 'package:flutter/material.dart';

import '../domain/energy.dart';
import '../services/food_repository.dart';
import '../ui/format.dart';
import 'delete_account_screen.dart';
import 'food_search_screen.dart';
import 'food_entries_screen.dart';

const Color contalixTurquoise = Color(0xFF83D5CF);
const Color contalixPink = Color(0xFFF2C9D5);
const Color contalixBackground = Color(0xFFFCFCFC);
const Color contalixText = Color(0xFF263B42);
const Color contalixMuted = Color(0xFF879397);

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
            fontSize: 23,
          ),
        ),
        actions: [
          IconButton(
            tooltip: 'Editar mis datos',
            icon: const Icon(Icons.edit_outlined, color: contalixText),
            onPressed: widget.onEditProfile,
          ),
          IconButton(
            tooltip: 'Cerrar sesión',
            icon: const Icon(Icons.logout, color: contalixText),
            onPressed: widget.onSignOut,
          ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(18, 8, 18, 28),
          children: [
            const Text(
              'Tu resumen diario',
              style: TextStyle(
                fontSize: 24,
                fontWeight: FontWeight.bold,
                color: contalixText,
              ),
            ),
            const SizedBox(height: 5),
            const Text(
              'Tu nutrición y actividad de hoy',
              style: TextStyle(fontSize: 13, color: contalixMuted),
            ),

            const SizedBox(height: 22),

            // Acciones actuales: se conservan mientras integramos el asistente.
            Row(
              children: [
                Expanded(
                  child: ElevatedButton.icon(
                    onPressed: _openFoodSearch,
                    icon: const Icon(Icons.add, size: 20),
                    label: const Text(
                      'Agregar alimento',
                      style: TextStyle(fontWeight: FontWeight.w600),
                    ),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: contalixTurquoise,
                      foregroundColor: contalixText,
                      elevation: 0,
                      padding: const EdgeInsets.symmetric(vertical: 15),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                OutlinedButton(
                  onPressed: _openFoodEntries,
                  style: OutlinedButton.styleFrom(
                    foregroundColor: contalixText,
                    side: const BorderSide(color: Color(0xFFE5E9E9)),
                    padding: const EdgeInsets.symmetric(
                      vertical: 15,
                      horizontal: 15,
                    ),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(16),
                    ),
                  ),
                  child: const Icon(Icons.restaurant_menu_outlined),
                ),
              ],
            ),

            const SizedBox(height: 26),

            // Dos indicadores principales.
            FutureBuilder<Map<String, double>>(
              future: _totalsFuture,
              builder: (context, snapshot) {
                if (snapshot.connectionState == ConnectionState.waiting) {
                  return const Padding(
                    padding: EdgeInsets.all(35),
                    child: Center(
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

                final isDeficit = balanceRange.high < 0;
                final isSurplus = balanceRange.low > 0;

                final balanceTitle = isDeficit
                    ? 'Déficit estimado'
                    : isSurplus
                        ? 'Superávit estimado'
                        : 'Balance estimado';

                return Column(
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: _MainCircle(
                            title: 'Calorías ingeridas',
                            value: _formatEnergyRange(intakeRange),
                            color: contalixTurquoise,
                            background: const Color(0xFFF0FAF9),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: _MainCircle(
                            title: balanceTitle,
                            value: _formatEnergyRange(
                              balanceRange,
                              signed: true,
                            ),
                            color: contalixPink,
                            background: const Color(0xFFFFF6F8),
                          ),
                        ),
                      ],
                    ),

                    const SizedBox(height: 17),

                    // Gasto energético: dato secundario y discreto.
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        const Icon(
                          Icons.local_fire_department_outlined,
                          size: 16,
                          color: contalixMuted,
                        ),
                        const SizedBox(width: 5),
                        const Text(
                          'Gasto total estimado:',
                          style: TextStyle(
                            fontSize: 12,
                            color: contalixMuted,
                          ),
                        ),
                        const SizedBox(width: 5),
                        Text(
                          '${formatRange(tdee)} kcal',
                          style: const TextStyle(
                            fontSize: 12,
                            color: contalixText,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ],
                    ),

                    const SizedBox(height: 7),

                    Text(
                      'Estimaciones con márgenes de incertidumbre.',
                      style: TextStyle(
                        color: Colors.blueGrey.shade300,
                        fontSize: 10,
                      ),
                    ),
                  ],
                );
              },
            ),

            const SizedBox(height: 30),

            const _SectionTitle(
              title: 'Macronutrientes',
              subtitle: 'Tu consumo de hoy',
            ),

            const SizedBox(height: 17),

            FutureBuilder<Map<String, double>>(
              future: _totalsFuture,
              builder: (context, snapshot) {
                final totals = snapshot.data;
                final loading =
                    snapshot.connectionState == ConnectionState.waiting;
                final error = snapshot.hasError;

                return Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    _MacroCircle(
                      value: loading || error
                          ? '—'
                          : _formatGrams(totals?['protein'] ?? 0),
                      label: 'Proteínas',
                      color: contalixTurquoise,
                    ),
                    _MacroCircle(
                      value: loading || error
                          ? '—'
                          : _formatGrams(
                              totals?['carbohydrates'] ?? 0,
                            ),
                      label: 'Carbohidratos',
                      color: contalixPink,
                    ),
                    _MacroCircle(
                      value: loading || error
                          ? '—'
                          : _formatGrams(totals?['fat'] ?? 0),
                      label: 'Grasas',
                      color: const Color(0xFFD9E2E3),
                    ),
                  ],
                );
              },
            ),

            const SizedBox(height: 30),

            // Micronutrientes: se muestra el espacio, sin inventar datos.
            Container(
              padding: const EdgeInsets.all(17),
              decoration: BoxDecoration(
                color: const Color(0xFFFFF7F9),
                borderRadius: BorderRadius.circular(20),
                border: Border.all(
                  color: const Color(0xFFF5E5EA),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Row(
                    children: [
                      Icon(
                        Icons.spa_outlined,
                        color: Color(0xFFD69AAA),
                        size: 21,
                      ),
                      SizedBox(width: 8),
                      Text(
                        'Micronutrientes',
                        style: TextStyle(
                          color: contalixText,
                          fontSize: 17,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 9),
                  Text(
                    'Aquí podrás consultar vitaminas y minerales '
                    'consumidos, sus objetivos diarios y los nutrientes '
                    'que te faltan.',
                    style: TextStyle(
                      color: Colors.blueGrey.shade600,
                      fontSize: 12,
                      height: 1.45,
                    ),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 22),

            // Actividad diaria actual.
            const _SectionTitle(
              title: 'Actividad diaria',
              subtitle: 'Datos de actividad',
            ),
            const SizedBox(height: 15),

            Row(
              children: [
                Expanded(
                  child: _SmallInfoCard(
                    icon: Icons.directions_walk_outlined,
                    title: 'Pasos',
                    value: '—',
                    color: const Color(0xFFEAF7F6),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: _SmallInfoCard(
                    icon: Icons.fitness_center_outlined,
                    title: 'Ejercicio',
                    value: '—',
                    color: const Color(0xFFFFF2F5),
                  ),
                ),
              ],
            ),

            const SizedBox(height: 22),

            // Metabolismo basal, también secundario.
            Container(
              padding: const EdgeInsets.symmetric(
                horizontal: 15,
                vertical: 13,
              ),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(15),
              ),
              child: Row(
                children: [
                  const Icon(
                    Icons.local_fire_department_outlined,
                    color: contalixMuted,
                    size: 21,
                  ),
                  const SizedBox(width: 10),
                  const Expanded(
                    child: Text(
                      'Metabolismo basal estimado',
                      style: TextStyle(
                        color: contalixMuted,
                        fontSize: 12,
                      ),
                    ),
                  ),
                  Text(
                    '${formatRange(bmrRange)} kcal',
                    style: const TextStyle(
                      color: contalixText,
                      fontWeight: FontWeight.w600,
                      fontSize: 12,
                    ),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 25),

            // Espacio reservado para el futuro asistente GPT.
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: const Color(0xFFF1FAF9),
                borderRadius: BorderRadius.circular(20),
                border: Border.all(
                  color: const Color(0xFFDDEFEF),
                ),
              ),
              child: const Row(
                children: [
                  CircleAvatar(
                    radius: 22,
                    backgroundColor: contalixTurquoise,
                    child: Icon(
                      Icons.auto_awesome,
                      color: contalixText,
                      size: 22,
                    ),
                  ),
                  SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Tu asistente nutricional',
                          style: TextStyle(
                            color: contalixText,
                            fontWeight: FontWeight.bold,
                            fontSize: 14,
                          ),
                        ),
                        SizedBox(height: 3),
                        Text(
                          'Próximamente podrás registrar tus comidas '
                          'conversando con la IA.',
                          style: TextStyle(
                            color: contalixMuted,
                            fontSize: 11,
                            height: 1.4,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 22),

            Text(
              'El gasto energético se estima mediante Mifflin-St Jeor '
              'y tu nivel de actividad habitual '
              '(${activityTitle(widget.profile.activity).toLowerCase()}). '
              'Son estimaciones, no mediciones.',
              style: TextStyle(
                color: Colors.blueGrey.shade400,
                fontSize: 10,
                height: 1.4,
              ),
            ),

            const SizedBox(height: 14),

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

class _SectionTitle extends StatelessWidget {
  const _SectionTitle({
    required this.title,
    required this.subtitle,
  });

  final String title;
  final String subtitle;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: const TextStyle(
            color: contalixText,
            fontSize: 19,
            fontWeight: FontWeight.bold,
          ),
        ),
        const SizedBox(height: 3),
        Text(
          subtitle,
          style: const TextStyle(
            color: contalixMuted,
            fontSize: 12,
          ),
        ),
      ],
    );
  }
}

class _MainCircle extends StatelessWidget {
  const _MainCircle({
    required this.title,
    required this.value,
    required this.color,
    required this.background,
  });

  final String title;
  final String value;
  final Color color;
  final Color background;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Container(
          width: 154,
          height: 154,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: background,
            border: Border.all(
              color: color,
              width: 7,
            ),
          ),
          child: Center(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8),
              child: Text(
                value,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  color: contalixText,
                  fontSize: 19,
                  fontWeight: FontWeight.bold,
                ),
              ),
            ),
          ),
        ),
        const SizedBox(height: 10),
        Text(
          title,
          textAlign: TextAlign.center,
          style: const TextStyle(
            color: contalixText,
            fontSize: 12,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 2),
        const Text(
          'kcal',
          style: TextStyle(
            color: contalixMuted,
            fontSize: 10,
          ),
        ),
      ],
    );
  }
}

class _MacroCircle extends StatelessWidget {
  const _MacroCircle({
    required this.value,
    required this.label,
    required this.color,
  });

  final String value;
  final String label;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 105,
      child: Column(
        children: [
          Container(
            width: 98,
            height: 98,
            decoration: BoxDecoration(
              color: color.withValues(alpha: 0.13),
              shape: BoxShape.circle,
              border: Border.all(
                color: color,
                width: 5,
              ),
            ),
            child: Center(
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Text(
                    value,
                    style: const TextStyle(
                      color: contalixText,
                      fontSize: 20,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  const Text(
                    'gramos',
                    style: TextStyle(
                      color: contalixMuted,
                      fontSize: 10,
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 8),
          Text(
            label,
            textAlign: TextAlign.center,
            style: const TextStyle(
              color: contalixText,
              fontSize: 12,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ),
    );
  }
}

class _SmallInfoCard extends StatelessWidget {
  const _SmallInfoCard({
    required this.icon,
    required this.title,
    required this.value,
    required this.color,
  });

  final IconData icon;
  final String title;
  final String value;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Row(
        children: [
          Icon(icon, color: contalixMuted, size: 22),
          const SizedBox(width: 9),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: const TextStyle(
                    color: contalixMuted,
                    fontSize: 11,
                  ),
                ),
                const SizedBox(height: 3),
                Text(
                  value,
                  style: const TextStyle(
                    color: contalixText,
                    fontSize: 15,
                    fontWeight: FontWeight.bold,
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
