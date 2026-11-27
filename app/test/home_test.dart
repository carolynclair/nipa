import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nipa/api.dart';
import 'package:nipa/home.dart';
import 'package:nipa/memory.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  testWidgets('home screen greets, chats in demo mode and remembers', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final store = MemoryStore();
    await tester.pumpWidget(MaterialApp(home: HomeScreen(api: RikaApi(), store: store, use3D: false)));
    await tester.pump(const Duration(milliseconds: 100));
    expect(find.textContaining("I'm Rika"), findsOneWidget);

    await tester.enterText(find.byType(TextField), 'Rika, can you find a PDF on my phone?');
    await tester.testTextInput.receiveAction(TextInputAction.send);
    await tester.pump(const Duration(milliseconds: 100));
    expect(find.textContaining('pee-dee-eff'), findsOneWidget);

    // Three more messages trigger reflection into memory.
    for (final msg in ['It is a document', 'Like paper', 'Inside the computer']) {
      await tester.enterText(find.byType(TextField), msg);
      await tester.testTextInput.receiveAction(TextInputAction.send);
      await tester.pump(const Duration(milliseconds: 100));
    }
    await tester.pump(const Duration(seconds: 1));
    final saved = await store.load();
    expect(saved.concepts.keys, containsAll(['pdf', 'computer']));

    // Her notebook shows what she learned and what she still wonders about.
    await tester.tap(find.byTooltip("Rika's notebook"));
    for (var i = 0; i < 10; i++) {
      await tester.pump(const Duration(milliseconds: 100)); // Rika's breathing never settles
    }
    expect(find.text("Rika's notebook ♡"), findsOneWidget);
    expect(find.text('pdf'), findsOneWidget);
    expect(find.textContaining('Can a PDF hold pictures'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 10));
  });
}
