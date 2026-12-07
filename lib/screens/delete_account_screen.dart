import 'package:flutter/material.dart';

import '../services/auth_service.dart';

class DeleteAccountScreen extends StatefulWidget {
  const DeleteAccountScreen({super.key});

  @override
  State<DeleteAccountScreen> createState() => _DeleteAccountScreenState();
}

class _DeleteAccountScreenState extends State<DeleteAccountScreen> {
  final _pass = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _pass.dispose();
    super.dispose();
  }

  Future<void> _delete() async {
    if (_pass.text.isEmpty) {
      setState(() => _error = 'Escribe tu contraseña para confirmar.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final r = await AuthService.deleteAccount(_pass.text);
    if (!mounted) return;
    if (r.ok) {
      // main.dart detecta que ya no hay sesión y muestra el inicio de sesión.
      Navigator.of(context).popUntil((route) => route.isFirst);
    } else {
      setState(() {
        _busy = false;
        _error = r.message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(title: const Text('Eliminar mi cuenta')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text('Se eliminará de forma permanente:',
                style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 8),
            const Text('• Tu cuenta: correo y contraseña.\n'
                '• Todos los datos asociados a ella en nuestros servidores.\n'
                '• Tus sesiones abiertas en todos los dispositivos.'),
            const SizedBox(height: 16),
            Text('Esta acción no se puede deshacer.',
                style: TextStyle(
                    color: scheme.error, fontWeight: FontWeight.w600)),
            const SizedBox(height: 20),
            TextField(
              controller: _pass,
              obscureText: true,
              decoration: const InputDecoration(
                  labelText: 'Contraseña para confirmar',
                  border: OutlineInputBorder()),
            ),
            if (_error != null) ...[
              const SizedBox(height: 12),
              Text(_error!, style: TextStyle(color: scheme.error)),
            ],
            const SizedBox(height: 20),
            FilledButton(
              style: FilledButton.styleFrom(backgroundColor: scheme.error),
              onPressed: _busy ? null : _delete,
              child: _busy
                  ? const SizedBox(
                      height: 20,
                      width: 20,
                      child: CircularProgressIndicator(strokeWidth: 2))
                  : const Text('Eliminar mi cuenta definitivamente'),
            ),
            TextButton(
              onPressed: _busy ? null : () => Navigator.of(context).pop(),
              child: const Text('Cancelar'),
            ),
          ],
        ),
      ),
    );
  }
}
