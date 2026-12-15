import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:nipa/api.dart';
import 'package:nipa/home.dart';
import 'package:nipa/memory.dart';
import 'package:nipa/server_settings.dart';
import 'package:nipa/settings.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// A fake PC server that can be switched off, like the real one.
class FakePc {
  bool on = true;
  String token = 'secret-token-123456';
  final requests = <http.Request>[];

  late final client = MockClient((req) async {
    requests.add(req);
    if (!on) throw http.ClientException('Connection refused');
    final ok = req.headers['x-app-token'] == token;
    switch (req.url.path) {
      case '/health':
        return http.Response(jsonEncode({'ok': true, 'ready': true, 'provider': 'ollama', 'model': 'gemma3:12b'}), 200);
      case '/ping':
        return ok ? http.Response('{"ok":true}', 200) : http.Response('{"error":"unauthorized"}', 401);
      case '/chat':
        if (!ok) return http.Response('{"error":"unauthorized"}', 401);
        return http.Response(jsonEncode({'reply': 'Mii~? What is a computer?', 'face': 'curious', 'activity': 'tilting her head'}), 200);
      case '/reflect':
        return http.Response(jsonEncode({'concepts': [], 'newFacts': [], 'interests': {}, 'episode': '', 'wonders': []}), 200);
    }
    return http.Response('{"error":"not found"}', 404);
  });

  RikaApi api() => RikaApi(client: client, settings: ServerSettings(url: 'https://pc.tail.ts.net', token: token));
}

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  group('pairing codes', () {
    test('a QR pairing code gives the address and token', () {
      final s = ServerSettings.parsePairing('nipa://pair?url=https%3A%2F%2Fmy-pc.tail.ts.net%2F&token=abc123');
      expect(s!.url, 'https://my-pc.tail.ts.net');
      expect(s.token, 'abc123');
    });

    test('anything else is not a pairing code', () {
      expect(ServerSettings.parsePairing('https://example.com'), isNull);
      expect(ServerSettings.parsePairing('nipa://pair?url=x'), isNull);
      expect(ServerSettings.parsePairing(''), isNull);
    });

    test('typed addresses get https and lose the trailing slash', () {
      expect(ServerSettings.normalizeUrl(' my-pc.tail.ts.net/ '), 'https://my-pc.tail.ts.net');
      expect(ServerSettings.normalizeUrl('http://100.64.0.1:8787'), 'http://100.64.0.1:8787');
      expect(ServerSettings.normalizeUrl(''), '');
    });

    test('settings are saved on the phone', () async {
      await ServerSettings(url: 'https://a.ts.net', token: 't').save();
      final s = await ServerSettings.load();
      expect(s.url, 'https://a.ts.net');
      expect(s.token, 't');
    });
  });

  group('api', () {
    test('a PC that is off means asleep, not an error', () async {
      final pc = FakePc()..on = false;
      final api = pc.api();
      expect((await api.health()).awake, isFalse);
      expect(() => api.chat(Memory(), [], 'hi'), throwsA(isA<RikaAsleep>()));
    });

    test('a 503 from the server (Ollama off) means asleep', () async {
      final api = RikaApi(
        client: MockClient((_) async => http.Response('{"error":"asleep"}', 503)),
        settings: ServerSettings(url: 'https://pc', token: 't'),
      );
      expect(() => api.chat(Memory(), [], 'hi'), throwsA(isA<RikaAsleep>()));
    });

    test('health reports not ready when the model is not pulled', () async {
      final api = RikaApi(
        client: MockClient((_) async => http.Response('{"ok":true,"ready":false,"detail":"model not pulled yet"}', 200)),
        settings: ServerSettings(url: 'https://pc', token: 't'),
      );
      final h = await api.health();
      expect(h.awake, isFalse);
      expect(h.detail, contains('not pulled'));
    });

    test('the connection test catches a wrong token', () async {
      final pc = FakePc();
      final api = pc.api()..settings.token = 'wrong-token';
      expect(await api.testConnection(), contains('token is wrong'));
      api.settings.token = pc.token;
      expect(await api.testConnection(), isNull);
    });

    test('replies get a minute, memories two', () {
      expect(RikaApi.chatTimeout, const Duration(seconds: 60));
      expect(RikaApi.reflectTimeout.inSeconds, greaterThanOrEqualTo(60));
    });
  });

  testWidgets('Rika sleeps while the PC is off and wakes up when it comes back', (tester) async {
    final pc = FakePc()..on = false;
    await tester.pumpWidget(MaterialApp(home: HomeScreen(api: pc.api(), store: MemoryStore())));
    await tester.pump(const Duration(milliseconds: 100));
    expect(find.textContaining('She wakes up when your PC is on'), findsOneWidget);
    expect(find.byKey(const Key('rika-zzz')), findsOneWidget);
    expect(find.text('asleep · PC is off'), findsOneWidget);

    // Can't send while she sleeps.
    await tester.enterText(find.byType(TextField), 'hello?');
    await tester.testTextInput.receiveAction(TextInputAction.send);
    await tester.pump(const Duration(milliseconds: 100));
    expect(pc.requests.where((r) => r.url.path == '/chat'), isEmpty);

    // The PC turns on; the next check wakes her and she greets you.
    pc.on = true;
    await tester.pump(HomeScreen.wakeCheckEvery);
    await tester.pump(const Duration(milliseconds: 100));
    expect(find.byKey(const Key('rika-zzz')), findsNothing);
    expect(find.textContaining("I'm Rika"), findsOneWidget);
    expect(find.text('hello?'), findsOneWidget); // still in the box, ready to send

    await tester.showKeyboard(find.byType(TextField));
    await tester.testTextInput.receiveAction(TextInputAction.send);
    await tester.pump(const Duration(milliseconds: 100));
    expect(find.textContaining('What is a computer?'), findsOneWidget);

    // The PC goes off mid-conversation: she falls asleep and your message is kept.
    pc.on = false;
    await tester.enterText(find.byType(TextField), 'a computer is a thinking machine');
    await tester.testTextInput.receiveAction(TextInputAction.send);
    await tester.pump(const Duration(milliseconds: 100));
    expect(find.byKey(const Key('rika-zzz')), findsOneWidget);
    expect(find.text('a computer is a thinking machine'), findsWidgets);

    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 10));
  });

  testWidgets('scanning the PC QR code fills in and tests the connection', (tester) async {
    final pc = FakePc();
    final api = RikaApi(client: pc.client);
    final code = 'nipa://pair?url=${Uri.encodeComponent('https://pc.tail.ts.net')}&token=${pc.token}';
    await tester.pumpWidget(MaterialApp(home: SettingsScreen(api: api, scanner: (_) async => code)));
    await tester.tap(find.byKey(const Key('scan')));
    await tester.pumpAndSettle();
    expect(api.settings.url, 'https://pc.tail.ts.net');
    expect(api.settings.token, pc.token);
    expect(find.textContaining('Connected!'), findsOneWidget);
    expect((await ServerSettings.load()).token, pc.token);
  });

  testWidgets('a wrong token typed by hand is reported', (tester) async {
    final pc = FakePc();
    final api = RikaApi(client: pc.client);
    await tester.pumpWidget(MaterialApp(home: SettingsScreen(api: api)));
    await tester.enterText(find.byKey(const Key('url')), 'pc.tail.ts.net');
    await tester.enterText(find.byKey(const Key('token')), 'nope');
    await tester.tap(find.byKey(const Key('save')));
    await tester.pumpAndSettle();
    expect(api.settings.url, 'https://pc.tail.ts.net');
    expect(find.textContaining('token is wrong'), findsOneWidget);
  });
}
