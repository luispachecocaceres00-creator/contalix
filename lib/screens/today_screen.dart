
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../ui/metabolism_logo.dart';
import '../domain/energy.dart';
import '../domain/steps.dart';
import '../services/chat_service.dart';
import '../services/food_repository.dart';
import '../services/steps_service.dart';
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
  late Future<Map<String, double>> _microsFuture;
  final TextEditingController _messageController = TextEditingController();

  final StepsService _stepsService = StepsService();
  int? _steps;
  final List<ChatTurn> _chat = [];
  bool _chatBusy = false;
  StepsAvailability? _stepsStatus;

  @override
  void initState() {
    super.initState();
    _refreshData();
    unawaited(_startSteps());
  }

  Future<void> _startSteps() async {
    final status = await _stepsService.start((steps) {
      if (!mounted) return;
      setState(() => _steps = steps);
    });
    if (!mounted) return;
    setState(() => _stepsStatus = status);
    if (status == StepsAvailability.unsupported) {
      // Sin sensor (web): se muestran los pasos anotados a mano.
      final saved = await StepsService.loadToday();
      if (!mounted) return;
      setState(() => _steps = saved);
    }
  }

  /// Toque en la tarjeta de pasos: anotar a mano (web) o abrir ajustes.
  Future<void> _onStepsTap() async {
    switch (_stepsStatus) {
      case StepsAvailability.unsupported:
        await _editStepsManually();
      case StepsAvailability.denied:
        await StepsService.openSettings();
      default:
        break;
    }
  }

  Future<void> _editStepsManually() async {
    final controller =
        TextEditingController(text: _steps == null ? '' : '$_steps');
    final value = await showDialog<int>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Pasos de hoy'),
        content: TextField(
          controller: controller,
          autofocus: true,
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          maxLength: 6,
          decoration: const InputDecoration(
            hintText: 'Por ejemplo 8500',
            counterText: '',
          ),
          onSubmitted: (v) => Navigator.of(ctx).pop(int.tryParse(v)),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Cancelar'),
          ),
          FilledButton(
            onPressed: () =>
                Navigator.of(ctx).pop(int.tryParse(controller.text)),
            child: const Text('Guardar'),
          ),
        ],
      ),
    );
    controller.dispose();
    if (value == null || !mounted) return;
    if (value > maxDailySteps) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Los pasos deben estar entre 0 y 200.000.'),
        ),
      );
      return;
    }
    try {
      await StepsService.saveManual(value);
      if (!mounted) return;
      setState(() => _steps = value);
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Pasos guardados.')));
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('No se pudieron guardar los pasos.')),
      );
    }
  }

  String get _stepsValue {
    final n = _steps;
    if (n == null) return '—';
    return n.toString().replaceAllMapped(
        RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => '.');
  }

  String? get _stepsNote {
    switch (_stepsStatus) {
      case StepsAvailability.denied:
        return 'Para contar tus pasos, permite “Actividad física” en los '
            'ajustes de la app. Toca aquí para abrirlos.';
      case StepsAvailability.unsupported:
        final n = _steps;
        if (n == null) {
          return 'Toca “Pasos” para anotar los de hoy. El conteo automático '
              'funciona en la app del celular.';
        }
        final e = estimateFromSteps(n, widget.profile);
        return '≈ ${e.distanceKm.toStringAsFixed(1).replaceAll('.', ',')} km y '
            '${formatRange(e.kcal)} kcal caminando (estimación orientativa; '
            'no se suma a tu gasto diario).';
      case StepsAvailability.error:
        return 'No se pudo leer el sensor de pasos de este teléfono.';
      case StepsAvailability.active:
        final n = _steps;
        if (n == null) return 'Camina un poco y aparecerán tus pasos de hoy.';
        final e = estimateFromSteps(n, widget.profile);
        return '≈ ${e.distanceKm.toStringAsFixed(1).replaceAll('.', ',')} km y '
            '${formatRange(e.kcal)} kcal caminando (estimación orientativa; '
            'no se suma a tu gasto diario).';
      case null:
        return null;
    }
  }

  @override
  void dispose() {
    unawaited(_stepsService.stop());
    _messageController.dispose();
    super.dispose();
  }

  void _refreshData() {
    _totalsFuture = FoodRepository.getTodayTotals();
    _microsFuture = FoodRepository.getTodayMicronutrients();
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

  Future<void> _sendMessage() async {
    final text = _messageController.text.trim();
    if (text.isEmpty || _chatBusy) return;
    if (text.length > ChatService.maxChars) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'El mensaje es demasiado largo (máximo 500 caracteres).',
          ),
        ),
      );
      return;
    }
    final history = List<ChatTurn>.of(_chat);
    setState(() {
      _chat.add(ChatTurn('user', text));
      _chatBusy = true;
    });
    _messageController.clear();
    try {
      final reply = await ChatService.send(text, history);
      if (!mounted) return;
      setState(() => _chat.add(ChatTurn('assistant', reply)));
    } on ChatException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    } finally {
      if (mounted) setState(() => _chatBusy = false);
    }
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
        child: Align(
          alignment: Alignment.topCenter,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 680),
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

            _SectionCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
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

                final totals = snapshot.data;
                final calories = totals?['calories'] ?? 0;
                final entriesCount =
                    totals?['entries_count']?.toInt() ?? 0;
                final caloriesCoverage =
                    totals?['calories_coverage'] ?? 1;
                final hasEntries = entriesCount > 0;
                final caloriesComplete =
                    hasEntries && caloriesCoverage >= 0.999;

                final intakeRange = Range(
                  calories * 0.90,
                  calories * 1.10,
                );

                final balanceRange = Range(
                  intakeRange.low - tdee.high,
                  intakeRange.high - tdee.low,
                );

                final isDeficit =
                    caloriesComplete && balanceRange.high < 0;
                final isSurplus =
                    caloriesComplete && balanceRange.low > 0;

                final balanceTitle = !hasEntries
                    ? 'Sin registros'
                    : !caloriesComplete
                        ? 'Balance incompleto'
                        : isDeficit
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
                            title: caloriesComplete
                                ? 'Calorías ingeridas'
                                : 'Calorías conocidas',
                            value: _formatEnergyRange(intakeRange),
                            color: contalixTurquoise,
                            background: const Color(0xFFF0FAF9),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: _MainCircle(
                            title: balanceTitle,
                            value: caloriesComplete
                                ? _formatEnergyRange(
                                    balanceRange,
                                    signed: true,
                                  )
                                : '—',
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
                    if (!caloriesComplete) ...[
                      const SizedBox(height: 9),
                      Text(
                        'Calorías disponibles en '
                        '${(caloriesCoverage * entriesCount).round()} '
                        'de $entriesCount alimentos. '
                        'El balance no se puede calcular con precisión.',
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                          color: contalixMuted,
                          fontSize: 10,
                        ),
                      ),
                    ],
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
                ],
              ),
            ),

            const SizedBox(height: 16),

            _SectionCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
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

                String macroCoverage(String key) {
                  final count = totals?['entries_count']?.toInt() ?? 0;
                  if (count == 0) return 'Sin registros';
                  final ratio = totals?['${key}_coverage'] ?? 0;
                  return '${(ratio * count).round()}/$count alimentos';
                }

                return Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    _MacroCircle(
                      value: loading || error
                          ? '—'
                          : _formatGrams(totals?['protein'] ?? 0),
                      label: 'Proteínas',
                      coverage: loading || error
                          ? '—'
                          : macroCoverage('protein'),
                      color: contalixTurquoise,
                    ),
                    _MacroCircle(
                      value: loading || error
                          ? '—'
                          : _formatGrams(totals?['carbohydrates'] ?? 0),
                      label: 'Carbohidratos',
                      coverage: loading || error
                          ? '—'
                          : macroCoverage('carbohydrates'),
                      color: contalixPink,
                    ),
                    _MacroCircle(
                      value: loading || error
                          ? '—'
                          : _formatGrams(totals?['fat'] ?? 0),
                      label: 'Grasas',
                      coverage: loading || error
                          ? '—'
                          : macroCoverage('fat'),
                      color: const Color(0xFFD9E2E3),
                    ),
                  ],
                );
              },
            ),
                ],
              ),
            ),

            const SizedBox(height: 16),

            _SectionCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
            const _SectionTitle(
              title: 'Micronutrientes',
              subtitle: 'Consumo de hoy frente a referencias orientativas',
            ),
            const SizedBox(height: 13),

            FutureBuilder<Map<String, double>>(
              future: _microsFuture,
              builder: (context, snapshot) {
                final micros = snapshot.data ?? const <String, double>{};
                final entriesCount =
                    micros['entries_count']?.toInt() ?? 0;

                String? consumed(String key, String unit, {int decimals = 1}) {
                  if (snapshot.connectionState == ConnectionState.waiting ||
                      snapshot.hasError ||
                      !micros.containsKey(key) ||
                      (micros['${key}_coverage'] ?? 0) == 0) {
                    return null;
                  }
                  final v = micros[key]!;
                  return '${v.toStringAsFixed(decimals)} $unit';
                }

                String microCoverage(String key) {
                  if (entriesCount == 0) return 'Sin registros';
                  final ratio = micros['${key}_coverage'] ?? 0;
                  return '${(ratio * entriesCount).round()}/$entriesCount alimentos';
                }

                return Container(
                  child: Column(
                    children: [
                      _MicroRow(
                        name: 'Fibra',
                        consumed: consumed('fiber', 'g'),
                        coverage: microCoverage('fiber'),
                        amount: '25 g',
                      ),
                      _MicroRow(
                        name: 'Hierro',
                        consumed: consumed('iron', 'mg'),
                        coverage: microCoverage('iron'),
                        amount: '8 mg',
                      ),
                      _MicroRow(
                        name: 'Zinc',
                        consumed: consumed('zinc', 'mg'),
                        coverage: microCoverage('zinc'),
                        amount: '10 mg',
                      ),
                      _MicroRow(
                        name: 'Magnesio',
                        consumed: consumed('magnesium', 'mg'),
                        coverage: microCoverage('magnesium'),
                        amount: '320 mg',
                      ),
                      _MicroRow(
                        name: 'Vitamina C',
                        consumed: consumed('vitaminC', 'mg'),
                        coverage: microCoverage('vitaminC'),
                        amount: '75 mg',
                      ),
                      _MicroRow(
                        name: 'Vitamina B12',
                        consumed: consumed('vitaminB12', 'µg'),
                        coverage: microCoverage('vitaminB12'),
                        amount: '2,4 µg',
                      ),
                      _MicroRow(
                        name: 'Vitamina A',
                        consumed: consumed('vitaminA', 'µg', decimals: 0),
                        coverage: microCoverage('vitaminA'),
                        amount: '900 µg',
                      ),
                      _MicroRow(
                        name: 'Calcio',
                        consumed: consumed('calcium', 'mg', decimals: 0),
                        coverage: microCoverage('calcium'),
                        amount: '1.000 mg',
                      ),
                      _MicroRow(
                        name: 'Potasio',
                        consumed: consumed('potassium', 'mg', decimals: 0),
                        coverage: microCoverage('potassium'),
                        amount: '3.400 mg',
                      ),
                      _MicroRow(
                        name: 'Sodio',
                        consumed: consumed('sodium', 'mg', decimals: 0),
                        coverage: microCoverage('sodium'),
                        amount: '2.000 mg',
                      ),
                      _MicroRow(
                        name: 'Folato (B9)',
                        consumed: consumed('vitaminB9', 'µg', decimals: 0),
                        coverage: microCoverage('vitaminB9'),
                        amount: '400 µg',
                      ),
                      _MicroRow(
                        name: 'Vitamina D',
                        consumed: consumed('vitaminD', 'µg'),
                        coverage: microCoverage('vitaminD'),
                        amount: '15 µg',
                        last: true,
                      ),
                      const SizedBox(height: 12),
                      const Text(
                        'Se suman los micronutrientes disponibles en los alimentos '
                        'que registras hoy. La columna derecha muestra referencias '
                        'orientativas para adultos.',
                        style: TextStyle(
                          color: contalixMuted,
                          fontSize: 10,
                          height: 1.4,
                        ),
                      ),
                    ],
                  ),
                );
              },
            ),
                ],
              ),
            ),

            const SizedBox(height: 16),

            _SectionCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
            const _SectionTitle(
              title: 'Actividad diaria',
              subtitle: 'Datos de actividad',
            ),
            const SizedBox(height: 15),
            Row(
              children: [
                Expanded(
                  child: GestureDetector(
                    onTap: _onStepsTap,
                    child: _SmallInfoCard(
                      icon: Icons.directions_walk_outlined,
                      title: 'Pasos',
                      value: _stepsValue,
                      color: const Color(0xFFEAF7F6),
                    ),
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

            if (_stepsNote != null) ...[
              const SizedBox(height: 10),
              GestureDetector(
                onTap: _onStepsTap,
                child: Text(
                  _stepsNote!,
                  style: const TextStyle(
                    color: contalixMuted,
                    fontSize: 11,
                    height: 1.4,
                  ),
                ),
              ),
            ],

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
                ],
              ),
            ),

            const SizedBox(height: 16),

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
                    'Pregúntame por las calorías, nutrientes o diferencias '
                    'entre alimentos. Respondo con los datos del catálogo de '
                    'Nutremio.',
                    style: TextStyle(
                      color: contalixMuted,
                      fontSize: 12,
                      height: 1.4,
                    ),
                  ),
                  if (_chat.isNotEmpty) ...[
                    const SizedBox(height: 10),
                    for (final t in _chat)
                      Align(
                        alignment: t.role == 'user'
                            ? Alignment.centerRight
                            : Alignment.centerLeft,
                        child: Container(
                          margin: const EdgeInsets.only(bottom: 8),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 8,
                          ),
                          constraints: BoxConstraints(
                            maxWidth: MediaQuery.of(context).size.width * 0.75,
                          ),
                          decoration: BoxDecoration(
                            color: t.role == 'user'
                                ? contalixTurquoise
                                : Colors.white,
                            borderRadius: BorderRadius.circular(16),
                            border: t.role == 'user'
                                ? null
                                : Border.all(color: const Color(0xFFDDE8E7)),
                          ),
                          child: Text(
                            t.content,
                            style: const TextStyle(
                              color: contalixText,
                              fontSize: 13,
                              height: 1.4,
                            ),
                          ),
                        ),
                      ),
                    if (_chatBusy)
                      const Text(
                        'Escribiendo…',
                        style: TextStyle(color: contalixMuted, fontSize: 12),
                      ),
                  ],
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
                            maxLength: ChatService.maxChars,
                            enabled: !_chatBusy,
                            decoration: const InputDecoration(
                              counterText: '',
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
                    'Orientativo, no reemplaza a un profesional de la salud. '
                    'El dictado por voz llegará más adelante.',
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
        ),
      ),
    );
  }
}

