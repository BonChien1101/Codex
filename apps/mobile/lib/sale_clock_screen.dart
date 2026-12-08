import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';

import 'auth_session.dart';
import 'browse_screen.dart';
import 'device_notifications.dart';
import 'home_catalog.dart';
import 'offer_details_screen.dart';
import 'sale_reminders.dart';

const _mockClock = bool.fromEnvironment('NOTI_MOCK_SALE_CLOCK');

class SaleClockScreen extends StatefulWidget {
  const SaleClockScreen({
    super.key,
    required this.api,
    required this.reminders,
    this.session,
    this.offer,
  });

  static const route = '/sale-clock';
  final Dio api;
  final SaleReminders reminders;
  final AuthSession? session;
  final HomeOffer? offer;

  @override
  State<SaleClockScreen> createState() => _SaleClockScreenState();
}

class _SaleClockScreenState extends State<SaleClockScreen>
    with WidgetsBindingObserver {
  NotificationPermission? _permission;
  bool _requestingPermission = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    widget.session?.addListener(_syncAccountReminders);
    _checkPermission();
    _syncAccountReminders();
  }

  @override
  void dispose() {
    widget.session?.removeListener(_syncAccountReminders);
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  void _syncAccountReminders() {
    unawaited(widget.reminders.syncFromServer(widget.api, widget.session));
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _checkPermission();
  }

  Future<void> _checkPermission({bool request = false}) async {
    if (_requestingPermission) return;
    if (request) setState(() => _requestingPermission = true);
    final permission = await DeviceNotifications.permission(request: request);
    if (!mounted || (!request && _requestingPermission)) return;
    setState(() {
      _permission = permission;
      _requestingPermission = false;
    });
  }

  void _edit({SaleReminder? reminder, DateTime? at}) {
    showDialog<void>(
      context: context,
      builder: (context) => _ReminderDialog(
        api: widget.api,
        reminders: widget.reminders,
        session: widget.session,
        reminder: reminder,
        offer: widget.offer,
        at: at,
      ),
    );
  }

  Future<void> _cancel(SaleReminder reminder) async {
    try {
      await widget.reminders.cancelThroughUiFlow(
        api: widget.api,
        session: widget.session,
        id: reminder.id,
      );
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Không thể hủy lịch nhắc.')));
    }
  }

  Future<void> _openSettings() async {
    try {
      await DeviceNotifications.openSettings();
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Mở Cài đặt hệ thống → Thông báo → Noti.'),
        ),
      );
    }
  }

  List<Widget> _permissionControls() => switch (_permission) {
    NotificationPermission.prompt => [
      TextButton(
        onPressed: _requestingPermission
            ? null
            : () => _checkPermission(request: true),
        child: const Text('Cấp quyền thông báo'),
      ),
    ],
    NotificationPermission.denied => [
      Text(
        kIsWeb
            ? 'Cho phép Thông báo trong quyền của trang rồi tải lại để nhận cảnh báo trên thiết bị.'
            : 'Bật thông báo cho Noti trong Cài đặt hệ thống để nhận cảnh báo trên thiết bị.',
      ),
      if (DeviceNotifications.hasSettings)
        TextButton(
          onPressed: _openSettings,
          child: const Text('Mở cài đặt thiết bị'),
        ),
    ],
    _ => [],
  };

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: widget.reminders,
    builder: (context, _) {
      final reminders = widget.reminders;
      final now = reminders.now;
      // 05:00 UTC is noon in Vietnam, regardless of the device time zone.
      final noon = DateTime.utc(now.year, now.month, now.day, 5);
      final sale = noon.isBefore(now)
          ? noon.add(const Duration(days: 1))
          : noon;
      final pending = reminders.items.where((item) => !item.delivered);
      final delivered = reminders.items.reversed.where(
        (item) => item.delivered,
      );
      final theme = Theme.of(context).textTheme;
      return BrowseScreen(
        title: 'Đồng hồ săn sale',
        children: [
          Text('Giờ thiết bị', style: theme.titleMedium),
          Text(_localDateTime(now, seconds: true), style: theme.headlineSmall),
          const SizedBox(height: 16),
          Text('Mốc sale mẫu · 12:00 giờ Việt Nam', style: theme.titleMedium),
          Text(_localDateTime(sale)),
          Text(_countdown(sale.difference(now)), style: theme.headlineMedium),
          if (_mockClock)
            Wrap(
              spacing: 8,
              children: [
                for (final (label, time) in const [
                  ('+10 giây', Duration(seconds: 10)),
                  ('+1 phút', Duration(minutes: 1)),
                ])
                  OutlinedButton(
                    onPressed: () => reminders.advance(time),
                    child: Text(label),
                  ),
              ],
            ),
          const Divider(height: 32),
          Text('Lịch nhắc', style: theme.titleMedium),
          ..._permissionControls(),
          if (reminders.failed)
            const Text('Không thể đồng bộ lịch trên thiết bị. Đang thử lại…'),
          if (!reminders.ready)
            const LinearProgressIndicator()
          else ...[
            Wrap(
              spacing: 8,
              children: [
                FilledButton.icon(
                  onPressed: () => _edit(),
                  icon: const Icon(Icons.add_alarm),
                  label: const Text('Thêm lịch nhắc'),
                ),
                OutlinedButton(
                  onPressed: () => _edit(at: sale),
                  child: const Text('Nhắc ở mốc sale'),
                ),
              ],
            ),
            if (pending.isEmpty) const Text('Chưa có lịch nhắc sắp tới.'),
            for (final item in pending)
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(item.title),
                subtitle: Text(
                  '${_localDateTime(item.at, seconds: true)}\n'
                  'Còn ${_countdown(item.at.difference(now))}',
                ),
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    IconButton(
                      tooltip: 'Sửa lịch nhắc',
                      onPressed: () => _edit(reminder: item),
                      icon: const Icon(Icons.edit_outlined),
                    ),
                    IconButton(
                      tooltip: 'Hủy lịch nhắc',
                      onPressed: () => _cancel(item),
                      icon: const Icon(Icons.alarm_off_outlined),
                    ),
                  ],
                ),
              ),
            if (delivered.isNotEmpty) ...[
              const Divider(height: 32),
              Text('Thông báo lịch nhắc', style: theme.titleMedium),
              for (final item in delivered)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.notifications_none),
                  title: Text(item.title),
                  subtitle: Text(_localDateTime(item.at, seconds: true)),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => OfferDetailsScreen.open(context, item.offerId),
                ),
            ],
          ],
        ],
      );
    },
  );
}

