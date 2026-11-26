import 'dart:math';

import 'package:flutter/material.dart';

import 'memory.dart';

/// Where an item sits in the room picture, in fractions of the picture
/// (0,0 top-left; 1,1 bottom-right). [x], [y] is the item's bottom centre
/// (its centre for wall notes), [w] its width as a fraction of picture width.
class Spot {
  const Spot(this.x, this.y, this.w);
  final double x, y, w;
}

/// Room picture size. The three rooms are the same picture at different
/// times of day, so one set of spots fits all of them.
const roomImageSize = Size(768, 1344);

// Rika stands in the middle (picture x 0.36-0.64), and phones crop the
// picture's sides to about x 0.09-0.91, so items sit between those.
const itemSpots = <String, Spot>{
  'lights': Spot(0.5, 0.235, 0.8),
  'penguin': Spot(0.2, 0.79, 0.13),
  'plant': Spot(0.84, 0.7, 0.1),
  'books': Spot(0.3, 0.885, 0.1),
  'games': Spot(0.68, 0.885, 0.1),
  'cassette': Spot(0.3, 0.8, 0.07),
  'magazine_pc': Spot(0.17, 0.875, 0.14),
  'crt_pc': Spot(0.78, 0.82, 0.2),
  'modern_pc': Spot(0.78, 0.82, 0.2),
  'cookbook': Spot(0.83, 0.885, 0.13),
};

/// Pinned-note spots: on the shoji either side of Rika.
const noteSpots = <Spot>[
  Spot(0.22, 0.36, 0.11),
  Spot(0.78, 0.36, 0.11),
  Spot(0.2, 0.5, 0.11),
  Spot(0.8, 0.5, 0.11),
  Spot(0.27, 0.25, 0.11),
  Spot(0.73, 0.25, 0.11),
];

/// Short text written on a note, in Rika's words.
String noteText(RoomItem item) {
  if (item.id == 'sticky_pdf') return 'PDF =\npaper in\nthe phone!';
  final name = item.id.startsWith('note_') ? item.id.substring(5) : item.id;
  return '$name ♡';
}

bool isNote(String id) => id == 'sticky_pdf' || id.startsWith('note_');

/// Draws Rika's unlocked things on top of the room picture. Items listed in
/// [fresh] pop in with a sparkle. Real art goes in
/// assets/items/<id>.png (see [itemsWithArt]); until then each item has a
/// hand-drawn stand-in.
class RoomItemsLayer extends StatelessWidget {
  const RoomItemsLayer({super.key, required this.items, this.fresh = const {}, this.tint});
  final List<RoomItem> items;
  final Set<String> fresh;
  final Color? tint;

  @override
  Widget build(BuildContext context) {
    final ids = items.map((i) => i.id).toSet();
    return LayoutBuilder(builder: (context, box) {
      // Same maths as BoxFit.cover, so items stay glued to the picture.
      final s = max(box.maxWidth / roomImageSize.width, box.maxHeight / roomImageSize.height);
      final dx = (box.maxWidth - roomImageSize.width * s) / 2;
      final dy = (box.maxHeight - roomImageSize.height * s) / 2;
      final pw = roomImageSize.width * s, ph = roomImageSize.height * s;

      final children = <Widget>[];
      var note = 0;
      for (final item in items) {
        if (item.id == 'crt_pc' && ids.contains('modern_pc')) continue; // upgraded
        final noteLike = isNote(item.id);
        final spot = noteLike ? (note < noteSpots.length ? noteSpots[note++] : null) : itemSpots[item.id];
        if (spot == null) continue;
        final w = spot.w * pw;
        final h = noteLike ? w : w * _aspect(item.id);
        final left = dx + spot.x * pw - w / 2;
        final top = dy + spot.y * ph - (noteLike ? h / 2 : h);
        Widget child = noteLike ? _Note(text: noteText(item), seed: item.id.hashCode) : _ItemArt(id: item.id);
        if (fresh.contains(item.id)) child = _PopIn(child: child);
        children.add(Positioned(
          key: ValueKey(item.id),
          left: left,
          top: top,
          width: w,
          height: h,
          child: Semantics(label: item.description, child: child),
        ));
      }
      final layer = Stack(clipBehavior: Clip.none, children: children);
      return IgnorePointer(
        child: tint == null ? layer : ColorFiltered(colorFilter: ColorFilter.mode(tint!, BlendMode.modulate), child: layer),
      );
    });
  }