/// Tarjeta uniforme para cada bloque de la pantalla "Hoy".
class _SectionCard extends StatelessWidget {
  const _SectionCard({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: const Color(0xFFEDF2F2)),
      ),
      child: child,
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
    this.coverage,
  });

  final String value;
  final String label;
  final Color color;
  final String? coverage;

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
          if (coverage != null) ...[
            const SizedBox(height: 3),
            Text(
              coverage!,
              textAlign: TextAlign.center,
              style: const TextStyle(
                color: contalixMuted,
                fontSize: 9,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _MicroRow extends StatelessWidget {
  const _MicroRow({
    required this.name,
    required this.amount,
    this.consumed,
    this.coverage,
    this.last = false,
  });

  final String name;
  final String amount;
  final String? consumed;
  final String? coverage;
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
          SizedBox(
            width: 105,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Text(
                  consumed ?? 'Sin datos',
                  textAlign: TextAlign.end,
                  style: TextStyle(
                    color: consumed == null ? contalixMuted : contalixText,
                    fontSize: 11,
                    fontWeight:
                        consumed == null ? FontWeight.normal : FontWeight.w600,
                  ),
                ),
                if (coverage != null)
                  Text(
                    coverage!,
                    textAlign: TextAlign.end,
                    style: const TextStyle(
                      color: contalixMuted,
                      fontSize: 8,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 8),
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
