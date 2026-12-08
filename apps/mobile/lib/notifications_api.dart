import 'package:dio/dio.dart';

import 'auth_session.dart';

enum DealAlertLevel { all, priority }

class NotificationSettings {
  NotificationSettings.fromJson(Map<String, dynamic> json)
    : enabled = json['enabled'] as bool,
      level = DealAlertLevel.values.byName(json['level'] as String),
      categories = {
        for (final row
            in (json['categories'] as List).cast<Map<String, dynamic>>())
          row['id'] as String: row['name'] as String,
      },
      follows = {
        for (final row
            in (json['categories'] as List).cast<Map<String, dynamic>>())
          if (row['followed'] == true) row['id'] as String,
      };

  final bool enabled;
  final DealAlertLevel level;
  final Map<String, String> categories;
  final Set<String> follows;
}

class DealNotification {
  DealNotification.fromJson(Map<String, dynamic> json)
    : id = json['id'] as String,
      dealId = json['dealId'] as String,
      title = json['title'] as String,
      categoryName = json['categoryName'] as String,
      priority = json['priority'] as bool,
      configVersion = json['configVersion'] as int?,
      occurredAt = DateTime.parse(json['occurredAt'] as String),
      read = json['readAt'] != null;

  final String id;
  final String dealId;
  final String title;
  final String categoryName;
  final bool priority;
  final int? configVersion;
  final DateTime occurredAt;
  final bool read;
}

class NotificationsApi {
  NotificationsApi(this._api, this._session);

  static const _path = '/account/notifications';
  final Dio _api;
  final AuthSession _session;

  Future<NotificationSettings> settings() async {
    final response = await _session.authorized(
      (options) =>
          _api.get<Map<String, dynamic>>('$_path/settings', options: options),
    );
    return NotificationSettings.fromJson(response.data!);
  }

  Future<NotificationSettings> saveSettings(
    bool enabled,
    DealAlertLevel level,
    Set<String> follows,
  ) async {
    final response = await _session.authorized(
      (options) => _api.put<Map<String, dynamic>>(
        '$_path/settings',
        options: options,
        data: {
          'enabled': enabled,
          'level': level.name,
          'categoryIds': follows.toList(),
        },
      ),
    );
    return NotificationSettings.fromJson(response.data!);
  }

  Future<List<DealNotification>> inbox() async {
    final response = await _session.authorized(
      (options) => _api.get<Map<String, dynamic>>(_path, options: options),
    );
    return (response.data!['notifications'] as List)
        .cast<Map<String, dynamic>>()
        .map(DealNotification.fromJson)
        .toList();
  }

  Future<void> markRead(String id) async {
    await _session.authorized(
      (options) => _api.put<void>('$_path/$id/read', options: options),
    );
  }

  Future<({bool duplicate, String? title, String? suppressionReason})> publish(
    String eventId,
    String dealId,
    bool priority,
  ) async {
    final response = await _session.authorized(
      (options) => _api.post<Map<String, dynamic>>(
        '$_path/mock-events',
        options: options,
        data: {'eventId': eventId, 'dealId': dealId, 'priority': priority},
      ),
    );
    final data = response.data!;
    final delivery = data['delivery'] as Map<String, dynamic>?;
    return (
      duplicate: data['outcome'] == 'duplicate',
      title: delivery?['title'] as String?,
      suppressionReason: data['suppressionReason'] as String?,
    );
  }
}
