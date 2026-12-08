import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:uuid/uuid.dart';

import 'auth_session.dart';
import 'sale_reminder_lock.dart'
    if (dart.library.js_interop) 'sale_reminder_lock_web.dart';

class SaleReminder {
  const SaleReminder({
    required this.id,
    required this.offerId,
    required this.title,
    required this.at,
    this.delivered = false,
  });

  SaleReminder.fromJson(Map<String, dynamic> json)
    : id = json['id'] as String,
      offerId = json['offerId'] as String,
      title = json['title'] as String,
      at = DateTime.parse(json['at'] as String).toUtc(),
      delivered = json['delivered'] as bool;

  factory SaleReminder.fromServerJson(Map<String, dynamic> json) =>
      SaleReminder(
        id: json['id'] as String,
        offerId: json['offerId'] as String,
        title: (json['offerTitle'] ?? json['title']) as String,
        at: DateTime.parse(
          (json['triggerAt'] ?? json['at']) as String,
        ).toUtc(),
        delivered: json['state'] == 'delivered' || json['delivered'] == true,
      );

  final String id;
  final String offerId;
  final String title;
  final DateTime at;
  final bool delivered;

  Map<String, Object> toJson() => {
    'id': id,
    'offerId': offerId,
    'title': title,
    'at': at.toIso8601String(),
    'delivered': delivered,
  };
}

/// Stores both pending reminders and delivered notifications on this device,
/// isolated per signed-in account scope and synchronized with the shared API flow.
class SaleReminders extends ChangeNotifier {
  SaleReminders({
    required this.onDelivered,
    DateTime Function()? clock,
    this.session,
  }) : _clock = clock ?? DateTime.now {
    _activeStorageKey = _resolveStorageKey();
    session?.addListener(_onSessionChanged);
  }

  static const _storage = FlutterSecureStorage();
  static const _storageKey = 'noti.saleReminders';

  final ValueChanged<SaleReminder> onDelivered;
  final DateTime Function() _clock;
  final AuthSession? session;
  late String _activeStorageKey;
  List<SaleReminder> _items = const [];
  Future<void> _operations = Future.value();
  Timer? _timer;
  Duration _offset = Duration.zero;
  bool _checking = false;
  bool _disposed = false;
  bool _ready = false;
  bool _failed = false;

  DateTime get now => _clock().toUtc().add(_offset);
  List<SaleReminder> get items => _items;
  bool get ready => _ready;
  bool get failed => _failed;

  String _resolveStorageKey() {
    final account = session?.account;
    if (account == null) return _storageKey;
    return '$_storageKey.${account.storageScope}';
  }

  void _onSessionChanged() {
    if (_disposed) return;
    final nextKey = _resolveStorageKey();
    if (nextKey == _activeStorageKey) return;
    _activeStorageKey = nextKey;
    _ready = false;
    _items = const [];
    notifyListeners();
    unawaited(check());
  }

  Future<void> start() async {
    await check();
    if (!_disposed) {
      _timer ??= Timer.periodic(const Duration(seconds: 1), (_) {
        if (!_checking) unawaited(check());
      });
    }
  }

  Future<void> check() async {
    if (_disposed) return;
    _checking = true;
    try {
      await _enqueue(() async {
        final time = now;
        final due = {
          for (final item in _items)
            if (!item.delivered && !item.at.isAfter(time)) item.id,
        };
        if (due.isNotEmpty) {
          await _store([
            for (final item in _items)
              if (due.contains(item.id))
                SaleReminder(
                  id: item.id,
                  offerId: item.offerId,
                  title: item.title,
                  at: item.at,
                  delivered: true,
                )
              else
                item,
          ]);
          if (!_disposed) {
            for (final item in _items.where((item) => due.contains(item.id))) {
              onDelivered(item);
            }
          }
        }
        _failed = false;
      });
    } catch (_) {
      _failed = true;
    } finally {
      _checking = false;
      if (!_disposed) notifyListeners();
    }
  }

  Future<void> advance(Duration amount) async {
    _offset += amount;
    await check();
  }

  Future<void> save({
    String? id,
    required String offerId,
    required String title,
    required DateTime at,
  }) => _enqueue(() async {
    _requirePending(id);
    if (!at.isAfter(now)) throw ArgumentError.value(at, 'at');
    await _store([
      ..._items.where((item) => item.id != id),
      SaleReminder(
        id: id ?? const Uuid().v4(),
        offerId: offerId,
        title: title,
        at: at.toUtc(),
      ),
    ]);
    if (!_disposed) notifyListeners();
  });

  Future<SaleReminder> upsertScheduled(SaleReminder incoming) async {
    late SaleReminder stored;
    await _enqueue(() async {
      final utcAt = incoming.at.toUtc();
      SaleReminder? existingById;
      SaleReminder? existingByActiveSlot;
      for (final item in _items) {
        if (item.id == incoming.id) {
          existingById = item;
          break;
        }
        if (!item.delivered &&
            item.offerId == incoming.offerId &&
            item.at.isAtSameMomentAs(utcAt)) {
          existingByActiveSlot = item;
        }
      }
      if (existingById != null) {
        stored = SaleReminder(
          id: existingById.id,
          offerId: incoming.offerId,
          title: incoming.title,
          at: utcAt,
          delivered: existingById.delivered || incoming.delivered,
        );
        await _store([
          ..._items.where((item) => item.id != existingById!.id),
          stored,
        ]);
      } else if (existingByActiveSlot != null) {
        stored = existingByActiveSlot;
      } else {
        stored = SaleReminder(
          id: incoming.id,
          offerId: incoming.offerId,
          title: incoming.title,
          at: utcAt,
          delivered: incoming.delivered,
        );
        await _store([..._items, stored]);
      }
      if (!_disposed) notifyListeners();
    });
    return stored;
  }

