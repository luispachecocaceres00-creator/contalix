
import 'package:flutter/material.dart';
import '../ui/metabolism_logo.dart';
import '../domain/energy.dart';
import '../ui/format.dart';

class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({super.key, required this.onSubmit, this.initial});

  /// Devuelve un mensaje de error, o null si se guardó bien.
  final Future<String?> Function(UserProfile) onSubmit;
  final UserProfile? initial;

  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends State<OnboardingScreen> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _age;
  late final TextEditingController _weight;
  late final TextEditingController _height;
  late Sex _sex;
  late ActivityLevel _activity;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    final p = widget.initial;
    _age = TextEditingController(text: p?.age.toString() ?? '');
    _weight = TextEditingController(text: p?.weightKg.toString() ?? '');
    _height = TextEditingController(text: p?.heightCm.toString() ?? '');
    _sex = p?.sex ?? Sex.male;
    _activity = p?.activity ?? ActivityLevel.sedentary;
  }

  @override
  void dispose() {
    _age.dispose();
    _weight.dispose();
    _height.dispose();
    super.dispose();
  }

  double? _num(String s) => double.tryParse(s.trim().replaceAll(',', '.'));

  String? _validate(String? v, double min, double max, String label) {
    final n = _num(v ?? '');
    if (n == null) return 'Ingresa un número';
    if (n < min || n > max) return '$label debe estar entre $min y $max';
    return null;
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    final UserProfile profile;
    try {
      profile = UserProfile(
        age: _num(_age.text)!.round(),
        sex: _sex,
        weightKg: _num(_weight.text)!,
        heightCm: _num(_height.text)!,
        activity: _activity,
      );
    } on ArgumentError catch (e) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.message.toString())));
      return;
    }
    setState(() => _busy = true);
    final error = await widget.onSubmit(profile);
    if (!mounted) return;
    setState(() => _busy = false);
    if (error != null) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(error)));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
  title: const Row(
    children: [
      MetabolismLogo(size: 34),
      SizedBox(width: 9),
      Text('Tus datos'),
    ],
  ),
),
      body: SafeArea(
        child: Form(
          key: _formKey,
          child: ListView(
            padding: const EdgeInsets.all(20),
            children: [
              Text(
                'Nutremio usa estos datos para estimar tu gasto de energía. '
                'Son estimaciones aproximadas, no un diagnóstico médico.',
                style: Theme.of(context).textTheme.bodyMedium,
              ),
              const SizedBox(height: 20),
              SegmentedButton<Sex>(
                segments: const [
                  ButtonSegment(value: Sex.male, label: Text('Hombre')),
                  ButtonSegment(value: Sex.female, label: Text('Mujer')),
                ],
                selected: {_sex},
                onSelectionChanged: (s) => setState(() => _sex = s.first),
              ),
              const SizedBox(height: 16),
              TextFormField(
                controller: _age,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                    labelText: 'Edad (años)', border: OutlineInputBorder()),
                validator: (v) => _validate(v, 18, 100, 'La edad'),
              ),
              const SizedBox(height: 16),
              TextFormField(
                controller: _weight,
                keyboardType:
                    const TextInputType.numberWithOptions(decimal: true),
                decoration: const InputDecoration(
                    labelText: 'Peso (kg)', border: OutlineInputBorder()),
                validator: (v) => _validate(v, 30, 300, 'El peso'),
              ),
              const SizedBox(height: 16),
              TextFormField(
                controller: _height,
                keyboardType:
                    const TextInputType.numberWithOptions(decimal: true),
                decoration: const InputDecoration(
                    labelText: 'Altura (cm)', border: OutlineInputBorder()),
                validator: (v) => _validate(v, 120, 230, 'La altura'),
              ),
              const SizedBox(height: 16),
              DropdownButtonFormField<ActivityLevel>(
                value: _activity,
                isExpanded: true,
                decoration: const InputDecoration(
                    labelText: 'Actividad habitual',
                    border: OutlineInputBorder()),
                items: [
                  for (final a in ActivityLevel.values)
                    DropdownMenuItem(
                      value: a,
                      child: Text(
                        '${activityTitle(a)} · ${activityDescription(a)}',
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                ],
                onChanged: (a) => setState(() => _activity = a ?? _activity),
              ),
              const SizedBox(height: 24),
              FilledButton(
                onPressed: _busy ? null : _submit,
                child: _busy
                    ? const SizedBox(
                        height: 20,
                        width: 20,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Text('Continuar'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
