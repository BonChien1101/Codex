import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

import 'device_notifications_native.dart'
    if (dart.library.js_interop) 'device_notifications_web.dart'
    as device;

enum NotificationPermission { granted, denied, prompt, unavailable }

class DeviceNotifications {
  static bool get hasSettings =>
      !kIsWeb &&
      (defaultTargetPlatform == TargetPlatform.android ||
          defaultTargetPlatform == TargetPlatform.iOS);

  static Future<NotificationPermission> permission({
    bool request = false,
  }) async {
    try {
      return NotificationPermission.values.byName(
        await device.permission(request),
      );
    } catch (_) {
      return NotificationPermission.unavailable;
    }
  }

  static Future<void> openSettings() => device.openSettings();

  static Future<bool> show(
    String id,
    String title, {
    String? reminderOffer,
  }) async {
    try {
      return await device.show(id, title, reminderOffer);
    } catch (_) {
      return false;
    }
  }

  static Future<void> onReminderTap(ValueChanged<String>? open) async {
    try {
      await device.onReminderTap(open);
    } on PlatformException catch (error) {
      debugPrint('Could not read notification taps (${error.code}).');
    } on MissingPluginException {
      // The native notification channel is available on Android and iOS.
    }
  }
}
