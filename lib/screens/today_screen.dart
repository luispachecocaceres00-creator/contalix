
import 'package:flutter/material.dart';
import '../ui/metabolism_logo.dart';
import '../domain/energy.dart';
import '../services/food_repository.dart';
import '../ui/format.dart';
import 'delete_account_screen.dart';
import 'food_entries_screen.dart';
import 'food_search_screen.dart';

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
  final TextEditingController _messageController = TextEditingController();

  @override
  void initState() {
    super.initState();
    _refreshData();
  }

  @override
  void dispose() {
    _messageController.dispose();
    super.dispose();
  }

  void _refreshData() {
    _totalsFuture = FoodRepository.getTodayTotals();
  }

  Future<void> _reloadData() async {
    setState(_refreshData);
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

  Future<void> _openFoodSearch() async {
    final saved = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => const FoodSearchScreen(),
      ),
    );

    if (!mounted) return;
    if (saved == true) {
      await _reloadData();
    }
  }

  void _sendMessage() {
    if (_messageController.text.trim().isEmpty) return;

    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text(
          'El asistente IA todavía no está conectado. '
          'Estamos preparando esa integración.',
        ),
      ),
    );
  }

  void _showVoiceMessage() {
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text(
          'El dictado por voz se conectará en la siguiente etapa.',
        ),
      ),
    );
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
        title: const Row(
  children: [
    MetabolismLogo(size: 36),
    SizedBox(width: 9),
    Text(
      'Nutremio',
      style: TextStyle(
        color: contalixText,
        fontWeight: FontWeight.bold,
        fontSize: 23,
      ),
    ),
  ],
),
        actions: [
          IconButton(
            tooltip: 'Historial de alimentos',
            icon: const Icon(
              Icons.restaurant_menu_outlined,
              color: contalixText,
            ),
            onPressed: _openFoodEntries,
          ),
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
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _openFoodSearch,
        backgroundColor: contalixTurquoise,
        foregroundColor: contalixText,
        icon: const Icon(Icons.add),
        label: const Text(
          'Añadir alimento',
          style: TextStyle(fontWeight: FontWeight.w700),
        ),
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(18, 8, 18, 88),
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

            // Indicadores principales.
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
                          : _formatGrams(totals?['carbohydrates'] ?? 0),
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

            // Micronutrientes y referencias diarias.
            const _SectionTitle(
              title: 'Micronutrientes',
              subtitle: 'Referencias diarias orientativas para adultos',
            ),
            const SizedBox(height: 13),

            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: const Color(0xFFFFF7F9),
                borderRadius: BorderRadius.circular(19),
                border: Border.all(
                  color: const Color(0xFFF5E5EA),
                ),
              ),
              child: Column(
                children: const [
                  _MicroRow(
                    name: 'Hierro',
                    amount: '8 mg',
                  ),
                  _MicroRow(
                    name: 'Zinc',
                    amount: '10 mg',
                  ),
                  _MicroRow(
                    name: 'Magnesio',
                    amount: '320 mg',
                  ),
                  _MicroRow(
                    name: 'Vitamina C',
                    amount: '75 mg',
                  ),
                  _MicroRow(
                    name: 'Vitamina B12',
                    amount: '2,4 µg',
                  ),
                  _MicroRow(
                    name: 'Vitamina A',
                    amount: '900 µg',
                  ),
                  _MicroRow(
                    name: 'Calcio',
                    amount: '1.000 mg',
                  ),
                  _MicroRow(
                    name: 'Potasio',
                    amount: '3.400 mg',
                  ),
                  _MicroRow(
                    name: 'Folato (B9)',
                    amount: '400 µg',
                  ),
                  _MicroRow(
                    name: 'Vitamina D',
                    amount: '15 µg',
                    last: true,
                  ),
                  SizedBox(height: 12),
                  Text(
                    'El consumo registrado aparecerá cuando conectemos '
                    'los datos de vitaminas y minerales de los alimentos. '
                    'Estas cifras son referencias orientativas, no tu '
                    'consumo actual.',
                    style: TextStyle(
                      color: contalixMuted,
                      fontSize: 10,
                      height: 1.4,
                    ),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 25),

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

            // Asistente conversacional.
            Container(
              padding: const EdgeInsets.all(15),
              decoration: BoxDecoration(
                color: const Color(0xFFF1FAF9),
                borderRadius: BorderRadius.circular(20),
                border: Border.all(
                  color: const Color(0xFFDDEFEF),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Row(
                    children: [
                      CircleAvatar(
                        radius: 19,
                        backgroundColor: contalixTurquoise,
                        child: Icon(
                          Icons.auto_awesome,
                          color: contalixText,
                          size: 20,
                        ),
                      ),
                      SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          'Tu asistente nutricional',
                          style: TextStyle(
                            color: contalixText,
                            fontWeight: FontWeight.bold,
                            fontSize: 15,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 13),
                  const Text(
                    'Cuéntame qué comiste, qué cantidad o qué actividad '
                    'realizaste. También podrás preguntarme sobre tu nutrición.',
                    style: TextStyle(
                      color: contalixMuted,
                      fontSize: 12,
                      height: 1.4,
                    ),
                  ),
                  const SizedBox(height: 13),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 5,
                    ),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(
                        color: const Color(0xFFDDE8E7),
                      ),
                    ),
                    child: Row(
                      children: [
                        IconButton(
                          tooltip: 'Dictar mensaje',
                          onPressed: _showVoiceMessage,
                          icon: const Icon(
                            Icons.mic_none_rounded,
                            color: contalixText,
                          ),
                        ),
                        Expanded(
                          child: TextField(
                            controller: _messageController,
                            minLines: 1,
                            maxLines: 4,
                            textInputAction: TextInputAction.newline,
                            decoration: const InputDecoration(
                              hintText: 'Escribe aquí...',
                              hintStyle: TextStyle(
                                color: contalixMuted,
                                fontSize: 13,
                              ),
                              border: InputBorder.none,
                              isDense: true,
                            ),
                          ),
                        ),
                        IconButton(
                          tooltip: 'Enviar mensaje',
                          onPressed: _sendMessage,
                          icon: const Icon(
                            Icons.send_rounded,
                            color: contalixTurquoise,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 7),
                  const Text(
                    'El chat y el dictado se activarán al conectar la IA.',
                    style: TextStyle(
                      color: contalixMuted,
                      fontSize: 10,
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

class _MicroRow extends StatelessWidget {
  const _MicroRow({
    required this.name,
    required this.amount,
    this.last = false,
  });

  final String name;
  final String amount;
  final bool last;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 10),
      decoration: BoxDecoration(
        border: last
            ? null
            : const Border(
                bottom: BorderSide(
                  color: Color(0xFFF1E5E8),
                ),
              ),
      ),
      child: Row(
        children: [
          Expanded(
            child: Text(
              name,
              style: const TextStyle(
                color: contalixText,
                fontSize: 13,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          const Text(
            'Sin datos',
            style: TextStyle(
              color: contalixMuted,
              fontSize: 11,
            ),
          ),
          const SizedBox(width: 12),
          SizedBox(
            width: 65,
            child: Text(
              amount,
              textAlign: TextAlign.end,
              style: const TextStyle(
                color: contalixText,
                fontSize: 12,
                fontWeight: FontWeight.w600,
              ),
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
