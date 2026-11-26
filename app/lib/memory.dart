import 'dart:convert';
import 'dart:math';

import 'package:shared_preferences/shared_preferences.dart';

/// A modern thing Rika has been taught, in her own words.
class Concept {
  Concept({required this.name, required this.explanation, required this.level, this.firstSeen, this.lastSeen, this.talks = 1, this.days = 1});

  final String name;
  String explanation;
  int level; // 0-5
  int talks; // how many conversations it came up in
  int days; // on how many different days
  DateTime? firstSeen;
  DateTime? lastSeen;

  Map<String, dynamic> toJson() => {
        'name': name,
        'explanation': explanation,
        'level': level,
        'talks': talks,
        'days': days,
        if (firstSeen != null) 'firstSeen': firstSeen!.toIso8601String(),
        if (lastSeen != null) 'lastSeen': lastSeen!.toIso8601String(),
      };

  factory Concept.fromJson(Map<String, dynamic> j) => Concept(
        name: '${j['name']}',
        explanation: '${j['explanation']}',
        level: (j['level'] as num?)?.toInt() ?? 1,
        talks: (j['talks'] as num?)?.toInt() ?? 1,
        days: (j['days'] as num?)?.toInt() ?? 1,
        firstSeen: DateTime.tryParse('${j['firstSeen']}'),
        lastSeen: DateTime.tryParse('${j['lastSeen']}'),
      );
}

class Episode {
  Episode(this.summary, this.at);
  final String summary;
  final DateTime at;
  Map<String, dynamic> toJson() => {'summary': summary, 'at': at.toIso8601String()};
  factory Episode.fromJson(Map<String, dynamic> j) =>
      Episode('${j['summary']}', DateTime.tryParse('${j['at']}') ?? DateTime.now());
}

/// What Rika learned from one conversation, as returned by the backend.
class Reflection {
  Reflection({this.userName, this.newFacts = const [], this.concepts = const [], this.interests = const {}, this.episode = '', this.wonders = const []});

  final String? userName;
  final List<String> newFacts;
  final List<Concept> concepts;
  final Map<String, double> interests;
  final String episode;
  final List<String> wonders; // questions Rika wants to ask next time

  factory Reflection.fromJson(Map<String, dynamic> j) => Reflection(
        userName: (j['userName'] is String && (j['userName'] as String).isNotEmpty) ? j['userName'] as String : null,
        newFacts: [for (final f in (j['newFacts'] as List? ?? const [])) '$f'],
        concepts: [for (final c in (j['concepts'] as List? ?? const [])) Concept.fromJson(Map<String, dynamic>.from(c as Map))],
        interests: {
          for (final e in (j['interests'] as Map? ?? const {}).entries)
            if (e.value is num) '${e.key}': (e.value as num).toDouble()
        },
        episode: '${j['episode'] ?? ''}',
        wonders: [for (final w in (j['wonders'] as List? ?? const [])) if (w is String && w.trim().isNotEmpty) w.trim()],
      );
}

/// A thing in Rika's room, unlocked by what she has learned.
class RoomItem {
  const RoomItem(this.id, this.description);
  final String id;
  final String description; // how Rika sees it, sent to the model
}

/// Everything Rika remembers. Stored on the phone only.
class Memory {
  String? userName;
  DateTime firstMet = DateTime.now();
  final Map<String, Concept> concepts = {};
  final List<String> facts = [];
  final List<Episode> episodes = [];
  final Map<String, double> interests = {};

  /// Rika's own open questions. She opens a visit with the oldest one.
  final List<String> wonders = [];

  /// Room items she has, in the order she got them. She gets at most one
  /// new thing a day, so even a burst of interest unfolds slowly.
  final List<String> owned = [];
  DateTime? lastUnlock;

  /// The question she asked when this visit started (not saved).
  String? justAsked;

  static const maxEpisodes = 60;
  static const maxWonders = 5;
  static const maxFacts = 80;

  int daysTogether([DateTime? now]) {
    final n = now ?? DateTime.now();
    final a = DateTime(firstMet.year, firstMet.month, firstMet.day);
    final b = DateTime(n.year, n.month, n.day);
    return b.difference(a).inDays + 1;
  }

