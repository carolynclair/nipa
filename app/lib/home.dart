import 'dart:async';

import 'package:flutter/material.dart';

import 'api.dart';
import 'memory.dart';
import 'rika.dart';
import 'room.dart';
import 'room_items.dart';
import 'settings.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.api, required this.store});
  final RikaApi api;
  final MemoryStore store;

  /// How often to check whether the PC is back while she sleeps.
  static const wakeCheckEvery = Duration(seconds: 30);

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with WidgetsBindingObserver {
  Memory? _memory;
  final List<Turn> _history = [];
  int _reflectedUpTo = 0; // index in _history already turned into memories
  Face _face = Face.calm;
  String _activity = 'looking around';
  bool _talking = false;
  bool _waiting = false;
  DayPhase _phase = phaseFor(DateTime.now());
  Timer? _clock;
  Timer? _talkTimer;
  Timer? _faceTimer;
  final _input = TextEditingController();
  final Set<String> _fresh = {}; // room items that just appeared
  bool _asleep = false; // her server (the PC) isn't answering
  bool _greeted = false;
  Timer? _wakeTimer;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _clock = Timer.periodic(const Duration(minutes: 1), (_) {
      final p = phaseFor(DateTime.now());
      if (p != _phase) setState(() => _phase = p);
    });
    widget.store.load().then((m) {
      if (!mounted) return;
      setState(() => _memory = m);
      _checkAwake();
    });
  }

  /// Asks the server whether Rika is awake, and greets or sleeps accordingly.
  Future<void> _checkAwake() async {
    final h = await widget.api.health();
    if (!mounted) return;
    if (h.awake) {
      _wakeUp();
    } else {
      _fallAsleep();
    }
  }

  void _fallAsleep() {
    _wakeTimer?.cancel();
    _wakeTimer = Timer.periodic(HomeScreen.wakeCheckEvery, (_) => _checkAwake());
    if (_asleep) return;
    setState(() {
      _asleep = true;
      _face = Face.calm;
      _activity = 'asleep';
    });
    _say('Zzz... mii... (Rika is asleep. She wakes up when your PC is on.)', Face.calm, 'asleep', record: false);
  }

  void _wakeUp() {
    _wakeTimer?.cancel();
    _wakeTimer = null;
    final wasAsleep = _asleep;
    if (wasAsleep) setState(() => _asleep = false);
    final m = _memory;
    if (m == null) return;
    if (!_greeted) {
      _greeted = true;
      _greet(m);
    } else if (wasAsleep) {
      _say('Fwaa... I dozed off! I\'m awake now. Nipah~!', Face.happy, 'rubbing her eyes', record: false);
    }
  }

  Future<void> _openSettings() async {
    final changed = await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => SettingsScreen(api: widget.api)),
    );
    if (changed == true && mounted) {
      setState(() {});
      _checkAwake();
    }
  }

  void _greet(Memory m) {
    final name = m.userName;
    final first = m.episodes.isEmpty && m.concepts.isEmpty;
    if (first) {
      _say('Mii~? Oh! Hello! I\'m Rika. Who are you?', Face.surprised, 'peeking at you', record: false);
      return;
    }
    // She thought about you while you were away: open with her question.
    final wonder = m.takeWonder();
    final hello = 'Welcome back${name == null ? '' : ', $name'}! Nipah~!';
    if (wonder == null) {
      _say(hello, Face.happy, 'waving at you', record: false);
    } else {
      _say('$hello I was thinking while you were gone... $wonder', Face.curious, 'full of questions', record: false);
      widget.store.save(m);
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Leaving the app is a natural end of a conversation: remember it.
    if (state == AppLifecycleState.paused) _reflect();
    // Coming back to the app: if she was asleep, see if the PC is on now.
    if (state == AppLifecycleState.resumed && _asleep) _checkAwake();
  }

  void _say(String text, Face face, String activity, {bool record = true}) {
    setState(() {
      if (record) _history.add(Turn(false, text));
      _bubbles.add(_Bubble(false, text));
      _face = face;
      if (activity.isNotEmpty) _activity = activity;
      _talking = true;
    });
    _talkTimer?.cancel();
    _talkTimer = Timer(Duration(milliseconds: (text.length * 55).clamp(600, 3200)), () {
      if (mounted) setState(() => _talking = false);
    });
    // Strong expressions relax back to calm after a while.
    _faceTimer?.cancel();
    if (face != Face.calm) {
      _faceTimer = Timer(const Duration(seconds: 6), () {
        if (mounted && !_talking) setState(() => _face = Face.calm);
      });
    }
  }

  final List<_Bubble> _bubbles = [];

  Future<void> _send() async {
    final text = _input.text.trim();
    final memory = _memory;
    if (text.isEmpty || memory == null || _waiting || _asleep) return;
    _input.clear();
    setState(() {
      _bubbles.add(_Bubble(true, text));
      _waiting = true;
      _activity = 'thinking...';
    });
    final past = List<Turn>.of(_history);
    _history.add(Turn(true, text));
    try {
      final r = await widget.api.chat(memory, past, text);
      if (!mounted) return;
      _say(r.text, r.face, r.activity);
    } on RikaAsleep {
      if (!mounted) return;
      _history.removeLast();
      _input.text = text; // keep it so it can be sent when she wakes
      setState(() => _waiting = false);
      _fallAsleep();
      return;
    } on RikaUnauthorized {
      if (!mounted) return;
      _history.removeLast();
      _say('Mii? The door won\'t open... (The app token is wrong. Check it in settings.)', Face.surprised, 'knocking', record: false);
    } catch (_) {
      if (!mounted) return;
      _history.removeLast();
      _say('Mii... I couldn\'t hear you. Can you say it again?', Face.curious, 'listening hard', record: false);
    } finally {
      if (mounted) setState(() => _waiting = false);
    }
    // Every few messages, turn the conversation into memories.
    final userTurns = _history.skip(_reflectedUpTo).where((t) => t.fromUser).length;
    if (userTurns >= 4) _reflect();
  }

  bool _reflecting = false;

  Future<void> _reflect() async {
    final memory = _memory;
    if (memory == null || _reflecting || _reflectedUpTo >= _history.length) return;
    _reflecting = true;
    final end = _history.length;
    final slice = _history.sublist(_reflectedUpTo, end);
    try {
      final r = await widget.api.reflect(memory, slice);
      final unlocked = memory.apply(r);
      _reflectedUpTo = end;
      await widget.store.save(memory);
      if (mounted && unlocked.isNotEmpty) {
        final ids = unlocked.map((i) => i.id).toSet();
        setState(() => _fresh.addAll(ids));
        Timer(const Duration(seconds: 4), () {
          if (mounted) setState(() => _fresh.removeAll(ids));
        });
        // She shows it off herself, unless she's mid-reply.
        if (!_waiting) _say(Memory.announce(unlocked.first), Face.happy, 'showing off something new', record: false);
      }
      if (mounted) setState(() {});
    } catch (_) {
      // Keep the turns; they will be reflected on next time.
    } finally {
      _reflecting = false;
    }
  }

  void _tapRika() {
    if (_waiting) return;
    if (_asleep) {
      _say('Mmm... five more minutes... (Rika is asleep until your PC is on.)', Face.calm, 'asleep', record: false);
      return;
    }
    _say('Nipah~! ♡', Face.happy, 'hopping', record: false);
  }

  void _showMemories() {
    final m = _memory;
    if (m == null) return;
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (_) => _MemoriesSheet(memory: m),
    );
  }

  @override
  void dispose() {
    _reflect();
    WidgetsBinding.instance.removeObserver(this);
    _clock?.cancel();
    _wakeTimer?.cancel();
    _talkTimer?.cancel();
    _faceTimer?.cancel();
    _input.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final visible = _bubbles.length > 3 ? _bubbles.sublist(_bubbles.length - 3) : _bubbles;
    return Scaffold(
      body: Stack(
        children: [
          Positioned.fill(child: RoomView(phase: _phase)),
          if (_memory != null)
            Positioned.fill(child: RoomItemsLayer(items: _memory!.roomItems(), fresh: _fresh, tint: tintFor(_phase))),
          // Rika stands on the tatami, lower centre.
          Align(
            alignment: const Alignment(0, 0.62),
            child: FractionallySizedBox(
              widthFactor: 0.8,
              child: RikaView(face: _face, talking: _talking, sleeping: _asleep, tint: tintFor(_phase), onTap: _tapRika),
            ),
          ),
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
              child: Column(
                children: [
                  _TopBar(
                    activity: _activity,
                    days: _memory?.daysTogether() ?? 1,
                    demo: widget.api.isDemo,
                    asleep: _asleep,
                    onMemories: _showMemories,
                    onSettings: _openSettings,
                  ),
                  const SizedBox(height: 8),
                  for (final b in visible) _BubbleView(b, key: ObjectKey(b)),
                  const Spacer(),
                  _InputBar(controller: _input, waiting: _waiting, asleep: _asleep, onSend: _send),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Bubble {
  _Bubble(this.fromUser, this.text);
  final bool fromUser;
  final String text;
}

class _TopBar extends StatelessWidget {
  const _TopBar({
    required this.activity,
    required this.days,
    required this.demo,
    required this.asleep,
    required this.onMemories,
    required this.onSettings,
  });
  final String activity;
  final int days;
  final bool demo;
  final bool asleep;
  final VoidCallback onMemories;
  final VoidCallback onSettings;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 6, 0, 6),
      decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.85), borderRadius: BorderRadius.circular(20)),
      child: Row(
        children: [
          Container(
            width: 9,
            height: 9,
            decoration: BoxDecoration(color: asleep ? const Color(0xFFB4ACC4) : const Color(0xFF5FD39A), shape: BoxShape.circle),
          ),
          const SizedBox(width: 8),
          const Text('Rika ♡', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              demo ? 'demo mode · $activity' : (asleep ? 'asleep · PC is off' : activity),
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(color: Color(0xFF6B5F86), fontSize: 13),
            ),
          ),
          Text('Day $days', style: const TextStyle(color: Color(0xFF6B5F86), fontSize: 13)),
          IconButton(onPressed: onMemories, icon: const Icon(Icons.favorite_border), tooltip: 'Our memories'),
          IconButton(onPressed: onSettings, icon: const Icon(Icons.settings_outlined), tooltip: 'Connect to Rika\'s server'),
        ],
      ),
    );
  }
}