  static double _aspect(String id) => switch (id) {
        'lights' => 0.08,
        'magazine_pc' => 0.55,
        'penguin' => 356 / 360,
        'crt_pc' => 360 / 341,
        'games' => 338 / 360,
        'books' => 360 / 317,
        'plant' => 360 / 239,
        'modern_pc' => 0.7,
        'cookbook' => 0.6,
        'cassette' => 0.65,
        _ => 1,
      };
}

/// Items that have generated art in assets/items/<id>.png. Add an id here
/// when its picture is dropped in; the rest use the painted stand-in.
const itemsWithArt = <String>{'crt_pc', 'penguin', 'games', 'books', 'plant'};

class _ItemArt extends StatelessWidget {
  const _ItemArt({required this.id});
  final String id;

  @override
  Widget build(BuildContext context) {
    if (!itemsWithArt.contains(id)) return CustomPaint(painter: _StandIn(id));
    return Image.asset('assets/items/$id.png', fit: BoxFit.contain, errorBuilder: (_, _, _) => CustomPaint(painter: _StandIn(id)));
  }
}

/// A little paper note pinned up, in Rika's handwriting.
class _Note extends StatelessWidget {
  const _Note({required this.text, required this.seed});
  final String text;
  final int seed;

  static const _papers = [Color(0xFFFFF3A8), Color(0xFFFFD6E4), Color(0xFFD7F0FF), Color(0xFFE2F7D2)];

  @override
  Widget build(BuildContext context) {
    final r = Random(seed);
    return Transform.rotate(
      angle: (r.nextDouble() - 0.5) * 0.22,
      child: LayoutBuilder(builder: (context, box) {
        final w = box.maxWidth;
        return Stack(clipBehavior: Clip.none, children: [
          Positioned.fill(
            child: Container(
              padding: EdgeInsets.all(w * 0.08),
              decoration: BoxDecoration(
                color: _papers[r.nextInt(_papers.length)],
                borderRadius: BorderRadius.circular(w * 0.04),
                boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.18), blurRadius: w * 0.06, offset: Offset(0, w * 0.03))],
              ),
              alignment: Alignment.center,
              child: FittedBox(
                child: Text(
                  text,
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Color(0xFF5A4636), fontWeight: FontWeight.w700, height: 1.1, fontStyle: FontStyle.italic),
                ),
              ),
            ),
          ),
          Positioned(
            top: -w * 0.05,
            left: w * 0.42,
            child: Container(
              width: w * 0.16,
              height: w * 0.16,
              decoration: const BoxDecoration(color: Color(0xFFE5484D), shape: BoxShape.circle),
            ),
          ),
        ]);
      }),
    );
  }
}

/// Pops a new item in with a bounce and a ring of sparkles.
class _PopIn extends StatefulWidget {
  const _PopIn({required this.child});
  final Widget child;

  @override
  State<_PopIn> createState() => _PopInState();
}

class _PopInState extends State<_PopIn> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 2600))..forward();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _c,
      builder: (context, child) {
        final pop = Curves.elasticOut.transform((_c.value * 2.2).clamp(0.0, 1.0));
        return Stack(clipBehavior: Clip.none, children: [
          Positioned.fill(child: Transform.scale(scale: pop, child: child)),
          if (_c.value < 1) Positioned.fill(child: CustomPaint(painter: _Sparkles(_c.value))),
        ]);
      },
      child: widget.child,
    );
  }
}

