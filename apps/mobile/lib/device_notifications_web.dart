import 'dart:js_interop';
import 'dart:js_interop_unsafe';

@JS('Notification')
extension type _BrowserNotification._(JSObject _) implements JSObject {
  external factory _BrowserNotification(
    String title,
    _NotificationOptions options,
  );
  external static String get permission;
  external static JSPromise<JSString> requestPermission();
  external set onclick(JSFunction? handler);
  external void close();
}

@JS()
extension type _NotificationOptions._(JSObject _) implements JSObject {
  external factory _NotificationOptions({String body, String tag});
}

Future<String> permission(bool request) async {
  if (!globalContext.has('Notification') ||
      globalContext['isSecureContext'] != true.toJS) {
    return 'unavailable';
  }
  try {
    var permission = _BrowserNotification.permission;
    if (request && permission == 'default') {
      permission =
          (await _BrowserNotification.requestPermission().toDart).toDart;
    }
    return permission == 'default' ? 'prompt' : permission;
  } catch (_) {
    return 'unavailable';
  }
}

Future<void> openSettings() async {}

void Function(String)? _openReminder;

Future<void> onReminderTap(void Function(String)? open) async {
  _openReminder = open;
}

Future<bool> show(String id, String title, String? reminderOffer) async {
  if (await permission(false) != 'granted') return false;
  final notification = _BrowserNotification(
    title,
    _NotificationOptions(
      body: reminderOffer == null
          ? 'Deal Feed · Thông báo mẫu'
          : 'Lịch nhắc săn sale',
      tag: id,
    ),
  );
  if (reminderOffer != null) {
    notification.onclick = ((JSAny? _) {
      globalContext.callMethod('focus'.toJS);
      _openReminder?.call(reminderOffer);
      notification.close();
    }).toJS;
  }
  return true;
}