class _BubbleView extends StatelessWidget {
  const _BubbleView(this.b, {super.key});
  final _Bubble b;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: b.fromUser ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.only(bottom: 6),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.78),
        decoration: BoxDecoration(
          color: b.fromUser ? const Color(0xFF7B5FD6) : Colors.white,
          borderRadius: BorderRadius.circular(16),
          boxShadow: const [BoxShadow(color: Color(0x332B2140), blurRadius: 12, offset: Offset(0, 4))],
        ),
        child: Text(b.text, style: TextStyle(color: b.fromUser ? Colors.white : const Color(0xFF2B2140), fontSize: 15)),
      ),
    );
  }
}

class _InputBar extends StatelessWidget {
  const _InputBar({required this.controller, required this.waiting, required this.asleep, required this.onSend});
  final TextEditingController controller;
  final bool waiting;
  final bool asleep;
  final VoidCallback onSend;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.only(left: 18, right: 6),
      decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.92), borderRadius: BorderRadius.circular(26)),
      child: Row(
        children: [
          Expanded(
            child: TextField(
              controller: controller,
              textInputAction: TextInputAction.send,
              onSubmitted: (_) => onSend(),
              decoration: InputDecoration(border: InputBorder.none, hintText: asleep ? 'Rika is asleep...' : 'Talk to Rika...'),
            ),
          ),
          IconButton(
            onPressed: waiting || asleep ? null : onSend,
            icon: waiting
                ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                : const Icon(Icons.send_rounded, color: Color(0xFF7B5FD6)),
          ),
        ],
      ),
    );
  }
}

