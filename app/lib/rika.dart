import 'dart:async';
import 'dart:math';

import 'package:flutter/material.dart';

import 'api.dart';

// One drawing in six frames: each differs from the base only in the eyes
// or mouth, so swapping them never makes her jump.
const _sprites = {
  'calm': 'assets/rika/rika_base.png',
  'blink': 'assets/rika/rika_base_blink.png',
  'talk': 'assets/rika/rika_talk_a.png',
  'talk_wide': 'assets/rika/rika_talk_b.png',
  'happy': 'assets/rika/rika_nipah.png',
  'surprised': 'assets/rika/rika_surprised.png',
};

/// Which sprite shows for a face, given blink and mouth state, in the 2D
/// fallback. Calm and curious share the base frames (curious adds a head
/// tilt); happy and surprised hold their own face.
String spriteFor(Face face, {required bool blinking, required bool mouthOpen, bool wide = false}) {
  // The 2D art only has happy and surprised faces; the rest borrow the closest.
  if (face == Face.happy || face == Face.shy) return 'happy';
  if (face == Face.surprised) return 'surprised';
  if (mouthOpen) return wide ? 'talk_wide' : 'talk';
  if (blinking || face == Face.sleepy) return 'blink';
  return 'calm';
}

/// Rika: breathes, blinks on her own, moves her mouth while talking, hops when tapped.
class RikaView extends StatefulWidget {
  const RikaView({super.key, required this.face, required this.talking, this.tint, this.onTap});

  final Face face;
  final bool talking;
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
  bool _wide = false; // which open-mouth frame, varied so speech looks natural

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
        setState(() {
          _mouthOpen = !_mouthOpen;
          if (_mouthOpen) _wide = _rng.nextInt(3) == 0;
        });
        flap();
      });
    }

    flap();
  }

  void _tap() {
    _hop.forward(from: 0);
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
    final current = spriteFor(widget.face, blinking: _blinking, mouthOpen: _mouthOpen, wide: _wide);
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
        // Curious: a small head tilt, like she's puzzling something out.
        child: AnimatedRotation(
          turns: widget.face == Face.curious ? -0.012 : 0,
          alignment: Alignment.bottomCenter,
          duration: const Duration(milliseconds: 350),
          curve: Curves.easeOutBack,
          child: sprites,
        ),
      ),
    );
  }
}