class _Sparkles extends CustomPainter {
  _Sparkles(this.t);
  final double t;

  @override
  void paint(Canvas canvas, Size size) {
    final c = size.center(Offset.zero);
    final radius = max(size.width, size.height) * (0.4 + t * 0.6);
    final fade = (1 - t).clamp(0.0, 1.0);
    final p = Paint()..color = const Color(0xFFFFE27A).withValues(alpha: fade);
    for (var i = 0; i < 8; i++) {
      final a = i * pi / 4 + t * 1.5;
      _star(canvas, c + Offset(cos(a), sin(a)) * radius, size.shortestSide * 0.12 * (1 - t * 0.5), p);
    }
  }

  void _star(Canvas canvas, Offset o, double r, Paint p) {
    final path = Path()
      ..moveTo(o.dx, o.dy - r)
      ..quadraticBezierTo(o.dx, o.dy, o.dx + r, o.dy)
      ..quadraticBezierTo(o.dx, o.dy, o.dx, o.dy + r)
      ..quadraticBezierTo(o.dx, o.dy, o.dx - r, o.dy)
      ..quadraticBezierTo(o.dx, o.dy, o.dx, o.dy - r);
    canvas.drawPath(path, p);
  }

  @override
  bool shouldRepaint(_Sparkles old) => old.t != t;
}

/// Simple hand-drawn stand-ins, used until the generated art is added.
class _StandIn extends CustomPainter {
  _StandIn(this.id);
  final String id;

  static const ink = Color(0xFF5A4636);

