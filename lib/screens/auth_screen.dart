
import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../ui/metabolism_logo.dart';
import '../services/auth_service.dart';

class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key});

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  final _form = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _pass = TextEditingController();
  final _confirm = TextEditingController();
  bool _signup = false;
  bool _hide = true;
  bool _busy = false;
  String? _error;
  String? _info;
  int _failures = 0;
  DateTime? _lockedUntil;

  @override
  void dispose() {
    _email.dispose();
    _pass.dispose();
    _confirm.dispose();
    super.dispose();
  }

  String? _checkEmail(String? v) {
    final s = (v ?? '').trim();
    if (!RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(s)) {
      return 'Escribe un correo válido';
    }
    return null;
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    final lock = _lockedUntil;
    if (!_signup && lock != null && DateTime.now().isBefore(lock)) {
      final s = lock.difference(DateTime.now()).inSeconds + 1;
      setState(() => _error = 'Demasiados intentos. Espera $s segundos.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
      _info = null;
    });
    final email = _email.text.trim();
    final r = _signup
        ? await AuthService.signUp(email, _pass.text)
        : await AuthService.signIn(email, _pass.text);
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (!r.ok) {
        _error = r.message;
        if (!_signup) {
          _failures++;
          if (_failures >= 5) {
            _lockedUntil = DateTime.now().add(const Duration(seconds: 60));
            _failures = 0;
          }
        }
      } else if (r.needsConfirmation) {
        _info = 'Te enviamos un correo. Confírmalo y luego inicia sesión.';
        _signup = false;
      }
    });
  }

  Future<void> _forgot() async {
    if (_checkEmail(_email.text) != null) {
      setState(() => _error =
          'Escribe tu correo arriba para recuperar la contraseña.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final r = await AuthService.resetPassword(_email.text.trim());
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (r.ok) {
        _info =
            'Si el correo tiene cuenta, recibirás un enlace para restablecerla.';
      } else {
        _error = r.message;
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;

    return Scaffold(
      body: SafeArea(
        child: Form(
          key: _form,
          child: ListView(
            padding: const EdgeInsets.all(24),
            children: [
              const SizedBox(height: 20),

              const Center(
                child: MetabolismLogo(size: 104),
              ),

              const SizedBox(height: 12),

              Center(
                child: Text(
                  'Nutremio',
                  style: Theme.of(context)
                      .textTheme
                      .headlineLarge
                      ?.copyWith(
                        fontWeight: FontWeight.w700,
                        letterSpacing: -0.5,
                      ),
                ),
              ),

              const SizedBox(height: 4),

              Center(
                child: Text(_signup ? 'Crea tu cuenta' : 'Inicia sesión'),
              ),

              const SizedBox(height: 28),

              TextFormField(
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                autocorrect: false,
                enableSuggestions: false,
                autofillHints: const [AutofillHints.email],
                decoration: const InputDecoration(
                  labelText: 'Correo electrónico',
                  border: OutlineInputBorder(),
                ),
                validator: _checkEmail,
              ),

              const SizedBox(height: 16),

              TextFormField(
                controller: _pass,
                obscureText: _hide,
                autofillHints: [
                  _signup ? AutofillHints.newPassword : AutofillHints.password
                ],
                decoration: InputDecoration(
                  labelText: 'Contraseña',
                  helperText: _signup ? 'Mínimo 8 caracteres' : null,
                  border: const OutlineInputBorder(),
                  suffixIcon: IconButton(
                    tooltip:
                        _hide ? 'Mostrar contraseña' : 'Ocultar contraseña',
                    icon: Icon(
                        _hide ? Icons.visibility : Icons.visibility_off),
                    onPressed: () => setState(() => _hide = !_hide),
                  ),
                ),
                validator: (v) {
                  if ((v ?? '').isEmpty) return 'Escribe tu contraseña';
                  if (_signup && v!.length < 8) {
                    return 'Usa al menos 8 caracteres';
                  }
                  if (_signup &&
                      v!.toLowerCase() ==
                          _email.text.trim().toLowerCase()) {
                    return 'La contraseña no puede ser tu correo';
                  }
                  return null;
                },
              ),

              if (_signup) ...[
                const SizedBox(height: 16),
                TextFormField(
                  controller: _confirm,
                  obscureText: _hide,
                  decoration: const InputDecoration(
                    labelText: 'Repite la contraseña',
                    border: OutlineInputBorder(),
                  ),
                  validator: (v) =>
                      v == _pass.text ? null : 'Las contraseñas no coinciden',
                ),
              ],

              if (_error != null) ...[
                const SizedBox(height: 12),
                Text(_error!, style: TextStyle(color: scheme.error)),
              ],

              if (_info != null) ...[
                const SizedBox(height: 12),
                Text(_info!),
              ],

              const SizedBox(height: 20),

              FilledButton(
                onPressed: _busy ? null : _submit,
                child: _busy
                    ? const SizedBox(
                        height: 20,
                        width: 20,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : Text(_signup ? 'Crear cuenta' : 'Iniciar sesión'),
              ),

              if (!_signup)
                TextButton(
                  onPressed: _busy ? null : _forgot,
                  child: const Text('¿Olvidaste tu contraseña?'),
                ),

              TextButton(
                onPressed: _busy
                    ? null
                    : () => setState(() {
                          _signup = !_signup;
                          _error = null;
                          _info = null;
                        }),
                child: Text(
                  _signup
                      ? 'Ya tengo cuenta'
                      : 'No tengo cuenta: crear una',
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class MetabolismLogo extends StatelessWidget {
  final double size;

  const MetabolismLogo({super.key, this.size = 100});

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(
        painter: _MetabolismLogoPainter(),
      ),
    );
  }
}

class _MetabolismLogoPainter extends CustomPainter {
  static const turquoise = Color(0xFF20A99B);
  static const lightTurquoise = Color(0xFF83D5CF);
  static const gold = Color(0xFFF4B52E);

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final radius = size.width * 0.36;

    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = size.width * 0.075
      ..strokeCap = StrokeCap.round;

    // Primera flecha curva.
    paint.color = lightTurquoise;
    _drawArrowArc(
      canvas,
      center,
      radius,
      -math.pi * 0.82,
      math.pi * 0.72,
      paint,
    );

    // Segunda flecha curva.
    paint.color = turquoise;
    _drawArrowArc(
      canvas,
      center,
      radius,
      math.pi * 0.18,
      math.pi * 0.72,
      paint,
    );

    // Rayo central.
    final bolt = Path()
      ..moveTo(center.dx - size.width * 0.035,
          center.dy - size.height * 0.25)
      ..lineTo(center.dx + size.width * 0.13,
          center.dy - size.height * 0.25)
      ..lineTo(center.dx + size.width * 0.035,
          center.dy - size.height * 0.035)
      ..lineTo(center.dx + size.width * 0.17,
          center.dy - size.height * 0.035)
      ..lineTo(center.dx - size.width * 0.10,
          center.dy + size.height * 0.27)
      ..lineTo(center.dx - size.width * 0.025,
          center.dy + size.height * 0.065)
      ..lineTo(center.dx - size.width * 0.16,
          center.dy + size.height * 0.065)
      ..close();

    canvas.drawPath(
      bolt,
      Paint()
        ..color = gold
        ..style = PaintingStyle.fill,
      );
  }

  void _drawArrowArc(
    Canvas canvas,
    Offset center,
    double radius,
    double startAngle,
    double sweepAngle,
    Paint paint,
  ) {
    final rect = Rect.fromCircle(center: center, radius: radius);

    final path = Path()
      ..addArc(rect, startAngle, sweepAngle);

    canvas.drawPath(path, paint);

    final endAngle = startAngle + sweepAngle;
    final tip = Offset(
      center.dx + radius * math.cos(endAngle),
      center.dy + radius * math.sin(endAngle),
    );

    // Dirección tangencial de la flecha, en sentido horario.
    final tangent = Offset(
      -math.sin(endAngle),
      math.cos(endAngle),
    );

    final normal = Offset(
      math.cos(endAngle),
      math.sin(endAngle),
    );

    final arrowLength = paint.strokeWidth * 2.0;
    final arrowWidth = paint.strokeWidth * 1.15;

    final base = tip - tangent * arrowLength;

    final arrow = Path()
      ..moveTo(tip.dx, tip.dy)
      ..lineTo(
        base.dx + normal.dx * arrowWidth,
        base.dy + normal.dy * arrowWidth,
      )
      ..lineTo(
        base.dx - normal.dx * arrowWidth,
        base.dy - normal.dy * arrowWidth,
      )
      ..close();

    canvas.drawPath(
      arrow,
      Paint()
        ..color = paint.color
        ..style = PaintingStyle.fill,
      );
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
