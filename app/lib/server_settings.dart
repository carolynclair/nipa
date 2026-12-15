import 'package:shared_preferences/shared_preferences.dart';

/// Where Rika's server is (your PC over Tailscale, or the cloud Worker) and
/// the token it expects. Saved on the phone; set from the settings screen by
/// pasting or scanning the QR code the PC server shows (`npm run pair`).
///
/// Build-time values still work as a starting point:
///   flutter run --dart-define=NIPA_URL=... --dart-define=NIPA_TOKEN=...
class ServerSettings {
  ServerSettings({this.url = '', this.token = ''});

  String url;
  String token;

  bool get isEmpty => url.isEmpty;

  static const _urlKey = 'nipa.server.url';
  static const _tokenKey = 'nipa.server.token';

  static Future<ServerSettings> load() async {
    final p = await SharedPreferences.getInstance();
    return ServerSettings(
      url: p.getString(_urlKey) ?? const String.fromEnvironment('NIPA_URL'),
      token: p.getString(_tokenKey) ?? const String.fromEnvironment('NIPA_TOKEN'),
    );
  }

  Future<void> save() async {
    final p = await SharedPreferences.getInstance();
    await p.setString(_urlKey, url);
    await p.setString(_tokenKey, token);
  }

  /// Tidies a typed or pasted address: adds https:// and drops a trailing slash.
  static String normalizeUrl(String raw) {
    var u = raw.trim();
    if (u.isEmpty) return '';
    if (!u.contains('://')) u = 'https://$u';
    while (u.endsWith('/')) {
      u = u.substring(0, u.length - 1);
    }
    return u;
  }

  /// Reads a pairing code from the PC server's QR code:
  ///   nipa://pair?url=https%3A%2F%2Fmy-pc.tailnet.ts.net&token=abc...
  /// Returns null if it isn't one.
  static ServerSettings? parsePairing(String raw) {
    final uri = Uri.tryParse(raw.trim());
    if (uri == null || uri.scheme != 'nipa' || uri.host != 'pair') return null;
    final url = normalizeUrl(uri.queryParameters['url'] ?? '');
    final token = (uri.queryParameters['token'] ?? '').trim();
    if (url.isEmpty || token.isEmpty) return null;
    return ServerSettings(url: url, token: token);
  }
}
