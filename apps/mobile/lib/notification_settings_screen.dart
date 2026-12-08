import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';

import 'browse_screen.dart';
import 'device_notifications.dart';
import 'notifications_api.dart';

class NotificationSettingsScreen extends StatefulWidget {
  const NotificationSettingsScreen({super.key, required this.api});

  static const route = '/notifications/settings';
  final NotificationsApi api;

  @override
  State<NotificationSettingsScreen> createState() =>
      _NotificationSettingsScreenState();
}

class _NotificationSettingsScreenState extends State<NotificationSettingsScreen>
    with WidgetsBindingObserver {
  NotificationSettings? _settings;
  NotificationPermission? _permission;
  Set<String> _follows = {};
  DealAlertLevel _level = DealAlertLevel.all;
  bool _enabled = false;
  bool _loading = true;
  bool _saving = false;
  bool _requestingPermission = false;
  String? _message;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _load();
    _checkPermission();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && !_requestingPermission) {
      _checkPermission();
    }
  }

  void _apply(NotificationSettings settings) {
    _settings = settings;
    _enabled = settings.enabled;
    _level = settings.level;
    _follows = {...settings.follows};
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final settings = await widget.api.settings();
      if (mounted) setState(() => _apply(settings));
    } catch (_) {
      if (mounted) setState(() => _settings = null);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _save() async {
    setState(() {
      _saving = true;
      _message = null;
    });
    try {
      final saved = await widget.api.saveSettings(_enabled, _level, _follows);
      if (!mounted) return;
      setState(() {
        _apply(saved);
        _message = 'Đã lưu cài đặt thông báo.';
      });
    } catch (_) {
      if (mounted) {
        setState(() => _message = 'Không thể lưu cài đặt. Hãy thử lại.');
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _checkPermission({bool request = false}) async {
    if (request) setState(() => _requestingPermission = true);
    final permission = await DeviceNotifications.permission(request: request);
    if (!mounted || (!request && _requestingPermission)) return;
    setState(() {
      _permission = permission;
      _requestingPermission = false;
    });
  }

  Future<void> _openDeviceSettings() async {
    try {
      await DeviceNotifications.openSettings();
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Mở Cài đặt hệ thống và chọn Thông báo → Noti.'),
        ),
      );
    }
  }

  List<Widget> _permissionControls() => switch (_permission) {
    NotificationPermission.granted => [const Text('Đã cấp quyền thông báo.')],
    NotificationPermission.denied => [
      const Text('Quyền thông báo đang bị chặn.'),
      Text(
        kIsWeb
            ? 'Mở phần quyền của trang cạnh thanh địa chỉ, chọn Thông báo → Cho phép rồi tải lại trang.'
            : 'Mở Cài đặt hệ thống và bật thông báo cho Noti.',
      ),
      if (DeviceNotifications.hasSettings)
        TextButton(
          onPressed: _openDeviceSettings,
          child: const Text('Mở cài đặt thiết bị'),
        ),
    ],
    NotificationPermission.prompt => [
      const Text('Chưa cấp quyền thông báo.'),
      TextButton(
        onPressed: !_enabled || _requestingPermission
            ? null
            : () => _checkPermission(request: true),
        child: const Text('Cấp quyền thông báo'),
      ),
    ],
    NotificationPermission.unavailable => [
      const Text(
        'Thiết bị hoặc trình duyệt này chưa hỗ trợ cảnh báo hệ thống trong bản demo.',
      ),
    ],
    null => [const Text('Đang kiểm tra quyền thông báo…')],
  };

  @override
  Widget build(BuildContext context) {
    final title = Theme.of(context).textTheme.titleMedium;
    final settings = _settings;
    return BrowseScreen(
      title: 'Cài đặt thông báo',
      children: [
        if (_loading)
          const LinearProgressIndicator()
        else if (settings == null) ...[
          const Text('Không thể tải cài đặt thông báo.'),
          TextButton(onPressed: _load, child: const Text('Thử lại')),
        ] else ...[
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('Thông báo Deal Feed'),
            value: _enabled,
            onChanged: _saving
                ? null
                : (value) {
                    setState(() => _enabled = value);
                    if (value &&
                        _permission == NotificationPermission.prompt &&
                        !_requestingPermission) {
                      _checkPermission(request: true);
                    }
                  },
          ),
          Text('Mức cảnh báo', style: title),
          Wrap(
            spacing: 8,
            children: [
              for (final (level, label) in const [
                (DealAlertLevel.all, 'Tất cả deal'),
                (DealAlertLevel.priority, 'Chỉ deal nổi bật'),
              ])
                ChoiceChip(
                  label: Text(label),
                  selected: _level == level,
                  onSelected: _saving
                      ? null
                      : (_) => setState(() => _level = level),
                ),
            ],
          ),
          const Divider(height: 32),
          Text('Danh mục theo dõi', style: title),
          for (final category in settings.categories.entries)
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(category.value),
              value: _follows.contains(category.key),
              onChanged: _saving
                  ? null
                  : (follow) => setState(() {
                      if (follow == true) {
                        _follows.add(category.key);
                      } else {
                        _follows.remove(category.key);
                      }
                    }),
            ),
          const Divider(height: 32),
          Text('Quyền trên thiết bị', style: title),
          ..._permissionControls(),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: _saving ? null : _save,
            child: Text(_saving ? 'Đang lưu…' : 'Lưu cài đặt'),
          ),
          if (_message != null)
            Semantics(liveRegion: true, child: Text(_message!)),
        ],
      ],
    );
  }
}