  @override
  void paint(Canvas canvas, Size s) {
    final w = s.width, h = s.height;
    final line = Paint()
      ..color = ink
      ..style = PaintingStyle.stroke
      ..strokeWidth = max(1.2, w * 0.02)
      ..strokeJoin = StrokeJoin.round;
    void shape(RRect r, Color fill) {
      canvas.drawRRect(r, Paint()..color = fill);
      canvas.drawRRect(r, line);
    }

    RRect rr(double l, double t, double r, double b, [double rad = 0.06]) =>
        RRect.fromLTRBR(l * w, t * h, r * w, b * h, Radius.circular(rad * w));

    switch (id) {
      case 'lights':
        final wire = Path()..moveTo(0, h * 0.2);
        for (var i = 0; i < 8; i++) {
          wire.quadraticBezierTo(w * (i + 0.5) / 8, h * 0.75, w * (i + 1) / 8, h * 0.2);
        }
        canvas.drawPath(wire, line..strokeWidth = max(1.0, h * 0.06));
        const bulbs = [Color(0xFFFFE27A), Color(0xFFFFB3C7), Color(0xFFB8E6FF), Color(0xFFC8F2B0)];
        for (var i = 0; i < 16; i++) {
          final o = Offset(w * (i + 0.5) / 16, h * (i.isEven ? 0.55 : 0.62));
          canvas.drawCircle(o, h * 0.32, Paint()..color = bulbs[i % 4].withValues(alpha: 0.3));
          canvas.drawCircle(o, h * 0.18, Paint()..color = bulbs[i % 4]);
        }
      case 'magazine_pc':
        shape(rr(0.04, 0.1, 0.96, 0.95), const Color(0xFFFF8FB1));
        shape(rr(0.14, 0.22, 0.62, 0.62), const Color(0xFF8FD3FF));
        canvas.drawRect(Rect.fromLTRB(0.68 * w, 0.24 * h, 0.88 * w, 0.32 * h), Paint()..color = const Color(0xFFFFF3A8));
        canvas.drawRect(Rect.fromLTRB(0.68 * w, 0.42 * h, 0.88 * w, 0.5 * h), Paint()..color = Colors.white);
      case 'crt_pc':
        shape(rr(0.15, 0.05, 0.85, 0.65, 0.08), const Color(0xFFEDE3C8));
        shape(rr(0.25, 0.13, 0.75, 0.52, 0.06), const Color(0xFF3B5D4B));
        canvas.drawLine(Offset(w * 0.32, h * 0.25), Offset(w * 0.5, h * 0.25), Paint()..color = const Color(0xFF9CFFB8)..strokeWidth = h * 0.03);
        shape(rr(0.05, 0.72, 0.95, 0.95, 0.04), const Color(0xFFE3D7B8));
      case 'modern_pc':
        shape(rr(0.15, 0.02, 0.85, 0.7, 0.05), const Color(0xFFCFD5E6));
        shape(rr(0.2, 0.08, 0.8, 0.64, 0.03), const Color(0xFFBFE7FF));
        canvas.drawCircle(Offset(w * 0.5, h * 0.36), w * 0.08, Paint()..color = const Color(0xFFFF8FB1));
        shape(rr(0.02, 0.72, 0.98, 0.92, 0.05), const Color(0xFFE6E9F2));
      case 'penguin':
        final body = Rect.fromLTRB(0.12 * w, 0.18 * h, 0.88 * w, 0.98 * h);
        canvas.drawOval(body, Paint()..color = const Color(0xFF3E4A66));
        canvas.drawOval(body, line);
        canvas.drawOval(Rect.fromLTRB(0.28 * w, 0.4 * h, 0.72 * w, 0.96 * h), Paint()..color = Colors.white);
        canvas.drawCircle(Offset(0.38 * w, 0.36 * h), w * 0.05, Paint()..color = Colors.white);
        canvas.drawCircle(Offset(0.62 * w, 0.36 * h), w * 0.05, Paint()..color = Colors.white);
        canvas.drawCircle(Offset(0.38 * w, 0.37 * h), w * 0.025, Paint()..color = ink);
        canvas.drawCircle(Offset(0.62 * w, 0.37 * h), w * 0.025, Paint()..color = ink);
        canvas.drawOval(Rect.fromLTRB(0.42 * w, 0.42 * h, 0.58 * w, 0.5 * h), Paint()..color = const Color(0xFFFFB347));
        canvas.drawCircle(Offset(0.3 * w, 0.48 * h), w * 0.05, Paint()..color = const Color(0x66FF8FB1));
        canvas.drawCircle(Offset(0.7 * w, 0.48 * h), w * 0.05, Paint()..color = const Color(0x66FF8FB1));
      case 'cookbook':
        shape(rr(0.02, 0.1, 0.5, 0.95, 0.03), const Color(0xFFFFFBF0));
        shape(rr(0.5, 0.1, 0.98, 0.95, 0.03), const Color(0xFFFFFBF0));
        canvas.drawOval(Rect.fromLTRB(0.58 * w, 0.3 * h, 0.9 * w, 0.75 * h), Paint()..color = const Color(0xFFFFC27A));
        canvas.drawOval(Rect.fromLTRB(0.58 * w, 0.3 * h, 0.9 * w, 0.75 * h), line);
        for (var i = 0; i < 4; i++) {
          canvas.drawLine(Offset(0.1 * w, (0.3 + i * 0.13) * h), Offset(0.42 * w, (0.3 + i * 0.13) * h), Paint()..color = const Color(0x665A4636)..strokeWidth = h * 0.03);
        }
      case 'cassette':
        shape(rr(0.04, 0.08, 0.96, 0.92, 0.08), const Color(0xFFB8A6FF));
        shape(rr(0.16, 0.22, 0.84, 0.62, 0.05), const Color(0xFFFFF3A8));
        canvas.drawCircle(Offset(0.36 * w, 0.42 * h), w * 0.08, Paint()..color = ink);
        canvas.drawCircle(Offset(0.64 * w, 0.42 * h), w * 0.08, Paint()..color = ink);
    }
  }

  @override
  bool shouldRepaint(_StandIn old) => old.id != id;
}
