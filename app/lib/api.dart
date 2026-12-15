import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import 'memory.dart';
import 'server_settings.dart';

enum Face { calm, happy, curious, surprised }

Face faceFromName(String? s) => Face.values.firstWhere((f) => f.name == s, orElse: () => Face.calm);

class Turn {
  Turn(this.fromUser, this.text);
  final bool fromUser;
  final String text;
  Map<String, String> toJson() => {'role': fromUser ? 'user' : 'assistant', 'content': text};
}

class RikaReply {
  RikaReply(this.text, this.face, this.activity);
  final String text;
  final Face face;
  final String activity;
}

/// The server didn't answer (PC off, Ollama off, no network): Rika is asleep.
class RikaAsleep implements Exception {
  RikaAsleep([this.detail = '']);
  final String detail;
  @override
  String toString() => 'Rika is asleep${detail.isEmpty ? '' : ': $detail'}';
}

/// The server answered but refused the token.
class RikaUnauthorized implements Exception {
  @override
  String toString() => 'The server refused the app token';
}

class Health {
  Health(this.awake, {this.detail = '', this.model = ''});
  final bool awake;
  final String detail;
  final String model;
}

class RikaApi {
  RikaApi({http.Client? client, ServerSettings? settings})
      : _http = client ?? http.Client(),
        settings = settings ?? ServerSettings();
  final http.Client _http;

  /// Changed by the settings screen; takes effect on the next request.
  ServerSettings settings;

  /// A home GPU is slower than the cloud, so give replies time.
  static const chatTimeout = Duration(seconds: 60);
  static const reflectTimeout = Duration(seconds: 120);
  static const healthTimeout = Duration(seconds: 6);

  bool get isDemo => settings.isEmpty;

  Uri _uri(String path) => Uri.parse('${settings.url}$path');

  Future<Map<String, dynamic>> _post(String path, Map<String, dynamic> body, {Duration timeout = chatTimeout}) async {
    final http.Response res;
    try {
      res = await _http
          .post(
            _uri(path),
            headers: {'content-type': 'application/json', 'x-app-token': settings.token},
            body: jsonEncode(body),
          )
          .timeout(timeout);
    } on TimeoutException {
      throw RikaAsleep('no answer in ${timeout.inSeconds}s');
    } catch (e) {
      throw RikaAsleep('$e');
    }
    if (res.statusCode == 401) throw RikaUnauthorized();
    if (res.statusCode == 503) throw RikaAsleep('the model is off');
    if (res.statusCode != 200) throw Exception('backend ${res.statusCode}');
    return jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
  }

  /// Is Rika awake? Never throws. The cloud Worker counts as always awake.
  Future<Health> health() async {
    if (isDemo) return Health(true);
    try {
      final res = await _http.get(_uri('/health')).timeout(healthTimeout);
      if (res.statusCode != 200) return Health(false, detail: 'server answered ${res.statusCode}');
      final j = jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
      final ready = j['ready'] != false; // older servers don't send it
      return Health(ready, detail: '${j['detail'] ?? ''}', model: '${j['model'] ?? ''}');
    } catch (_) {
      return Health(false, detail: "can't reach the server");
    }
  }

  /// Checks the address and token together, for the settings screen.
  /// Returns null when everything works, or a short reason when it doesn't.
  Future<String?> testConnection() async {
    if (isDemo) return 'No server address yet.';
    final h = await health();
    if (h.detail == "can't reach the server" || h.detail.startsWith('server answered')) {
      return "Can't reach the server. Is the PC on, and Tailscale connected on both devices?";
    }
    try {
      await _post('/ping', {}, timeout: healthTimeout);
    } on RikaUnauthorized {
      return 'The server is there, but the token is wrong.';
    } on RikaAsleep {
      return "Can't reach the server. Is the PC on, and Tailscale connected on both devices?";
    } catch (_) {
      // An older server without /ping: the health check above is enough.
    }
    if (!h.awake) return 'Connected, but Rika is asleep: ${h.detail}';
    return null;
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
    return RikaReply('${j['reply'] ?? 'Mii~?'}', faceFromName(j['face'] as String?), '${j['activity'] ?? ''}');
  }

  Future<Reflection> reflect(Memory memory, List<Turn> transcript) async {
    if (isDemo) return _demoReflection(transcript);
    final j = await _post('/reflect', {
      'memory': memory.toPromptJson(),
      'transcript': [for (final t in transcript) t.toJson()],
    }, timeout: reflectTimeout);
    return Reflection.fromJson(j);
  }

  // ---- Demo mode: lets the app run before the backend is deployed. ----

  RikaReply _demoReply(String message) {
    final m = message.toLowerCase();
    if (m.contains('pdf')) {
      return RikaReply('Mii~? A pee-dee-eff? Is it something you eat? Teach me, teach me!', Face.curious, 'tilting her head');
    }
    if (m.contains('hello') || m.contains('hi ') || m == 'hi' || m.contains('home')) {
      return RikaReply('Welcome back! Nipah~!', Face.happy, 'waving at you');
    }
    if (m.contains('?')) {
      return RikaReply('Hmm... I don\'t know that one yet. Can you explain it to me?', Face.curious, 'thinking hard');
    }
    return RikaReply('Mii~ I see! I\'ll remember that.', Face.calm, 'listening to you');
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