  Future<SaleReminder> scheduleThroughUiFlow({
    required Dio api,
    AuthSession? session,
    String? id,
    String? requestId,
    required String offerId,
    required String title,
    required DateTime at,
    String timeZone = 'Asia/Ho_Chi_Minh',
  }) async {
    final account = session?.account;
    if (session != null &&
        session.status == SessionStatus.ready &&
        account != null) {
      if (id == null) {
        final response = await session.authorized(
          (options) => api.post<Map<String, dynamic>>(
            '/account/sale-reminders',
            options: options,
            data: {
              'requestId': requestId ?? const Uuid().v4(),
              'offerId': offerId,
              'triggerAt': at.toUtc().toIso8601String(),
              'timeZone': timeZone,
            },
          ),
        );
        final remote = SaleReminder.fromServerJson(
          response.data!['reminder'] as Map<String, dynamic>,
        );
        return upsertScheduled(remote);
      }
      final response = await session.authorized(
        (options) => api.put<Map<String, dynamic>>(
          '/account/sale-reminders/${Uri.encodeComponent(id)}',
          options: options,
          data: {
            'offerId': offerId,
            'triggerAt': at.toUtc().toIso8601String(),
            'timeZone': timeZone,
          },
        ),
      );
      final remote = SaleReminder.fromServerJson(
        response.data!['reminder'] as Map<String, dynamic>,
      );
      return upsertScheduled(remote);
    }

    await save(id: id, offerId: offerId, title: title, at: at);
    return _items.lastWhere(
      (item) =>
          (id != null && item.id == id) ||
          (item.offerId == offerId && item.at.isAtSameMomentAs(at.toUtc())),
    );
  }

  Future<void> cancelThroughUiFlow({
    required Dio api,
    AuthSession? session,
    required String id,
  }) async {
    if (session != null &&
        session.status == SessionStatus.ready &&
        session.account != null) {
      try {
        await session.authorized(
          (options) => api.delete<void>(
            '/account/sale-reminders/${Uri.encodeComponent(id)}',
            options: options,
          ),
        );
      } on DioException catch (error) {
        if (error.response?.statusCode != 404) rethrow;
      }
    }
    await cancel(id);
  }

  Future<void> syncFromServer(Dio api, AuthSession? session) async {
    final account = session?.account;
    if (session == null ||
        session.status != SessionStatus.ready ||
        account == null ||
        !account.isCustomer) {
      return;
    }
    try {
      final response = await session.authorized(
        (options) => api.get<Map<String, dynamic>>(
          '/account/sale-reminders',
          options: options,
        ),
      );
      final rows = ((response.data?['reminders'] as List<dynamic>?) ?? const [])
          .cast<Map<String, dynamic>>()
          .map(SaleReminder.fromServerJson)
          .toList();
      await _enqueue(() async {
        if (this.session != null &&
            this.session!.account?.storageScope != account.storageScope) {
          return;
        }
        final localById = {for (final item in _items) item.id: item};
        final merged = <SaleReminder>[
          for (final item in _items)
            if (item.delivered && !rows.any((r) => r.id == item.id)) item,
          for (final remote in rows)
            SaleReminder(
              id: remote.id,
              offerId: remote.offerId,
              title: remote.title,
              at: remote.at,
              delivered:
                  (localById[remote.id]?.delivered ?? false) ||
                  remote.delivered,
            ),
        ];
        await _store(merged);
        if (!_disposed) notifyListeners();
      });
    } catch (_) {
      // Keep local device reminders available if offline.
    }
  }

  Future<void> cancel(String id) => _enqueue(() async {
    _requirePending(id);
    await _store(_items.where((item) => item.id != id).toList());
    if (!_disposed) notifyListeners();
  });

  void _requirePending(String? id) {
    if (!_ready ||
        (id != null &&
            !_items.any((item) => item.id == id && !item.delivered))) {
      throw StateError('The reminder is no longer pending.');
    }
  }

  Future<void> _enqueue(Future<void> Function() operation) {
    final next = _operations.then(
      (_) => withSaleReminderLock(() async {
        final targetKey = _resolveStorageKey();
        if (targetKey != _activeStorageKey) {
          _activeStorageKey = targetKey;
          _ready = false;
          _items = const [];
        }
        if (!_ready || kIsWeb) await _restore();
        await operation();
      }),
    );
    _operations = next.then<void>((_) {}, onError: (Object _, StackTrace _) {});
    return next;
  }

  Future<void> _restore() async {
    final stored = await _storage.read(key: _activeStorageKey);
    final decoded = stored == null ? const [] : jsonDecode(stored) as List;
    _items = List.unmodifiable(
      decoded.map(
        (item) => SaleReminder.fromJson(item as Map<String, dynamic>),
      ),
    );
    _ready = true;
  }

  Future<void> _store(List<SaleReminder> items) async {
    items.sort((a, b) => a.at.compareTo(b.at));
    await _storage.write(key: _activeStorageKey, value: jsonEncode(items));
    _items = List.unmodifiable(items);
  }

  @override
  void dispose() {
    _disposed = true;
    session?.removeListener(_onSessionChanged);
    _timer?.cancel();
    super.dispose();
  }
}