  /// Merges a reflection and returns the room items that were newly unlocked.
  List<RoomItem> apply(Reflection r, {DateTime? now}) {
    final t = now ?? DateTime.now();

    if (r.userName != null && r.userName!.trim().isNotEmpty) userName = r.userName!.trim();

    for (final f in r.newFacts) {
      final clean = f.trim();
      if (clean.isEmpty) continue;
      if (facts.any((x) => x.toLowerCase() == clean.toLowerCase())) continue;
      facts.add(clean);
    }
    if (facts.length > maxFacts) facts.removeRange(0, facts.length - maxFacts);

    for (final c in r.concepts) {
      final key = c.name.trim().toLowerCase();
      if (key.isEmpty) continue;
      final existing = concepts[key];
      if (existing == null) {
        // A brand new idea never starts above level 2.
        concepts[key] = Concept(name: key, explanation: c.explanation, level: c.level.clamp(1, 2), firstSeen: t, lastSeen: t);
      } else {
        // Understanding grows at most one level per conversation and never shrinks.
        existing.level = max(existing.level, min(c.level, existing.level + 1)).clamp(0, 5);
        if (c.explanation.trim().isNotEmpty) existing.explanation = c.explanation;
        final last = existing.lastSeen;
        if (last == null || DateTime(last.year, last.month, last.day) != DateTime(t.year, t.month, t.day)) existing.days++;
        existing.talks++;
        existing.lastSeen = t;
      }
    }

    // Interests fade a little and are boosted by what came up this time.
    for (final k in interests.keys.toList()) {
      interests[k] = interests[k]! * 0.95;
    }
    r.interests.forEach((k, v) {
      final key = k.toLowerCase();
      interests[key] = min(1.0, (interests[key] ?? 0) * 0.8 + v.clamp(0, 1) * 0.5);
    });

    for (final w in r.wonders) {
      if (wonders.any((x) => x.toLowerCase() == w.toLowerCase()) || w == justAsked) continue;
      wonders.add(w);
    }
    if (wonders.length > maxWonders) wonders.removeRange(0, wonders.length - maxWonders);
    justAsked = null; // that conversation is now remembered

    if (r.episode.trim().isNotEmpty) episodes.add(Episode(r.episode.trim(), t));
    if (episodes.length > maxEpisodes) episodes.removeRange(0, episodes.length - maxEpisodes);

    final next = _eligible(now: t).where((i) => !owned.contains(i.id)).toList();
    final last = lastUnlock;
    final sameDay = last != null && DateTime(last.year, last.month, last.day) == DateTime(t.year, t.month, t.day);
    if (next.isEmpty || sameDay) return const [];
    owned.add(next.first.id);
    lastUnlock = t;
    return [next.first];
  }

  /// Takes the oldest open question so Rika can greet with it.
  String? takeWonder() {
    if (wonders.isEmpty) return null;
    justAsked = wonders.removeAt(0);
    return justAsked;
  }

  /// The best match among [names]: a topic counts as known well enough for
  /// an item only when it has come up again and again, on different days,
  /// so the room grows from real interest, not a single mention.
  bool _earned(List<String> names, {required int level, required int talks, required int days}) {
    for (final n in names) {
      for (final c in concepts.values) {
        if ((c.name == n || c.name.contains(n)) && c.level >= level && c.talks >= talks && c.days >= days) return true;
      }
    }
    return false;
  }

  static const _computer = ['computer', 'pc', 'laptop'];
  static const _covered = [
    'computer', 'pc', 'laptop', 'pdf', 'linux', 'ramen', 'cooking', 'recipe', 'music', 'song', //
    'game', 'nintendo', 'console', 'book', 'novel', 'manga', 'reading', 'plant', 'flower', 'garden',
  ];

  /// What she has in her room right now.
  List<RoomItem> roomItems({DateTime? now}) {
    final all = {for (final i in _eligible(now: now)) i.id: i};
    return [for (final id in owned) if (all[id] != null) all[id]!];
  }

  /// Everything she has earned, whether or not it has arrived yet.
  /// The room grows from what she knows and how often you come back to it.
  List<RoomItem> _eligible({DateTime? now}) {
    final items = <RoomItem>[];
    if (_earned(_computer, level: 2, talks: 3, days: 2)) {
      items.add(const RoomItem('magazine_pc', 'a colourful computer magazine you study from'));
    }
    if (_earned(_computer, level: 3, talks: 6, days: 3)) {
      items.add(const RoomItem('crt_pc', 'your very own old beige computer that hums, which you are so proud of'));
    }
    if (_earned(_computer, level: 5, talks: 12, days: 7)) {
      items.add(const RoomItem('modern_pc', 'your computer, all grown up into a modern one with a glowing screen'));
    }
    if (_earned(['pdf'], level: 2, talks: 3, days: 2)) {
      items.add(const RoomItem('sticky_pdf', "a note pinned up: 'PDF = paper that lives inside the phone!'"));
    }
    if (_earned(['linux'], level: 2, talks: 4, days: 2)) {
      items.add(const RoomItem('penguin', 'a soft penguin plushie, named after Linux'));
    }
    if (_earned(['ramen', 'cooking', 'recipe'], level: 2, talks: 4, days: 2)) {
      items.add(const RoomItem('cookbook', 'a cookbook open to a ramen page'));
    }
    if (_earned(['music', 'song'], level: 2, talks: 4, days: 2)) {
      items.add(const RoomItem('cassette', 'a cassette tape for listening to music together'));
    }
    if (_earned(['game', 'nintendo', 'console'], level: 2, talks: 4, days: 2)) {
      items.add(const RoomItem('games', 'a little red handheld game you are learning to play'));
    }
    if (_earned(['book', 'novel', 'manga', 'reading'], level: 2, talks: 4, days: 2)) {
      items.add(const RoomItem('books', 'a growing stack of books, like the ones the user reads'));
    }
    if (_earned(['plant', 'flower', 'garden'], level: 2, talks: 4, days: 2)) {
      items.add(const RoomItem('plant', 'a small potted plant you water every morning'));
    }
    if (daysTogether(now) >= 30) items.add(const RoomItem('lights', 'warm fairy lights you put up after a month together'));

    final notes = concepts.values
        .where((c) => c.level >= 2 && c.talks >= 3 && c.days >= 2 && !_covered.any((k) => c.name.contains(k)))
        .toList()
      ..sort((a, b) => a.name.compareTo(b.name));
    for (final c in notes.take(5)) {
      items.add(RoomItem('note_${c.name}', "a note pinned up that you wrote about '${c.name}'"));
    }
    return items;
  }

