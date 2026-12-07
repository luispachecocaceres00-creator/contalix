import 'package:supabase_flutter/supabase_flutter.dart';

// Se pasan al compilar: flutter run --dart-define=SUPABASE_URL=... --dart-define=SUPABASE_ANON_KEY=...
// Solo va la clave "anon" (pública). La clave "service_role" NUNCA va en la app.
const supabaseUrl = String.fromEnvironment('SUPABASE_URL');
const supabaseAnonKey = String.fromEnvironment('SUPABASE_ANON_KEY');
bool get authConfigured => supabaseUrl.isNotEmpty && supabaseAnonKey.isNotEmpty;

class AuthResult {
  const AuthResult.ok({this.needsConfirmation = false}) : message = null;
  const AuthResult.error(this.message) : needsConfirmation = false;
  bool get ok => message == null;
  final String? message;
  final bool needsConfirmation;
}

class AuthService {
  static Future<void> init() async {
    if (authConfigured) {
      await Supabase.initialize(url: supabaseUrl, anonKey: supabaseAnonKey);
    }
  }

  static SupabaseClient get _c => Supabase.instance.client;
  static Session? get session => _c.auth.currentSession;
  static Stream<AuthState> get changes => _c.auth.onAuthStateChange;

  static Future<AuthResult> signUp(String email, String password) =>
      _run(() async {
        final r = await _c.auth.signUp(
  email: email,
  password: password,
  emailRedirectTo: 'contalix://auth-callback',
);
        // Sin sesión = Supabase espera que el usuario confirme su correo.
        return AuthResult.ok(needsConfirmation: r.session == null);
      });

  static Future<AuthResult> signIn(String email, String password) =>
      _run(() async {
        await _c.auth.signInWithPassword(email: email, password: password);
        return const AuthResult.ok();
      });

  static Future<AuthResult> resetPassword(String email) => _run(() async {
        await _c.auth.resetPasswordForEmail(email);
        return const AuthResult.ok();
      });

  static Future<AuthResult> updatePassword(String newPassword) =>
    _run(() async {
      await _c.auth.updateUser(
        UserAttributes(password: newPassword),
      );
      return const AuthResult.ok();
    });
  static Future<void> signOut() => _c.auth.signOut();

  /// Elimina la cuenta: primero confirma identidad con la contraseña,
  /// luego llama a la función SQL delete_my_account (ver supabase/delete_account.sql).
  static Future<AuthResult> deleteAccount(String password) => _run(() async {
        final email = session?.user.email;
        if (email == null) return const AuthResult.error('No hay sesión activa.');
        await _c.auth.signInWithPassword(email: email, password: password);
        await _c.rpc('delete_my_account');
        await _c.auth.signOut(scope: SignOutScope.local);
        return const AuthResult.ok();
      });

  static Future<AuthResult> _run(Future<AuthResult> Function() f) async {
    try {
      return await f();
    } on AuthException catch (e) {
      return AuthResult.error(_friendly(e));
    } on PostgrestException {
      return const AuthResult.error(
          'No se pudo eliminar la cuenta. Inténtalo de nuevo.');
    } catch (_) {
      return const AuthResult.error('No se pudo conectar. Revisa tu conexión.');
    }
  }

  static String _friendly(AuthException e) =>
      friendlyAuthMessage(e.message, e.statusCode);
}

/// Traduce los errores de Supabase Auth a mensajes claros en español.
/// Si no reconoce el error, muestra el mensaje original del servidor para
/// que se pueda diagnosticar (no contiene datos sensibles).
String friendlyAuthMessage(String message, String? statusCode) {
  final m = message.toLowerCase();

  if (statusCode == '429' || m.contains('rate limit') || m.contains('too many')) {
    return 'Demasiados intentos. Espera unos minutos.';
  }
  if (m.contains('invalid login')) return 'Correo o contraseña incorrectos.';
  if (m.contains('not confirmed')) return 'Confirma tu correo antes de entrar.';
  if (m.contains('already registered') || m.contains('already been registered')) {
    return 'Ese correo ya tiene una cuenta.';
  }

  // Requisitos de contraseña que impone Supabase (Authentication > Password security).
  if (m.contains('known to be weak') ||
      m.contains('easy to guess') ||
      m.contains('pwned')) {
    return 'Esa contraseña es demasiado común o aparece en filtraciones '
        'de datos. Elige otra distinta.';
  }
  final len = RegExp(r'at least (\d+) characters').firstMatch(m);
  if (len != null) {
    return 'La contraseña debe tener al menos ${len.group(1)} caracteres.';
  }
  if (m.contains('character of each') || m.contains('should contain')) {
    return 'La contraseña debe incluir minúsculas, mayúsculas, números y '
        'un símbolo como ! @ # \$ % & * ( ) - _ + = . '
        'Evita tildes, ñ y espacios.';
  }
  if (m.contains('different from the old')) {
    return 'La nueva contraseña debe ser distinta de la anterior.';
  }
  if (m.contains('password')) return 'Contraseña rechazada: $message';

  return 'No se pudo completar la acción. ($message)';
}
