import 'package:supabase_flutter/supabase_flutter.dart';

import '../domain/energy.dart';

/// Lee y guarda el perfil del usuario en la tabla public.profiles.
/// La seguridad real la imponen las políticas RLS de supabase/schema.sql:
/// cada usuario solo puede ver y modificar su propia fila.
class ProfileRepository {
  static SupabaseClient get _c => Supabase.instance.client;

  static Future<UserProfile?> load() async {
    final uid = _c.auth.currentUser?.id;
    if (uid == null) return null;
    final row =
        await _c.from('profiles').select().eq('user_id', uid).maybeSingle();
    if (row == null) return null;
    return UserProfile(
      age: (row['age'] as num).toInt(),
      sex: Sex.values.byName(row['sex'] as String),
      weightKg: (row['weight_kg'] as num).toDouble(),
      heightCm: (row['height_cm'] as num).toDouble(),
      activity: ActivityLevel.values.byName(row['activity'] as String),
    );
  }

  static Future<void> save(UserProfile p) async {
    final uid = _c.auth.currentUser?.id;
    if (uid == null) throw StateError('Sin sesión');
    await _c.from('profiles').upsert({
      'user_id': uid,
      'age': p.age,
      'sex': p.sex.name,
      'weight_kg': p.weightKg,
      'height_cm': p.heightCm,
      'activity': p.activity.name,
      'updated_at': DateTime.now().toUtc().toIso8601String(),
    });
  }
}
