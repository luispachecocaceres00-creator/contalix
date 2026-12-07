
import 'package:flutter/material.dart';

import '../domain/energy.dart';
import '../ui/format.dart';
import 'delete_account_screen.dart';
import 'food_search_screen.dart';

class TodayScreen extends StatelessWidget {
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
  Widget build(BuildContext context) {
    final tdee = totalDailyEnergyExpenditure(profile);
    final bmr = basalMetabolicRate(profile);
    final bmrRange =
        Range(bmr * (1 - bmrUncertainty), bmr * (1 + bmrUncertainty));
    final t = Theme.of(context).textTheme;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Hoy'),
        actions: [
          IconButton(
            tooltip: 'Editar mis datos',
            icon: const Icon(Icons.edit_outlined),
            onPressed: onEditProfile,
          ),
          IconButton(
            tooltip: 'Cerrar sesión',
            icon: const Icon(Icons.logout),
            onPressed: onSignOut,
          ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Card(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Gasto energético estimado', style: t.titleMedium),
                    const SizedBox(height: 8),
                    Text(
                      '${formatRange(tdee)} kcal',
                      style: t.headlineMedium
                          ?.copyWith(fontWeight: FontWeight.w600),
                    ),
                    const SizedBox(height: 4),
                    Text('Estimación aproximada por día', style: t.bodySmall),
                    const SizedBox(height: 16),
                    RangeBar(range: tdee),
                  ],
                ),
              ),
            ),
            Card(
              child: ListTile(
                title: const Text('Metabolismo basal'),
                subtitle: const Text('Lo que gastas en reposo'),
                trailing: Text('${formatRange(bmrRange)} kcal'),
              ),
            ),
            Card(
              child: ListTile(
                title: const Text('Registro de alimentos'),
                subtitle: const Text('Busca alimentos y registra cantidades'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => const FoodSearchScreen(),
                    ),
                  );
                },
              ),
            ),
            const SizedBox(height: 8),
            Text(
              'Valores calculados con la fórmula Mifflin-St Jeor y tu nivel de '
              'actividad habitual (${activityTitle(profile.activity).toLowerCase()}). '
              'Son estimaciones; no son mediciones ni un diagnóstico médico.',
              style: t.bodySmall,
            ),
            const SizedBox(height: 24),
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

class RangeBar extends StatelessWidget {
  const RangeBar({super.key, required this.range});

  final Range range;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final min = range.low * 0.85;
    final max = range.high * 1.15;
    final span = max - min;

    return LayoutBuilder(builder: (context, c) {
      final w = c.maxWidth;
      final left = (range.low - min) / span * w;
      final width = (range.high - range.low) / span * w;

      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            height: 14,
            child: Stack(
              children: [
                Container(
                  decoration: BoxDecoration(
                    color: scheme.surfaceContainerHighest,
                    borderRadius: BorderRadius.circular(7),
                  ),
                ),
                Positioned(
                  left: left,
                  width: width,
                  top: 0,
                  bottom: 0,
                  child: Container(
                    decoration: BoxDecoration(
                      color: scheme.primary,
                      borderRadius: BorderRadius.circular(7),
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 6),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                formatKcal(range.low),
                style: Theme.of(context).textTheme.labelSmall,
              ),
              Text(
                formatKcal(range.high),
                style: Theme.of(context).textTheme.labelSmall,
              ),
            ],
          ),
        ],
      );
    });
  }
}
