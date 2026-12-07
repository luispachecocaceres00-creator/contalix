import 'package:supabase_flutter/supabase_flutter.dart';

// Se pasan al compilar: flutter run --dart-define=SUPABASE_URL=... --dart-define=SUPABASE_ANON_KEY=...
// Solo va la clave pública ("publishable" o "anon"). La clave secreta NUNCA va en la app.
const _rawSupabaseUrl = String.fromEnvironment('SUPABASE_URL');
const _rawSupabaseKey = String.fromEnvironment('SUPABASE_ANON_KEY');

/// Configuración de Supabase ya validada. Nunca incluye los valores en sus
/// mensajes de error, para no filtrar claves en pantallas ni registros.
class SupabaseConfig {
  SupabaseConfig._(this.url, this.key, this.problem);

  final String url;
  final String key;

  /// null si la configuración es válida; si no, describe el problema.
  final String? problem;
  bool get ok => problem == null;

  static final SupabaseConfig current =
      fromValues(_rawSupabaseUrl, _rawSupabaseKey);

  static bool _looksLikeKey(String s) =>
      s.startsWith('sb_') || s.startsWith('eyJ');

  /// Public para poder probarlo con valores de ejemplo.
  static SupabaseConfig fromValues(String rawUrl, String rawKey) {
    SupabaseConfig fail(String msg) => SupabaseConfig._('', '', msg);

    var url = rawUrl.trim();
    final key = rawKey.trim();

    if (url.isEmpty || key.isEmpty) {
      return fail('Faltan SUPABASE_URL o SUPABASE_ANON_KEY al compilar la app.');
    }
    if (_looksLikeKey(url)) {
      return fail('SUPABASE_URL contiene una clave en lugar de la URL del '
          'proyecto. Puede que los valores estén intercambiados.');
    }
    if (key.startsWith('sb_secret_')) {
      return fail('SUPABASE_ANON_KEY contiene una clave secreta. En la app '
          'solo se puede usar la clave publicable.');
    }
    if (key.startsWith('http') || key.contains('.supabase.co')) {
      return fail('SUPABASE_ANON_KEY contiene una URL en lugar de la clave '
          'publicable. Puede que los valores estén intercambiados.');
    }

    // Tolera: falta de https://, barra final y la ruta /rest/v1 pegada por error.
    if (!url.contains('://')) url = 'https://$url';
    url = url.replaceFirst(RegExp(r'/+$'), '');
    url = url.replaceFirst(RegExp(r'/rest/v1$', caseSensitive: false), '');

    final uri = Uri.tryParse(url);
    if (uri == null ||
        uri.scheme != 'https' ||
        uri.host.isEmpty ||
        !uri.host.contains('.')) {
      return fail('SUPABASE_URL no tiene el formato https://xxxx.supabase.co');
    }
    return SupabaseConfig._('${uri.scheme}://${uri.host}', key, null);
  }
}

bool get authConfigured => SupabaseConfig.current.ok;

/// Enlace profundo de Contalix: los correos de Supabase (confirmación de cuenta
/// y recuperación de contraseña) llevan al usuario de vuelta a la app por aquí.
/// Debe coincidir con el intent-filter de AndroidManifest.xml y estar en la lista
/// "Redirect URLs" de Supabase (Authentication > URL Configuration).
const authRedirectUrl = 'contalix://auth-callback/';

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
      await Supabase.initialize(
        url: SupabaseConfig.current.url,
        anonKey: SupabaseConfig.current.key,
        // PKCE: el código del correo solo sirve en el teléfono que inició el registro.
        authOptions: const FlutterAuthClientOptions(
            authFlowType: AuthFlowType.pkce),
      );
    }
  }

  static SupabaseClient get _c => Supabase.instance.client;
  static Session? get session => _c.auth.currentSession;
  static Stream<AuthState> get changes => _c.auth.onAuthStateChange;

  static Future<AuthResult> signUp(String email, String password) =>
      _run(() async {
        final r = await _c.auth.signUp(
            email: email, password: password, emailRedirectTo: authRedirectUrl);
        // Sin sesión = Supabase espera que el usuario confirme su correo.
        return AuthResult.ok(needsConfirmation: r.session == null);
      });

  static Future<AuthResult> signIn(String email, String password) =>
      _run(() async {
        await _c.auth.signInWithPassword(email: email, password: password);
        return const AuthResult.ok();
      });

  static Future<AuthResult> resetPassword(String email) => _run(() async {
        await _c.auth.resetPasswordForEmail(email, redirectTo: authRedirectUrl);
        return const AuthResult.ok();
      });

  /// Cambia la contraseña del usuario con sesión activa (también tras un
  /// enlace de recuperación).
  static Future<AuthResult> updatePassword(String password) => _run(() async {
        await _c.auth.updateUser(UserAttributes(password: password));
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
/// Oculta cualquier cosa que parezca una clave de Supabase y limita el largo,
/// para que un mensaje de error técnico nunca muestre credenciales.
String redactSecrets(String s) {
  final out = s.replaceAll(
      RegExp(r'(sb_[A-Za-z0-9_\-]+|eyJ[A-Za-z0-9_\-\.]+)'), '[clave oculta]');
  return out.length > 160 ? '${out.substring(0, 160)}…' : out;
}

String friendlyAuthMessage(String message, String? statusCode) {
  final m = message.toLowerCase();
  final safe = redactSecrets(message);

  if (m.contains('no host specified')) {
    return 'La URL de Supabase configurada en la app no es válida. '
        'Revisa SUPABASE_URL en la compilación y vuelve a compilar.';
  }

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
  if (m.contains('password')) return 'Contraseña rechazada: $safe';

  return 'No se pudo completar la acción. ($safe)';
}
