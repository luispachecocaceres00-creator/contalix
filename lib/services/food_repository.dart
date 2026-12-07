
import 'package:supabase_flutter/supabase_flutter.dart';

class FoodRepository {
  static SupabaseClient get _client =>
      Supabase.instance.client;

  /// Busca alimentos en USDA a través de nuestra Edge Function.
  /// Prioriza alimentos genéricos antes que productos comerciales.
  static Future<List<Map<String, dynamic>>> search(
    String query,
  ) async {
    final cleanQuery = query.trim();

    if (cleanQuery.length < 2) {
      return [];
    }

    final response = await _client.functions.invoke(
      'buscar-alimentos',
      body: {'query': cleanQuery},
    );

    if (response.status != 200) {
      throw Exception('No se pudieron buscar los alimentos.');
    }

    final data = response.data;

    if (data is! Map || data['foods'] is! List) {
      throw Exception('Respuesta nutricional no válida.');
    }

    final foods = (data['foods'] as List)
        .whereType<Map>()
        .map((food) => Map<String, dynamic>.from(food))
        .toList();

    // Prioridad: alimentos básicos antes que marcas comerciales.
    int priority(String? type) {
      switch (type) {
        case 'Foundation':
          return 0;
        case 'SR Legacy':
          return 1;
        case 'Survey (FNDDS)':
          return 2;
        case 'Branded':
          return 3;
        default:
          return 4;
      }
    }

    foods.sort((a, b) {
      final typeA = priority(a['dataType'] as String?);
      final typeB = priority(b['dataType'] as String?);
      return typeA.compareTo(typeB);
    });

    return foods;
  }
}
