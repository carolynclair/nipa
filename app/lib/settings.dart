import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import 'api.dart';
import 'server_settings.dart';

/// Connect the app to Rika's server: scan the QR code that `npm run pair`
/// shows on the PC, or paste the address and token by hand.
/// Pops with true when the settings changed.
class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key, required this.api, this.scanner});
  final RikaApi api;

  /// Opens the QR scanner and returns what it read. Swappable for tests.
  final Future<String?> Function(BuildContext context)? scanner;

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  late final _url = TextEditingController(text: widget.api.settings.url);
  late final _token = TextEditingController(text: widget.api.settings.token);
  bool _testing = false;
  bool _showToken = false;
  String? _result; // last connection test result
  bool _ok = false;

  @override
  void dispose() {
    _url.dispose();
    _token.dispose();
    super.dispose();
  }

  /// A pasted or scanned pairing code fills both fields at once.
  bool _tryPairing(String raw) {
    final p = ServerSettings.parsePairing(raw);
    if (p == null) return false;
    setState(() {
      _url.text = p.url;
      _token.text = p.token;
      _result = null;
    });
    return true;
  }

  Future<void> _scan() async {
    final read = await (widget.scanner ?? _openScanner)(context);
    if (!mounted || read == null) return;
    if (_tryPairing(read)) {
      await _save();
    } else {
      setState(() {
        _ok = false;
        _result = "That QR code isn't from Rika's server. On the PC, run: npm run pair";
      });
    }
  }

  Future<String?> _openScanner(BuildContext context) =>
      Navigator.of(context).push<String>(MaterialPageRoute(builder: (_) => const _ScanPage()));

  Future<void> _paste() async {
    final data = await Clipboard.getData(Clipboard.kTextPlain);
    final text = data?.text ?? '';
    if (!_tryPairing(text) && text.trim().isNotEmpty) setState(() => _url.text = text.trim());
  }

  /// Saves and tests. Returns to the room when it works.
  Future<void> _save() async {
    final s = widget.api.settings
      ..url = ServerSettings.normalizeUrl(_url.text)
      ..token = _token.text.trim();
    _url.text = s.url;
    await s.save();
    if (s.isEmpty) {
      if (mounted) Navigator.of(context).pop(true);
      return;
    }
    setState(() {
      _testing = true;
      _result = null;
    });
    final problem = await widget.api.testConnection();
    if (!mounted) return;
    setState(() {
      _testing = false;
      _ok = problem == null;
      _result = problem ?? 'Connected! Rika is awake. Nipah~!';
    });
  }

  Future<void> _useDemo() async {
    final s = widget.api.settings
      ..url = ''
      ..token = '';
    await s.save();
    if (mounted) Navigator.of(context).pop(true);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text("Rika's server"),
        leading: BackButton(onPressed: () => Navigator.of(context).pop(true)),
      ),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          const Text(
            "Rika's mind lives on your PC. On the PC, run npm run pair in the backend folder, then scan the code it shows.",
            style: TextStyle(fontSize: 15),
          ),
          const SizedBox(height: 16),
          FilledButton.icon(
            key: const Key('scan'),
            onPressed: _testing ? null : _scan,
            icon: const Icon(Icons.qr_code_scanner),
            label: const Text('Scan QR code'),
          ),
          const SizedBox(height: 28),
          const Text('Or enter it by hand', style: TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          TextField(
            key: const Key('url'),
            controller: _url,
            keyboardType: TextInputType.url,
            autocorrect: false,
            decoration: InputDecoration(
              labelText: 'Server address',
              hintText: 'https://my-pc.tailnet-name.ts.net',
              border: const OutlineInputBorder(),
              suffixIcon: IconButton(icon: const Icon(Icons.content_paste), tooltip: 'Paste', onPressed: _paste),
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            key: const Key('token'),
            controller: _token,
            obscureText: !_showToken,
            autocorrect: false,
            enableSuggestions: false,
            decoration: InputDecoration(
              labelText: 'App token',
              border: const OutlineInputBorder(),
              suffixIcon: IconButton(
                icon: Icon(_showToken ? Icons.visibility_off : Icons.visibility),
                onPressed: () => setState(() => _showToken = !_showToken),
              ),
            ),
          ),
          const SizedBox(height: 16),
          FilledButton.tonal(
            key: const Key('save'),
            onPressed: _testing ? null : _save,
            child: _testing
                ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                : const Text('Save and test'),
          ),
          if (_result != null) ...[
            const SizedBox(height: 16),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(_ok ? Icons.check_circle : Icons.error_outline, color: _ok ? Colors.green : Colors.orange),
                const SizedBox(width: 8),
                Expanded(child: Text(_result!, key: const Key('result'))),
              ],
            ),
          ],
          const SizedBox(height: 32),
          TextButton(onPressed: _useDemo, child: const Text('Use demo mode instead (canned replies, no server)')),
        ],
      ),
    );
  }
}

class _ScanPage extends StatefulWidget {
  const _ScanPage();

  @override
  State<_ScanPage> createState() => _ScanPageState();
}

class _ScanPageState extends State<_ScanPage> {
  bool _done = false;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Scan the code on your PC')),
      body: MobileScanner(
        onDetect: (capture) {
          if (_done) return;
          for (final b in capture.barcodes) {
            final v = b.rawValue;
            if (v != null && v.isNotEmpty) {
              _done = true;
              Navigator.of(context).pop(v);
              return;
            }
          }
        },
      ),
    );
  }
}
