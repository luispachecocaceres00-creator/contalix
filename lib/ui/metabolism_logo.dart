
import 'dart:math' as math;
import 'package:flutter/material.dart';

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

    paint.color = lightTurquoise;
    _drawArrowArc(
      canvas, center, radius, -math.pi * 0.82, math.pi * 0.72, paint,
    );

    paint.color = turquoise;
    _drawArrowArc(
      canvas, center, radius, math.pi * 0.18, math.pi * 0.72, paint,
    );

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
      Paint()..color = gold,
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
    final path = Path()..addArc(rect, startAngle, sweepAngle);
    canvas.drawPath(path, paint);

    final endAngle = startAngle + sweepAngle;
    final tip = Offset(
      center.dx + radius * math.cos(endAngle),
      center.dy + radius * math.sin(endAngle),
    );

    final tangent = Offset(
      -math.sin(endAngle),
      math.cos(endAngle),
    );

    final normal = Offset(
      math.cos(endAngle),
      math.sin(endAngle),
    );

    final arrowLength = paint.strokeWidth * 2;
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