class _MemoriesSheet extends StatelessWidget {
  const _MemoriesSheet({required this.memory});
  final Memory memory;

  @override
  Widget build(BuildContext context) {
    final concepts = memory.concepts.values.toList()..sort((a, b) => b.level.compareTo(a.level));
    final items = memory.roomItems();
    Widget section(String title, List<Widget> children) => Padding(
          padding: const EdgeInsets.only(bottom: 16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
            const SizedBox(height: 6),
            if (children.isEmpty) const Text('Nothing yet.', style: TextStyle(color: Colors.black54)),
            ...children,
          ]),
        );
    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.6,
      builder: (_, scroll) => ListView(
        controller: scroll,
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
        children: [
          const Text('Our memories ♡', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 22)),
          const SizedBox(height: 12),
          section('Things I learned from you', [
            for (final c in concepts)
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(c.name),
                subtitle: Text(c.explanation),
                trailing: Text('${'★' * c.level}${'☆' * (5 - c.level)}'),
              ),
          ]),
          section('About you', [for (final f in [if (memory.userName != null) 'Your name is ${memory.userName}', ...memory.facts]) Text('• $f')]),
          section('In my room', [for (final i in items) Text('• ${i.description}')]),
          section('Our days', [for (final e in memory.episodes.reversed.take(10)) Text('• ${e.summary}')]),
        ],
      ),
    );
  }
}
