import 'dart:js_interop';

@JS('navigator.locks')
external _LockManager? get _locks;

extension type _LockManager._(JSObject _) implements JSObject {
  external JSPromise<JSAny?> request(String name, JSFunction callback);
}

Future<void> withSaleReminderLock(Future<void> Function() operation) async {
  final locks = _locks;
  if (locks == null) return operation();

  // Hold the origin-wide lock through the storage read and write in each tab.
  final run = ((JSAny? _) => operation().then<JSAny?>((_) => null).toJS).toJS;
  await locks.request('noti.saleReminders', run).toDart;
}
