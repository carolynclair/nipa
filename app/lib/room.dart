import 'package:flutter/material.dart';

enum DayPhase { morning, sunset, night }

DayPhase phaseFor(DateTime t) {
  final h = t.hour;
  if (h >= 20 || h < 6) return DayPhase.night;
  if (h >= 17) return DayPhase.sunset;
  return DayPhase.morning;
}

/// Light that falls on Rika for each phase (multiplied over her sprite).
Color? tintFor(DayPhase p) => switch (p) {
      DayPhase.morning => null,
      DayPhase.sunset => const Color(0xFFFFE0C8),
      DayPhase.night => const Color(0xFFB9BEEA),
    };

/// The room background, cross-fading when the time of day changes.
class RoomView extends StatelessWidget {
  const RoomView({super.key, required this.phase});
  final DayPhase phase;

  @override
  Widget build(BuildContext context) {
    return AnimatedSwitcher(
      duration: const Duration(milliseconds: 1200),
      child: SizedBox.expand(
        key: ValueKey(phase),
        child: Image.asset('assets/rooms/room_${phase.name}.jpg', fit: BoxFit.cover),
      ),
    );
  }
}
