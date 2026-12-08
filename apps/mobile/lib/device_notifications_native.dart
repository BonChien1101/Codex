import 'package:flutter/services.dart';

const _channel = MethodChannel('noti/device_notifications');

Future<String> permission(bool request) async =>
    (await _channel.invokeMethod<String>(request ? 'request' : 'permission'))!;

Future<void> openSettings() => _channel.invokeMethod<void>('openSettings');

Future<bool> show(String id, String title, String? reminderOffer) async =>
    (await _channel.invokeMethod<bool>('show', {
      'id': id,
      'title': title,
      'reminderOffer': ?reminderOffer,
    }))!;

Future<void> onReminderTap(void Function(String)? open) async {
  if (open == null) {
    _channel.setMethodCallHandler(null);
    return;
  }
  Future<void> openPending() async {
    final targets = await _channel.invokeListMethod<String>(
      'takeReminderTargets',
    );
    for (final target in targets ?? const <String>[]) {
      open(target);
    }
  }

  _channel.setMethodCallHandler((call) async {
    if (call.method == 'reminderTapped') await openPending();
  });
  await openPending();
}
