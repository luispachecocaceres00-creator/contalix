import 'package:flutter/material.dart';
import '../ui/metabolism_logo.dart';
import '../services/auth_service.dart';

/// Se muestra cuando el usuario llega desde el enlace "recuperar contraseña".
class NewPasswordScreen extends StatefulWidget {
  const NewPasswordScreen({super.key, required this.onDone});

  final VoidCallback onDone;

  @override
  State<NewPasswordScreen> createState() => _NewPasswordScreenState();
}

class _NewPasswordScreenState extends State<NewPasswordScreen> {
  final _form = GlobalKey<FormState>();
  final _pass = TextEditingController();
  final _confirm = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _pass.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    final r = await AuthService.updatePassword(_pass.text);
    if (!mounted) return;
    if (r.ok) {
      widget.onDone();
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
      appBar: AppBar(
  title: const Row(
    children: [
      MetabolismLogo(size: 34),
      SizedBox(width: 9),
      Text('Nueva contraseña'),
    ],
  ),
),
      body: SafeArea(
        child: Form(
          key: _form,
          child: ListView(
            padding: const EdgeInsets.all(24),
            children: [
              const Text('Elige una contraseña nueva para tu cuenta.'),
              const SizedBox(height: 20),
              TextFormField(
                controller: _pass,
                obscureText: true,
                decoration: const InputDecoration(
                    labelText: 'Contraseña nueva',
                    helperText: 'Mínimo 8 caracteres',
                    border: OutlineInputBorder()),
                validator: (v) =>
                    (v ?? '').length < 8 ? 'Usa al menos 8 caracteres' : null,
              ),
              const SizedBox(height: 16),
              TextFormField(
                controller: _confirm,
                obscureText: true,
                decoration: const InputDecoration(
                    labelText: 'Repite la contraseña',
                    border: OutlineInputBorder()),
                validator: (v) =>
                    v == _pass.text ? null : 'Las contraseñas no coinciden',
              ),
              if (_error != null) ...[
                const SizedBox(height: 12),
                Text(_error!, style: TextStyle(color: scheme.error)),
              ],
              const SizedBox(height: 20),
              FilledButton(
                onPressed: _busy ? null : _save,
                child: _busy
                    ? const SizedBox(
                        height: 20,
                        width: 20,
                        child: CircularProgressIndicator(strokeWidth: 2))
                    : const Text('Guardar contraseña'),
              ),
              TextButton(
                onPressed: _busy ? null : () => AuthService.signOut(),
                child: const Text('Cancelar'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
