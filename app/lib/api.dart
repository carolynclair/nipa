import 'dart:convert';

import 'package:http/http.dart' as http;

import 'memory.dart';

/// Backend address and app token, passed at build time:
///   flutter run --dart-define=NIPA_URL=https://nipa-backend.YOUR-NAME.workers.dev --dart-define=NIPA_TOKEN=...
/// With no URL the app runs in demo mode with canned replies.
const backendUrl = String.fromEnvironment('NIPA_URL');
const backendToken = String.fromEnvironment('NIPA_TOKEN');

enum Face { calm, happy, curious, surprised, sad, pouty, shy, sleepy }

Face faceFromName(String? s) => Face.values.firstWhere((f) => f.name == s, orElse: () => Face.calm);

class Turn {
  Turn(this.fromUser, this.text);
  final bool fromUser;
  final String text;
  Map<String, String> toJson() => {'role': fromUser ? 'user' : 'assistant', 'content': text};
}

/// Short body motions 3D Rika can make alongside a reply.
const gestures = {'none', 'nod', 'tilt', 'shake', 'bounce', 'flinch', 'wave'};

class RikaReply {
  RikaReply(this.text, this.face, this.activity, {this.gesture = 'none'});
  final String text;
  final Face face;
  final String activity;
  final String gesture;
}

class RikaApi {
  RikaApi({http.Client? client}) : _http = client ?? http.Client();
  final http.Client _http;

  bool get isDemo => backendUrl.isEmpty;

  Future<Map<String, dynamic>> _post(String path, Map<String, dynamic> body) async {
    final res = await _http
        .post(
          Uri.parse('$backendUrl$path'),
          headers: {'content-type': 'application/json', 'x-app-token': backendToken},
          body: jsonEncode(body),
        )
        .timeout(const Duration(seconds: 90));
    if (res.statusCode != 200) throw Exception('backend ${res.statusCode}');
    return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
  }

  Future<RikaReply> chat(Memory memory, List<Turn> history, String message) async {
    if (isDemo) return _demoReply(message);
    final now = DateTime.now();
    final j = await _post('/chat', {
      'memory': memory.toPromptJson(),
      'history': [for (final t in history) t.toJson()],
      'message': message,
      'localTime': '${now.hour.toString().padLeft(2, '0')}:${now.minute.toString().padLeft(2, '0')}',
    });
    final g = '${j['gesture'] ?? 'none'}';
    return RikaReply('${j['reply'] ?? 'Mii~?'}', faceFromName(j['face'] as String?), '${j['activity'] ?? ''}',
        gesture: gestures.contains(g) ? g : 'none');
  }

  bool _voiceOff = false; // the backend said no voice is set up; stop asking

  /// Rika's line as spoken audio (base64 MP3), or null when there's no voice.
  Future<String?> speech(String text) async {
    if (isDemo || _voiceOff) return null;
    try {
      final res = await _http
          .post(
            Uri.parse('$backendUrl/tts'),
            headers: {'content-type': 'application/json', 'x-app-token': backendToken},
            body: jsonEncode({'text': text}),
          )
          .timeout(const Duration(seconds: 12));
      if (res.statusCode == 501) _voiceOff = true;
      if (res.statusCode != 200) return null;
      return base64Encode(res.bodyBytes);
    } catch (_) {
      return null;
    }
  }

  Future<Reflection> reflect(Memory memory, List<Turn> transcript) async {
    if (isDemo) return _demoReflection(transcript);
    final j = await _post('/reflect', {
      'memory': memory.toPromptJson(),
      'transcript': [for (final t in transcript) t.toJson()],
    });
    return Reflection.fromJson(j);
  }

  // ---- Demo mode: lets the app run before the backend is deployed. ----

  RikaReply _demoReply(String message) {
    final m = message.toLowerCase();
    if (m.contains('pdf')) {
      return RikaReply('Mii~? A pee-dee-eff? Is it something you eat? Teach me, teach me!', Face.curious, 'tilting her head');
    }
    if (m.contains('hello') || m.contains('hi ') || m == 'hi' || m.contains('home')) {
      return RikaReply('Welcome back! Nipah~!', Face.happy, 'waving at you', gesture: 'wave');
    }
    if (m.contains('?')) {
      return RikaReply('Hmm... I don\'t know that one yet. Can you explain it to me?', Face.curious, 'thinking hard');
    }
    if (m.contains('sad') || m.contains('tired') || m.contains('bad day')) {
      return RikaReply('Mii... come here. Rika will pat your head, so it\'s okay now.', Face.sad, 'sitting close to you');
    }
    if (m.contains('cute') || m.contains('love')) {
      return RikaReply('Eh?! S-saying that so suddenly... mii~', Face.shy, 'hiding her smile');
    }
    return RikaReply('Mii~ I see! I\'ll remember that.', Face.calm, 'listening to you', gesture: 'nod');
  }

  Reflection _demoReflection(List<Turn> transcript) {
    final text = transcript.where((t) => t.fromUser).map((t) => t.text.toLowerCase()).join(' ');
    return Reflection(
      concepts: [
        if (text.contains('pdf')) Concept(name: 'pdf', explanation: 'a kind of paper that lives inside the phone', level: 2),
        if (text.contains('computer')) Concept(name: 'computer', explanation: 'a thinking box with a glowing window', level: 1),
      ],
      interests: {if (text.contains('computer') || text.contains('pdf')) 'computers': 0.7},
      episode: text.isEmpty ? '' : 'We talked for a while today. Nipah~!',
      wonders: [if (text.contains('pdf')) 'Can a PDF hold pictures too, or only words?'],
    );
  }
}
