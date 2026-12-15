import 'dart:async';
import 'dart:math';

import 'package:flutter/material.dart';

import 'api.dart';

const _sprites = {
  'calm': 'assets/rika/rika_base.png',
  'blink': 'assets/rika/rika_base_blink.png',
  'talk': 'assets/rika/rika_talk_a.png',
  'happy': 'assets/rika/rika_exp_happy.png',
  'curious': 'assets/rika/rika_exp_curious.png',
  'surprised': 'assets/rika/rika_exp_surprised.png',
};

/// Which sprite shows for a face, given blink and mouth state.
String spriteFor(Face face, {required bool blinking, required bool mouthOpen, bool sleeping = false}) {
  if (sleeping) return 'blink'; // eyes closed
  if (face == Face.calm) {
    if (mouthOpen) return 'talk';
    if (blinking) return 'blink';
    return 'calm';
  }
  // Expressions keep their own face; only the calm face blinks and talks for now.
  if (face == Face.curious && blinking) return 'blink';
  return face.name;
}

/// Rika: breathes, blinks on her own, moves her mouth while talking, hops when tapped.
class RikaView extends StatefulWidget {
  const RikaView({super.key, required this.face, required this.talking, this.sleeping = false, this.tint, this.onTap});

  final Face face;
  final bool talking;
  /// Her server (the PC) is off: eyes closed, slow breathing, little Zzz.
  final bool sleeping;
  final Color? tint; // lighting from the room (sunset, night)
  final VoidCallback? onTap;

  @override
  State<RikaView> createState() => _RikaViewState();
}

class _RikaViewState extends State<RikaView> with TickerProviderStateMixin {
  late final AnimationController _breath =
      AnimationController(vsync: this, duration: const Duration(milliseconds: 3600))..repeat(reverse: true);
  late final AnimationController _hop = AnimationController(vsync: this, duration: const Duration(milliseconds: 600));
  final _rng = Random();
  Timer? _blinkTimer;
  Timer? _mouthTimer;
  bool _blinking = false;
  bool _mouthOpen = false;

  @override
  void initState() {
    super.initState();
    _scheduleBlink();
    _syncMouth();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    for (final path in _sprites.values) {
      precacheImage(AssetImage(path), context);
    }
  }

  @override
  void didUpdateWidget(RikaView old) {
    super.didUpdateWidget(old);
    if (old.talking != widget.talking) _syncMouth();
    if (old.sleeping != widget.sleeping) {
      _breath.duration = Duration(milliseconds: widget.sleeping ? 5600 : 3600);
      _breath.repeat(reverse: true);
    }
  }

  void _scheduleBlink() {
    _blinkTimer = Timer(Duration(milliseconds: 2200 + _rng.nextInt(3200)), () {
      if (!mounted) return;
      setState(() => _blinking = true);
      Timer(const Duration(milliseconds: 130), () {
        if (mounted) setState(() => _blinking = false);
      });
      _scheduleBlink();
    });
  }

  void _syncMouth() {
    _mouthTimer?.cancel();
    if (!widget.talking) {
      if (_mouthOpen) setState(() => _mouthOpen = false);
      return;
    }
    void flap() {
      _mouthTimer = Timer(Duration(milliseconds: 100 + _rng.nextInt(90)), () {
        if (!mounted || !widget.talking) return;
        setState(() => _mouthOpen = !_mouthOpen);
        flap();
      });
    }

    flap();
  }

  void _tap() {
    if (!widget.sleeping) _hop.forward(from: 0);
    widget.onTap?.call();
  }

  @override
  void dispose() {
    _blinkTimer?.cancel();
    _mouthTimer?.cancel();
    _breath.dispose();
    _hop.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final current = spriteFor(widget.face, blinking: _blinking, mouthOpen: _mouthOpen, sleeping: widget.sleeping);
    Widget sprites = Stack(
      children: [
        // All sprites stay laid out so swapping is instant (no decode flicker).
        for (final e in _sprites.entries)
          Opacity(
            opacity: e.key == current ? 1 : 0,
            child: Image.asset(e.value, fit: BoxFit.contain, gaplessPlayback: true),
          ),
      ],
    );
    if (widget.tint != null) {
      sprites = ColorFiltered(colorFilter: ColorFilter.mode(widget.tint!, BlendMode.modulate), child: sprites);
    }
    return GestureDetector(
      onTap: _tap,
      child: AnimatedBuilder(
        animation: Listenable.merge([_breath, _hop]),
        builder: (context, child) {
          final b = Curves.easeInOut.transform(_breath.value);
          // Two bounces: a big hop then a small one.
          final h = _hop.value;
          final hop = h < 0.65 ? sin(h / 0.65 * pi) : 0.3 * sin((h - 0.65) / 0.35 * pi);
          return Transform.translate(
            offset: Offset(0, -hop * 28),
            child: Transform(
              alignment: Alignment.bottomCenter,
              transform: Matrix4.diagonal3Values(1 + 0.006 * b, 1 + 0.014 * b, 1),
              child: child,
            ),
          );
        },
        child: widget.sleeping
            ? Stack(children: [sprites, Positioned(top: 0, right: 0, child: _Zzz(breath: _breath))])
            : sprites,
      ),
    );
  }
}

/// Little floating "z z Z" while she sleeps.
class _Zzz extends StatelessWidget {
  const _Zzz({required this.breath});
  final Animation<double> breath;

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: breath,
      builder: (context, _) {
        final t = breath.value;
        return Padding(
          padding: const EdgeInsets.only(top: 40, right: 36),
          child: Column(
            key: const Key('rika-zzz'),
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              for (final (i, size) in [(2, 30.0), (1, 22.0), (0, 16.0)])
                Opacity(
                  opacity: (0.35 + 0.65 * ((t + i * 0.33) % 1)).clamp(0, 1),
                  child: Padding(
                    padding: EdgeInsets.only(right: i * 14.0),
                    child: Text('z', style: TextStyle(fontSize: size, fontWeight: FontWeight.w800, color: const Color(0xFF6B5FA6))),
                  ),
                ),
            ],
          ),
        );
      },
    );
  }
}
