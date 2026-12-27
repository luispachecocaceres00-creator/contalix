import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:pedometer/pedometer.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../domain/steps.dart';

enum StepsAvailability { unsupported, denied, active, error }

/// Cuenta los pasos con el sensor del teléfono: sin GPS y sin internet.
/// El estado se guarda en el teléfono; si hay sesión y conexión, además se
/// sincroniza con public.daily_steps (un registro por día). Si la subida
/// falla, no se pierde nada: el conteo sigue en el teléfono.
class StepsService {
  StreamSubscription<StepCount>? _sub;
  StepsState? _state;
  int? _lastUploadedSteps;
  DateTime? _lastUploadAt;

  /// Solo Android e iPhone tienen sensor de pasos; la web no.
  static bool get supported =>
      !kIsWeb &&
      (defaultTargetPlatform == TargetPlatform.android ||
          defaultTargetPlatform == TargetPlatform.iOS);

  String get _prefsKey {
    final uid = Supabase.instance.client.auth.currentUser?.id ?? 'anon';
    return 'nutremio_steps_state_$uid';
  }

  /// Pide permiso (si hace falta) y empieza a contar. [onSteps] recibe los
  /// pasos de hoy cada vez que cambian.
  Future<StepsAvailability> start(void Function(int steps) onSteps) async {
    if (!supported) return StepsAvailability.unsupported;
    try {
      if (defaultTargetPlatform == TargetPlatform.android) {
        final status = await Permission.activityRecognition.request();
        if (!status.isGranted) return StepsAvailability.denied;
      }

      final prefs = await SharedPreferences.getInstance();
      final saved = prefs.getString(_prefsKey);
      if (saved != null) {
        try {
          _state = StepsState.fromJson(jsonDecode(saved));
        } catch (_) {
          _state = null;
        }
      }
      final current = _state;
      if (current != null && current.day == dayKey(DateTime.now())) {
        onSteps(current.today);
      }

      // ignore: await_only_futures
      final Stream<StepCount> stream = await Pedometer.stepCountStream;
      await _sub?.cancel();
      _sub = stream.listen(
        (event) async {
          _state = updateSteps(_state, event.steps, DateTime.now());
          final s = _state!;
          onSteps(s.today);
          await prefs.setString(_prefsKey, jsonEncode(s.toJson()));
          unawaited(_maybeUpload(s));
        },
        onError: (Object _) {},
        cancelOnError: false,
      );
      return StepsAvailability.active;
    } catch (_) {
      return StepsAvailability.error;
    }
  }

  Future<void> stop() async {
    await _sub?.cancel();
    _sub = null;
  }

  /// Pasos de hoy guardados en la cuenta (null si no hay o no hay conexión).
  static Future<int?> loadToday() async {
    final uid = Supabase.instance.client.auth.currentUser?.id;
    if (uid == null) return null;
    try {
      final row = await Supabase.instance.client
          .from('daily_steps')
          .select('steps')
          .eq('user_id', uid)
          .eq('day', dayKey(DateTime.now()))
          .maybeSingle();
      if (row == null) return null;
      return (row['steps'] as num).toInt();
    } catch (_) {
      return null;
    }
  }

  /// Guarda los pasos de hoy escritos a mano (por ejemplo, en la versión web).
  /// Lanza una excepción si no se pudo guardar.
  static Future<void> saveManual(int steps) async {
    if (steps < 0 || steps > maxDailySteps) {
      throw ArgumentError('Pasos fuera de rango.');
    }
    final uid = Supabase.instance.client.auth.currentUser?.id;
    if (uid == null) throw StateError('Sin sesión');
    await Supabase.instance.client.from('daily_steps').upsert({
      'user_id': uid,
      'day': dayKey(DateTime.now()),
      'steps': steps,
      'updated_at': DateTime.now().toUtc().toIso8601String(),
    });
  }

  /// Abre los ajustes de la app para dar el permiso si se negó.
  static Future<void> openSettings() => openAppSettings();

  Future<void> _maybeUpload(StepsState s) async {
    final now = DateTime.now();
    final steps = s.today;
    if (steps == _lastUploadedSteps) return;
    final last = _lastUploadAt;
    if (last != null && now.difference(last) < const Duration(seconds: 30)) {
      return;
    }
    final uid = Supabase.instance.client.auth.currentUser?.id;
    if (uid == null) return;
    try {
      await Supabase.instance.client.from('daily_steps').upsert({
        'user_id': uid,
        'day': s.day,
        'steps': steps,
        'updated_at': now.toUtc().toIso8601String(),
      });
      _lastUploadedSteps = steps;
      _lastUploadAt = now;
    } catch (_) {
      // Sin conexión o error: se reintenta con la siguiente lectura.
    }
  }
}