class _ReminderDialog extends StatefulWidget {
  const _ReminderDialog({
    required this.api,
    required this.reminders,
    this.session,
    this.reminder,
    this.offer,
    this.at,
  });

  final Dio api;
  final SaleReminders reminders;
  final AuthSession? session;
  final SaleReminder? reminder;
  final HomeOffer? offer;
  final DateTime? at;

  @override
  State<_ReminderDialog> createState() => _ReminderDialogState();
}

class _ReminderDialogState extends State<_ReminderDialog> {
  late Future<HomeCatalog> _catalog = HomeCatalog.load(widget.api);
  late DateTime _at = widget.reminder?.at ?? widget.at ?? _nextMinute();
  late String? _offerId = widget.reminder?.offerId ?? widget.offer?.id;
  bool _saving = false;
  String? _error;

  DateTime _nextMinute() {
    final now = widget.reminders.now;
    return DateTime.utc(now.year, now.month, now.day, now.hour, now.minute + 1);
  }

  Future<void> _chooseDate() async {
    final local = _at.toLocal();
    final now = widget.reminders.now.toLocal();
    final today = DateUtils.dateOnly(now);
    final day = await showDatePicker(
      context: context,
      currentDate: today,
      initialDate: local.isBefore(today) ? today : local,
      firstDate: today,
      lastDate: DateTime(now.year + 5, 12, 31),
    );
    if (day == null || !mounted) return;
    _setLocalTime(day, TimeOfDay.fromDateTime(local));
  }

