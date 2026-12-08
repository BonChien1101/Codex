import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

final _webLink = RegExp(r'https?://[^\s<>"]+', caseSensitive: false);

String? sharedWebUrl(String text) {
  final match = _webLink.firstMatch(text);
  if (match == null) return null;
  var url = match.group(0)!;
  if (match.start > 0) {
    final opening = text[match.start - 1];
    final closing = const {'(': ')', '[': ']', "'": "'"}[opening];
    if (closing != null && url.endsWith(closing)) {
      url = url.substring(0, url.length - 1);
    }
  }
  final parsed = Uri.tryParse(url);
  return parsed != null && parsed.host.isNotEmpty ? url : null;
}

class ShareInbox with WidgetsBindingObserver {
  ShareInbox(this._onShare);

  static const _channel = MethodChannel('noti/share_inbox');

  final ValueChanged<String> _onShare;
  bool _reading = false;
  bool _readAgain = false;
  bool _disposed = false;

  void start() {
    WidgetsBinding.instance.addObserver(this);
    _channel.setMethodCallHandler((call) async {
      if (call.method == 'shareAvailable') await _read();
    });
    WidgetsBinding.instance.addPostFrameCallback((_) => _read());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _read();
  }

  Future<void> _read() async {
    if (_disposed) return;
    if (_reading) {
      _readAgain = true;
      return;
    }
    _reading = true;
    try {
      do {
        _readAgain = false;
        final shares = await _channel.invokeListMethod<String>(
          'takeSharedTexts',
        );
        if (_disposed) return;
        for (final text in shares ?? const <String>[]) {
          _onShare(text);
        }
      } while (_readAgain);
    } on MissingPluginException {
      // These channels are provided by Android and iOS.
    } on PlatformException catch (error) {
      debugPrint('Could not read the share inbox (${error.code}).');
    } finally {
      _reading = false;
    }
  }

  void dispose() {
    _disposed = true;
    WidgetsBinding.instance.removeObserver(this);
    _channel.setMethodCallHandler(null);
  }
}
