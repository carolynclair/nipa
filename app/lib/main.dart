import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'api.dart';
import 'home.dart';
import 'memory.dart';
import 'server_settings.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final settings = await ServerSettings.load();
  SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
  SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
  runApp(NipaApp(settings: settings));
}

class NipaApp extends StatelessWidget {
  const NipaApp({super.key, required this.settings});
  final ServerSettings settings;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Nipa',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(colorSchemeSeed: const Color(0xFF7B5FD6), useMaterial3: true),
      home: HomeScreen(api: RikaApi(settings: settings), store: MemoryStore()),
    );
  }
}
