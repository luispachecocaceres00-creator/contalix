import 'package:flutter_test/flutter_test.dart';
import 'package:contalix/services/auth_service.dart';

void main() {
  test('contraseña demasiado corta según el servidor', () {
    expect(friendlyAuthMessage('Password should be at least 12 characters.', '422'),
        'La contraseña debe tener al menos 12 caracteres.');
  });

  test('contraseña filtrada o común', () {
    expect(
        friendlyAuthMessage(
            'Password is known to be weak and easy to guess, please choose a different one.',
            '422'),
        contains('demasiado común'));
  });

  test('requisitos de tipos de caracteres', () {
    expect(
        friendlyAuthMessage(
            'Password should contain at least one character of each: abc, ABC, 012, !@#',
            '422'),
        contains('minúsculas, mayúsculas, números'));
  });

  test('credenciales incorrectas y límite de intentos', () {
    expect(friendlyAuthMessage('Invalid login credentials', '400'),
        'Correo o contraseña incorrectos.');
    expect(friendlyAuthMessage('anything', '429'),
        'Demasiados intentos. Espera unos minutos.');
  });

  test('error desconocido muestra el mensaje original', () {
    expect(friendlyAuthMessage('Something odd', '500'), contains('Something odd'));
  });
}