  Future<void> _chooseTime() async {
    final local = _at.toLocal();
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(local),
      builder: (context, child) => MediaQuery(
        data: MediaQuery.of(context).copyWith(alwaysUse24HourFormat: true),
        child: child!,
      ),
    );
    if (time != null && mounted) _setLocalTime(local, time);
  }

  void _setLocalTime(DateTime day, TimeOfDay time) {
    final local = DateTime(
      day.year,
      day.month,
      day.day,
      time.hour,
      time.minute,
    );
    setState(() {
      if (local.day != day.day ||
          local.hour != time.hour ||
          local.minute != time.minute) {
        _error =
            'Giờ này không tồn tại trong múi giờ hiện tại. Hãy chọn giờ khác.';
        return;
      }
      _at = local.toUtc();
      _error = null;
    });
  }

  Future<void> _save(String offerId, String title) async {
    if (!_at.isAfter(widget.reminders.now)) {
      setState(() => _error = 'Hãy chọn thời điểm trong tương lai.');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.reminders.scheduleThroughUiFlow(
        api: widget.api,
        session: widget.session,
        id: widget.reminder?.id,
        offerId: offerId,
        title: title,
        at: _at,
      );
      if (mounted) Navigator.pop(context);
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = 'Không thể lưu lịch nhắc. Hãy kiểm tra thời điểm và thử lại.';
      });
    }
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<HomeCatalog>(
    future: _catalog,
    builder: (context, snapshot) {
      final names = <String, String>{
        if (widget.reminder case final item?) item.offerId: item.title,
        if (widget.offer case final offer?) offer.id: offer.title,
        for (final offer in snapshot.data?.offers ?? const <HomeOffer>[])
          if (offer.kind == OfferKind.deal && !offer.expired)
            offer.id: offer.title,
      };
      final selected = _offerId;
      final title = names[selected];
      final local = _at.toLocal();
      return PopScope(
        canPop: !_saving,
        child: AlertDialog(
          title: Text(
            widget.reminder == null ? 'Thêm lịch nhắc' : 'Sửa lịch nhắc',
          ),
          scrollable: true,
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (names.isNotEmpty)
                DropdownButton<String>(
                  isExpanded: true,
                  hint: const Text('Chọn deal'),
                  value: title == null ? null : selected,
                  items: [
                    for (final entry in names.entries)
                      DropdownMenuItem(
                        value: entry.key,
                        child: Text(
                          entry.value,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                  ],
                  onChanged: _saving
                      ? null
                      : (value) => setState(() => _offerId = value),
                ),
              if (snapshot.connectionState != ConnectionState.done)
                const LinearProgressIndicator()
              else if (snapshot.hasError) ...[
                const Text('Không thể tải danh sách deal.'),
                TextButton(
                  onPressed: () =>
                      setState(() => _catalog = HomeCatalog.load(widget.api)),
                  child: const Text('Thử lại'),
                ),
              ] else if (names.isEmpty)
                const Text('Chưa có deal để đặt lịch.'),
              Text(_localDateTime(_at, seconds: true)),
              Wrap(
                spacing: 8,
                children: [
                  OutlinedButton(
                    onPressed: _saving ? null : _chooseDate,
                    child: const Text('Chọn ngày'),
                  ),
                  OutlinedButton(
                    onPressed: _saving ? null : _chooseTime,
                    child: const Text('Chọn giờ'),
                  ),
                  if (_mockClock)
                    TextButton(
                      onPressed: _saving
                          ? null
                          : () => setState(() {
                              final at = widget.reminders.now.add(
                                const Duration(seconds: 30),
                              );
                              _at = DateTime.fromMillisecondsSinceEpoch(
                                at.millisecondsSinceEpoch ~/ 1000 * 1000,
                                isUtc: true,
                              );
                              _error = null;
                            }),
                      child: const Text('Sau 30 giây'),
                    ),
                ],
              ),
              Text('Múi giờ ${local.timeZoneName}'),
              if (_error != null) Text(_error!),
            ],
          ),
          actions: [
            TextButton(
              onPressed: _saving ? null : () => Navigator.pop(context),
              child: const Text('Đóng'),
            ),
            FilledButton(
              onPressed: _saving || selected == null || title == null
                  ? null
                  : () => _save(selected, title),
              child: Text(_saving ? 'Đang lưu…' : 'Lưu lịch nhắc'),
            ),
          ],
        ),
      );
    },
  );
}

String _twoDigits(int value) => value.toString().padLeft(2, '0');

String _localDateTime(DateTime at, {bool seconds = false}) {
  final local = at.toLocal();
  final time = '${_twoDigits(local.hour)}:${_twoDigits(local.minute)}';
  final second = seconds ? ':${_twoDigits(local.second)}' : '';
  return '${local.day}/${local.month}/${local.year} · $time$second · ${local.timeZoneName}';
}

String _countdown(Duration duration) {
  final seconds = duration.isNegative
      ? 0
      : (duration.inMilliseconds + 999) ~/ 1000;
  return '${_twoDigits(seconds ~/ 3600)}:${_twoDigits(seconds ~/ 60 % 60)}:${_twoDigits(seconds % 60)}';
}
