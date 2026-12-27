import 'package:supabase_flutter/supabase_flutter.dart';

class ChatTurn {
  const ChatTurn(this.role, this.content);

  /// 'user' o 'assistant'.
  final String role;
  final String content;

  Map<String, String> toJson() => {'role': role, 'content': content};
}

/// Error con un texto apto para mostrarse al usuario.
class ChatException implements Exception {
  const ChatException(this.message);
  final String message;

  @override
  String toString() => message;
}

class ChatService {
  static const int maxChars = 500;
  static const String _fallback =
      'El asistente no pudo responder ahora. Inténtalo de nuevo en un momento.';

  /// Envía un mensaje al asistente y devuelve su respuesta.
  static Future<String> send(String message, List<ChatTurn> history) async {
    final recent = history.length > 10
        ? history.sublist(history.length - 10)
        : history;
    try {
      final res = await Supabase.instance.client.functions.invoke(
        'nutrition-chat',
        body: {
          'message': message,
          'history': recent.map((t) => t.toJson()).toList(),
        },
      );
      final data = res.data;
      if (data is Map) {
        final reply = data['reply'];
        if (reply is String && reply.trim().isNotEmpty) return reply.trim();
      }
      throw const ChatException(_fallback);
    } on FunctionException catch (e) {
      final details = e.details;
      if (details is Map) {
        final m = details['message'];
        if (m is String && m.isNotEmpty) throw ChatException(m);
      }
      throw const ChatException(_fallback);
    }
  }
}
