import 'package:flutter_test/flutter_test.dart';
import 'package:nipa/api.dart';
import 'package:nipa/memory.dart';
import 'package:nipa/rika.dart';
import 'package:nipa/room.dart';

void main() {
  final day1 = DateTime(2026, 11, 26, 10);

  test('a new concept starts at most at level 2 and grows one level per talk', () {
    final m = Memory()..firstMet = day1;
    m.apply(Reflection(concepts: [Concept(name: 'PDF', explanation: 'paper in the phone', level: 5)]), now: day1);
    expect(m.concepts['pdf']!.level, 2);

    m.apply(Reflection(concepts: [Concept(name: 'pdf', explanation: 'a document file', level: 5)]), now: day1);
    expect(m.concepts['pdf']!.level, 3);
    expect(m.concepts['pdf']!.explanation, 'a document file');

    // A lower reported level never makes her forget.
    m.apply(Reflection(concepts: [Concept(name: 'pdf', explanation: 'a document file', level: 1)]), now: day1);
    expect(m.concepts['pdf']!.level, 3);
  });

  test('facts are de-duplicated and the name is remembered', () {
    final m = Memory();
    m.apply(Reflection(userName: 'Lain', newFacts: ['Likes ramen', 'likes ramen', ' ']));
    expect(m.userName, 'Lain');
    expect(m.facts, ['Likes ramen']);
  });

  Reflection talk(String name, int level) => Reflection(concepts: [Concept(name: name, explanation: 'x', level: level)]);

  test('one mention unlocks nothing; repeated interest over days does, once', () {
    final m = Memory()..firstMet = day1;
    expect(m.apply(talk('pdf', 2), now: day1), isEmpty);
    expect(m.apply(talk('pdf', 2), now: day1), isEmpty);
    expect(m.apply(talk('pdf', 2), now: day1), isEmpty, reason: 'three talks, but all on one day');
    final day2 = day1.add(const Duration(days: 1));
    final unlocked = m.apply(talk('pdf', 2), now: day2);
    expect(unlocked.map((i) => i.id), ['sticky_pdf']);
    expect(Memory.announce(unlocked.single), contains('PDF'));
    expect(m.apply(talk('pdf', 3), now: day2), isEmpty, reason: 'reported once');
  });

  test('computers: magazine, then her own PC, then a modern one', () {
    final m = Memory()..firstMet = day1;
    var t = day1;
    final seen = <String>[];
    for (var i = 0; i < 14; i++) {
      seen.addAll(m.apply(talk('computer', 5), now: t).map((x) => x.id));
      t = t.add(const Duration(days: 1));
    }
    expect(seen, ['magazine_pc', 'crt_pc', 'modern_pc']);
    expect(m.concepts['computer']!.talks, 14);
    expect(m.concepts['computer']!.days, 14);
  });

  test('at most one new item a day, even when several are earned', () {
    final m = Memory()..firstMet = day1;
    final both = Reflection(concepts: [
      Concept(name: 'plant', explanation: 'x', level: 2),
      Concept(name: 'books', explanation: 'x', level: 2),
    ]);
    final d2 = day1.add(const Duration(days: 1)), d3 = day1.add(const Duration(days: 2));
    for (final t in [day1, day1, day1]) {
      expect(m.apply(both, now: t), isEmpty);
    }
    expect(m.apply(both, now: d2).map((i) => i.id), ['books']);
    expect(m.apply(both, now: d2), isEmpty, reason: 'already got one today');
    expect(m.apply(both, now: d3).map((i) => i.id), ['plant']);
    final copy = Memory.fromJson(m.toJson());
    expect(copy.roomItems(now: d3).map((i) => i.id), ['books', 'plant']);
    expect(copy.apply(both, now: d3), isEmpty, reason: 'the daily limit survives a restart');
  });

  test('topics without special art become notes once they keep coming up', () {
    final m = Memory()..firstMet = day1;
    m.apply(talk('arch', 2), now: day1);
    expect(m.roomItems(now: day1), isEmpty);
    m.apply(talk('arch', 2), now: day1);
    m.apply(talk('arch', 2), now: day1.add(const Duration(days: 1)));
    expect(m.roomItems(now: day1).map((i) => i.id), contains('note_arch'));
  });

  test('memory survives a save/load round trip', () {
    final m = Memory()..firstMet = day1;
    m.apply(Reflection(userName: 'Lain', newFacts: ['Uses Linux'], concepts: [Concept(name: 'linux', explanation: 'penguins', level: 2)], interests: {'computers': 0.9}, episode: 'Lain told me about penguins!'), now: day1);
    final copy = Memory.fromJson(m.toJson());
    expect(copy.userName, 'Lain');
    expect(copy.concepts['linux']!.level, 2);
    expect(copy.concepts['linux']!.talks, 1);
    expect(copy.facts, ['Uses Linux']);
    expect(copy.episodes.single.summary, 'Lain told me about penguins!');
    expect(copy.interests['computers'], closeTo(0.45, 0.001));
    expect(copy.daysTogether(DateTime(2026, 11, 28)), 3);
  });

  test('sprite choice: calm face blinks and talks, expressions hold', () {
    expect(spriteFor(Face.calm, blinking: false, mouthOpen: false), 'calm');
    expect(spriteFor(Face.calm, blinking: true, mouthOpen: false), 'blink');
    expect(spriteFor(Face.calm, blinking: true, mouthOpen: true), 'talk');
    expect(spriteFor(Face.calm, blinking: false, mouthOpen: true, wide: true), 'talk_wide');
    expect(spriteFor(Face.curious, blinking: true, mouthOpen: false), 'blink');
    expect(spriteFor(Face.happy, blinking: true, mouthOpen: true), 'happy');
    expect(faceFromName('surprised'), Face.surprised);
    expect(faceFromName('angry'), Face.calm);
  });

  test('time of day picks the room', () {
    expect(phaseFor(DateTime(2026, 1, 1, 9)), DayPhase.morning);
    expect(phaseFor(DateTime(2026, 1, 1, 18)), DayPhase.sunset);
    expect(phaseFor(DateTime(2026, 1, 1, 23)), DayPhase.night);
    expect(phaseFor(DateTime(2026, 1, 1, 3)), DayPhase.night);
  });

  test('wonders are kept, de-duplicated, capped, taken in order and saved', () {
    final m = Memory();
    m.apply(Reflection(wonders: ['Is Linux a penguin?', 'is linux a penguin?']));
    expect(m.wonders, ['Is Linux a penguin?']);
    for (var i = 0; i < 6; i++) {
      m.apply(Reflection(wonders: ['Question $i?']));
    }
    expect(m.wonders.length, Memory.maxWonders);
    final first = m.wonders.first;
    expect(m.takeWonder(), first);
    expect(m.toPromptJson()['justAsked'], first);
    final back = Memory.fromJson(m.toJson());
    expect(back.wonders, m.wonders);
    expect(back.justAsked, isNull);
    m.apply(Reflection(wonders: [first]));
    expect(m.wonders.contains(first), isFalse, reason: 'the question she just asked is not re-queued');
    expect(m.justAsked, isNull);
  });
}
