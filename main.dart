import 'dart:async';

import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart' show AuthChangeEvent;

import 'domain/energy.dart';
import 'screens/auth_screen.dart';
import 'screens/new_password_screen.dart';
import 'screens/onboarding_screen.dart';
import 'screens/today_screen.dart';
import 'services/auth_service.dart';
import 'services/profile_repository.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await AuthService.init();
  runApp(const ContalixApp());
}

class ContalixApp extends StatefulWidget {
  const ContalixApp({super.key});

  @override
  State<ContalixApp> createState() => _ContalixAppState();
}

class _ContalixAppState extends State<ContalixApp> {
  // El perfil se carga y guarda en Supabase (tabla profiles, protegida por RLS).
  UserProfile? _profile;
  bool _editing = false;
  bool _loadingProfile = false;
  bool _profileChecked = false;
  String? _loadError;
  bool _recovery = false;
  String? _linkError;
  StreamSubscription? _sub;

  @override
  void initState() {
    super.initState();
    if (authConfigured) {
      _sub = AuthService.changes.listen((state) {
        if (state.event == AuthChangeEvent.passwordRecovery) {
          setState(() => _recovery = true);
        }
        if (AuthService.session == null) {
          setState(() {
            _profile = null;
            _profileChecked = false;
            _loadError = null;
            _recovery = false;
          });
        } else {
          if (_linkError != null) setState(() => _linkError = null);
          _loadProfile();
        }
      }, onError: (Object _) {
        setState(() => _linkError =
            'El enlace no es válido o ya venció. Inicia sesión o solicita uno nuevo.');
      });
      if (AuthService.session != null) _loadProfile();
    }
  }

  @override
  void dispose() {
    _sub?.cancel();
    super.dispose();
  }

  Future<void> _loadProfile() async {
    if (_loadingProfile || _profileChecked) return;
    setState(() {
      _loadingProfile = true;
      _loadError = null;
    });
    try {
      final p = await ProfileRepository.load();
      if (!mounted) return;
      setState(() {
        _profile = p;
        _profileChecked = true;
        _loadingProfile = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loadingProfile = false;
        _loadError = 'No se pudieron cargar tus datos. Revisa tu conexión.';
      });
    }
  }

  Future<String?> _saveProfile(UserProfile p) async {
    try {
      await ProfileRepository.save(p);
      if (!mounted) return null;
      setState(() {
        _profile = p;
        _editing = false;
      });
      return null;
    } catch (_) {
      return 'No se pudieron guardar tus datos. Inténtalo de nuevo.';
    }
  }

  Widget _home() {
    if (!authConfigured) return const _MissingConfig();
    if (AuthService.session == null) return AuthScreen(notice: _linkError);
    if (_recovery) {
      return NewPasswordScreen(onDone: () => setState(() => _recovery = false));
    }
    if (_loadError != null) {
      return Scaffold(
        body: SafeArea(
          child: Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(_loadError!),
                const SizedBox(height: 12),
                FilledButton(
                    onPressed: _loadProfile, child: const Text('Reintentar')),
              ],
            ),
          ),
        ),
      );
    }
    if (!_profileChecked) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    if (_profile == null || _editing) {
      return OnboardingScreen(
        initial: _profile,
        onSubmit: _saveProfile,
      );
    }
    return TodayScreen(
      profile: _profile!,
      onEditProfile: () => setState(() => _editing = true),
      onSignOut: () async {
        await AuthService.signOut();
        setState(() => _profile = null);
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    const seed = Color(0xFF2E7D5B);
    return MaterialApp(
      title: 'Contalix',
      debugShowCheckedModeBanner: false,
      themeMode: ThemeMode.system,
      theme: ThemeData(
          useMaterial3: true, colorScheme: ColorScheme.fromSeed(seedColor: seed)),
      darkTheme: ThemeData(
          useMaterial3: true,
          colorScheme:
              ColorScheme.fromSeed(seedColor: seed, brightness: Brightness.dark)),
      home: _home(),
    );
  }
}

class _MissingConfig extends StatelessWidget {
  const _MissingConfig();

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(
            'No se pudo conectar con Supabase.\n\n'
            '${SupabaseConfig.current.problem}\n\n'
            'Revisa las variables SUPABASE_URL y SUPABASE_ANON_KEY en la '
            'compilación (Codemagic) y vuelve a compilar.',
          ),
        ),
      ),
    );
  }
}