  /// What Rika says when an item appears, in her own voice.
  static String announce(RoomItem item) => switch (item.id) {
        'magazine_pc' => 'Nipah~! Look, I got a computer magazine! Now I can study computers like you do!',
        'crt_pc' => 'Nipaaa~! I have a computer too now! It hums a little... is that normal?',
        'modern_pc' => 'Mii~! My computer grew up! It glows just like yours now!',
        'sticky_pdf' => 'I wrote a note so I won\'t forget: a PDF is paper that lives in the phone!',
        'penguin' => 'Look, look! A penguin friend! I named him after your Linux~',
        'cookbook' => 'I found a cookbook with ramen in it! Will you teach me to cook someday?',
        'games' => 'Nipah~! I have a game too now! The little man keeps falling in holes... mii.',
        'books' => 'Look! I started my own stack of books, just like you!',
        'plant' => 'I got a little plant! I\'ll water it every morning, so it grows like us~',
        'cassette' => 'I got a cassette tape! Let\'s listen to music together, nipah~',
        'lights' => 'We\'ve been together a whole month... so I put up little lights. ♡',
        _ => 'I wrote a note about ${item.id.replaceFirst('note_', '')} and pinned it up. I\'m getting smarter, desu!',
      };

  Map<String, dynamic> toPromptJson() => {
        if (userName != null) 'userName': userName,
        'concepts': [for (final c in concepts.values) {'name': c.name, 'explanation': c.explanation, 'level': c.level}],
        'facts': facts,
        'episodes': [for (final e in episodes.reversed.take(8).toList().reversed) {'summary': e.summary}],
        'interests': interests,
        'roomItems': [for (final i in roomItems()) i.description],
        'daysTogether': daysTogether(),
        'wonders': wonders,
        if (justAsked != null) 'justAsked': justAsked,
      };

  Map<String, dynamic> toJson() => {
        'userName': userName,
        'firstMet': firstMet.toIso8601String(),
        'concepts': [for (final c in concepts.values) c.toJson()],
        'facts': facts,
        'episodes': [for (final e in episodes) e.toJson()],
        'interests': interests,
        'wonders': wonders,
        'owned': owned,
        if (lastUnlock != null) 'lastUnlock': lastUnlock!.toIso8601String(),
      };

  static Memory fromJson(Map<String, dynamic> j) {
    final m = Memory();
    m.userName = j['userName'] as String?;
    m.firstMet = DateTime.tryParse('${j['firstMet']}') ?? DateTime.now();
    for (final c in (j['concepts'] as List? ?? const [])) {
      final concept = Concept.fromJson(Map<String, dynamic>.from(c as Map));
      m.concepts[concept.name] = concept;
    }
    m.facts.addAll([for (final f in (j['facts'] as List? ?? const [])) '$f']);
    m.episodes.addAll([for (final e in (j['episodes'] as List? ?? const [])) Episode.fromJson(Map<String, dynamic>.from(e as Map))]);
    (j['interests'] as Map? ?? const {}).forEach((k, v) {
      if (v is num) m.interests['$k'] = v.toDouble();
    });
    m.owned.addAll([for (final o in (j['owned'] as List? ?? const [])) if (o is String) o]);
    m.lastUnlock = DateTime.tryParse('${j['lastUnlock']}');
    m.wonders.addAll([for (final w in (j['wonders'] as List? ?? const [])) if (w is String) w]);
    return m;
  }
}

/// Saves memory as JSON on the device.
class MemoryStore {
  static const _key = 'nipa.memory.v1';

  Future<Memory> load() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_key);
    if (raw == null) return Memory();
    try {
      return Memory.fromJson(jsonDecode(raw) as Map<String, dynamic>);
    } catch (_) {
      return Memory();
    }
  }

  Future<void> save(Memory m) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_key, jsonEncode(m.toJson()));
  }
}
