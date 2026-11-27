import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

import 'room.dart';

/// Serves the bundled 3D viewer (assets/viewer) and rooms (assets/rooms) on
/// localhost. The page uses ES modules, which WebView will not load from
/// file:// URLs, so a tiny loopback server is the simplest reliable route.
class AssetServer {
  AssetServer._(this._server);
  final HttpServer _server;
  static AssetServer? _instance;

  int get port => _server.port;

  static Future<AssetServer> start() async {
    if (_instance != null) return _instance!;
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    final s = AssetServer._(server);
    server.listen(s._handle);
    return _instance = s;
  }

  static const _types = {
    'html': 'text/html; charset=utf-8',
    'js': 'text/javascript; charset=utf-8',
    'json': 'application/json',
    'jpg': 'image/jpeg',
    'png': 'image/png',
    'vrm': 'application/octet-stream',
  };

  Future<void> _handle(HttpRequest req) async {
    final path = Uri.decodeComponent(req.uri.path);
    final res = req.response;
    if (path.contains('..')) {
      res.statusCode = HttpStatus.forbidden;
      return res.close();
    }
    try {
      final data = await rootBundle.load('assets$path');
      res.headers.contentType = ContentType.parse(_types[path.split('.').last] ?? 'application/octet-stream');
      res.add(data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes));
    } catch (_) {
      res.statusCode = HttpStatus.notFound;
    }
    await res.close();
  }
}

/// Rika's own VRoid model, if one has been added to assets/viewer/models.
/// Without one she is her drawn 2D art, brought to life by the viewer's rig.
Future<String?> modelPath() async {
  try {
    await rootBundle.load('assets/viewer/models/rika.vrm');
    return 'models/rika.vrm';
  } catch (_) {
    return null;
  }
}

/// What the home screen tells 3D Rika to do. Calls made before the page is
/// ready are queued and sent once it is.
class RikaStage {
  WebViewController? _web;
  bool _ready = false;
  final List<String> _queue = [];

  void _attach(WebViewController web) => _web = web;

  void _markReady() {
    _ready = true;
    for (final js in _queue) {
      _web?.runJavaScript(js);
    }
    _queue.clear();
  }

  void _run(String js) {
    if (_ready && _web != null) {
      _web!.runJavaScript(js);
    } else {
      _queue.add(js);
    }
  }

  void say(String text, String face, {String gesture = 'none', String? audio}) =>
      _run('nipa.say(${jsonEncode(text)}, ${jsonEncode(face)}, ${jsonEncode(gesture)}, ${jsonEncode(audio)})');
  void face(String face) => _run('nipa.face(${jsonEncode(face)})');
  void gesture(String g) => _run('nipa.gesture(${jsonEncode(g)})');
  void phase(DayPhase p) => _run('nipa.phase(${jsonEncode(p.name)})');
  void thinking() => _run('nipa.thinking(true)');
  void typing() => _run('nipa.typing()');
}

/// Full-screen 3D Rika in her room. Falls back via [onFailed] when the
/// device can't run it (no WebGL, or the page never reports ready).
class Rika3DView extends StatefulWidget {
  const Rika3DView({super.key, required this.stage, required this.phase, this.onTouch, this.onFailed});

  final RikaStage stage;
  final DayPhase phase;
  final void Function(String part)? onTouch;
  final VoidCallback? onFailed;

  @override
  State<Rika3DView> createState() => _Rika3DViewState();
}

class _Rika3DViewState extends State<Rika3DView> {
  WebViewController? _web;
  Timer? _watchdog;

  @override
  void initState() {
    super.initState();
    _start();
  }

  Future<void> _start() async {
    try {
      final server = await AssetServer.start();
      final model = await modelPath();
      final web = WebViewController()
        ..setJavaScriptMode(JavaScriptMode.unrestricted)
        ..setBackgroundColor(const Color(0xFF120D1E))
        ..addJavaScriptChannel('Nipa', onMessageReceived: (m) => _onMessage(m.message));
      // Room sounds (cicadas, crickets) start without waiting for a tap.
      final platform = web.platform;
      if (platform is AndroidWebViewController) await platform.setMediaPlaybackRequiresUserGesture(false);
      final url = 'http://127.0.0.1:${server.port}/viewer/index.html?embed=1&phase=${widget.phase.name}${model == null ? '' : '&model=$model'}';
      await web.loadRequest(Uri.parse(url));
      widget.stage._attach(web);
      if (!mounted) return;
      setState(() => _web = web);
      // A 10 MB model on a slow phone takes a while; give it time.
      _watchdog = Timer(const Duration(seconds: 45), () => widget.onFailed?.call());
    } catch (e) {
      debugPrint('3D Rika failed to start: $e');
      widget.onFailed?.call();
    }
  }

  void _onMessage(String raw) {
    final Map<String, dynamic> m;
    try {
      m = jsonDecode(raw) as Map<String, dynamic>;
    } catch (_) {
      return;
    }
    switch (m['type']) {
      case 'ready':
        _watchdog?.cancel();
        widget.stage._markReady();
        widget.stage._run('nipa.sound(true)');
      case 'touch':
        HapticFeedback.lightImpact();
        widget.onTouch?.call('${m['part']}');
    }
  }

  @override
  void didUpdateWidget(Rika3DView old) {
    super.didUpdateWidget(old);
    if (old.phase != widget.phase) widget.stage.phase(widget.phase);
  }

  @override
  void dispose() {
    _watchdog?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final web = _web;
    if (web == null) return const ColoredBox(color: Color(0xFF120D1E));
    return WebViewWidget(controller: web);
  }
}
