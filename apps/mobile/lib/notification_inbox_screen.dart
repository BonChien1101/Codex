import 'package:dio/dio.dart';
import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import 'browse_screen.dart';
import 'device_notifications.dart';
import 'home_catalog.dart';
import 'notification_settings_screen.dart';
import 'notifications_api.dart';
import 'offer_details_screen.dart';

class NotificationInboxScreen extends StatefulWidget {
  const NotificationInboxScreen({
    super.key,
    required this.api,
    required this.catalogApi,
  });

  static const route = '/notifications';
  final NotificationsApi api;
  final Dio catalogApi;

  @override
  State<NotificationInboxScreen> createState() =>
      _NotificationInboxScreenState();
}

class _NotificationInboxScreenState extends State<NotificationInboxScreen> {
  late Future<List<DealNotification>> _request = widget.api.inbox();
  bool _opening = false;

  Future<void> _refresh() async {
    final request = widget.api.inbox();
    setState(() {
      _request = request;
    });
    try {
      await request;
    } catch (_) {
      // FutureBuilder displays the retry action.
    }
  }

  Future<void> _open(DealNotification notification) async {
    if (_opening) return;
    setState(() => _opening = true);
    try {
      if (!notification.read) await widget.api.markRead(notification.id);
      if (!mounted) return;
      await OfferDetailsScreen.open(context, notification.dealId);
      if (mounted) await _refresh();
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Không thể mở thông báo. Hãy thử lại.')),
      );
    } finally {
      if (mounted) setState(() => _opening = false);
    }
  }

  Future<void> _simulate() async {
    await showDialog<void>(
      context: context,
      builder: (context) =>
          _MockDealEventDialog(api: widget.api, catalogApi: widget.catalogApi),
    );
    if (mounted) await _refresh();
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<List<DealNotification>>(
    future: _request,
    builder: (context, snapshot) => BrowseScreen(
      title: 'Hộp thông báo',
      onRefresh: _refresh,
      actions: [
        IconButton(
          tooltip: 'Làm mới thông báo',
          onPressed: _refresh,
          icon: const Icon(Icons.refresh),
        ),
        IconButton(
          tooltip: 'Cài đặt thông báo',
          onPressed: () =>
              Navigator.of(context)
                  .pushNamed<void>(NotificationSettingsScreen.route),
          icon: const Icon(Icons.settings_outlined),
        ),
      ],
      children: [
        Align(
          alignment: Alignment.centerLeft,
          child: OutlinedButton(
            onPressed: _simulate,
            child: const Text('Mô phỏng thông báo'),
          ),
        ),
        const SizedBox(height: 12),
        if (snapshot.connectionState != ConnectionState.done)
          const LinearProgressIndicator()
        else if (snapshot.hasError) ...[
          const Text('Không thể tải hộp thông báo.'),
          TextButton(onPressed: _refresh, child: const Text('Thử lại')),
        ] else if (snapshot.requireData.isEmpty)
          const Text('Chưa có thông báo.')
        else ...[
          Text('Deal Feed', style: Theme.of(context).textTheme.titleMedium),
          for (final notification in snapshot.requireData)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: Icon(
                notification.read
                    ? Icons.mark_email_read_outlined
                    : Icons.mark_email_unread_outlined,
              ),
              title: Text(notification.title),
              subtitle: Text(
                [
                  notification.categoryName,
                  if (notification.priority) 'Nổi bật',
                  if (notification.configVersion != null)
                    'Cấu hình push v${notification.configVersion}',
                  MaterialLocalizations.of(context)
                      .formatCompactDate(notification.occurredAt.toLocal()),
                  notification.read ? 'Đã đọc' : 'Chưa đọc',
                ].join(' · '),
              ),
              trailing: const Icon(Icons.chevron_right),
              onTap: _opening ? null : () => _open(notification),
            ),
        ],
      ],
    ),
  );
}

class _MockDealEventDialog extends StatefulWidget {
  const _MockDealEventDialog({required this.api, required this.catalogApi});

  final NotificationsApi api;
  final Dio catalogApi;

  @override
  State<_MockDealEventDialog> createState() => _MockDealEventDialogState();
}

class _MockDealEventDialogState extends State<_MockDealEventDialog> {
  late Future<HomeCatalog> _request = HomeCatalog.load(widget.catalogApi);
  HomeOffer? _deal;
  bool _priority = false;
  bool _sending = false;
  String? _eventId;
  String? _message;

  Future<void> _publish(String eventId) async {
    if (_sending) return;
    final deal = _deal!;
    setState(() {
      _eventId = eventId;
      _sending = true;
      _message = null;
    });
    String message;
    try {
      final result = await widget.api.publish(eventId, deal.id, _priority);
      final title = result.title;
      if (result.duplicate) {
        message = 'Sự kiện đã xử lý. Hộp thông báo giữ nguyên.';
      } else if (result.suppressionReason == 'dispatch_disabled') {
        message = 'Cấu hình quản trị đang tạm tắt gửi thông báo Deal Feed.';
      } else if (result.suppressionReason == 'non_priority_filtered') {
        message =
            'Cấu hình quản trị hiện chỉ cho phép phát thông báo deal nổi bật.';
      } else if (result.suppressionReason == 'category_filtered') {
        message =
            'Danh mục của deal này đang tắt trong cấu hình gửi thông báo quản trị.';
      } else if (title == null) {
        message = 'Sự kiện đã phát. Tài khoản này không khớp cài đặt nhận tin.';
      } else {
        if (!deal.expired && mounted) {
          await DeviceNotifications.show(eventId, title);
        }
        message = 'Đã gửi thông báo mẫu vào hộp thông báo.';
      }
    } catch (_) {
      message =
          'Chưa có kết quả phát sự kiện. Hãy chọn Phát lại sự kiện để thử lại.';
    }
    if (!mounted) return;
    setState(() {
      _sending = false;
      _message = message;
    });
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<HomeCatalog>(
    future: _request,
    builder: (context, snapshot) {
      final offers =
          snapshot.data?.offers.where(
            (offer) => offer.kind == OfferKind.deal,
          ) ??
          [];
      return PopScope(
        canPop: !_sending,
        child: AlertDialog(
          title: const Text('Mô phỏng thông báo'),
          scrollable: true,
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (snapshot.connectionState != ConnectionState.done)
                const LinearProgressIndicator()
              else if (snapshot.hasError) ...[
                const Text('Không thể tải danh sách deal.'),
                TextButton(
                  onPressed: () => setState(() {
                    _request = HomeCatalog.load(widget.catalogApi);
                  }),
                  child: const Text('Thử lại'),
                ),
              ] else if (offers.isEmpty)
                const Text('Chưa có deal mẫu.')
              else ...[
                DropdownButton<HomeOffer>(
                  isExpanded: true,
                  hint: const Text('Chọn deal mẫu'),
                  value: _deal,
                  items: [
                    for (final offer in offers)
                      DropdownMenuItem(
                        value: offer,
                        child: Text(
                          offer.expired
                              ? '${offer.title} (tin cũ)'
                              : offer.title,
                        ),
                      ),
                  ],
                  onChanged: _sending
                      ? null
                      : (value) => setState(() {
                          _deal = value;
                          _eventId = null;
                          _message = null;
                        }),
                ),
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Deal nổi bật'),
                  value: _priority,
                  onChanged: _sending
                      ? null
                      : (value) => setState(() {
                          _priority = value!;
                          _eventId = null;
                          _message = null;
                        }),
                ),
                if (_sending) const LinearProgressIndicator(),
                if (_message != null)
                  Semantics(liveRegion: true, child: Text(_message!)),
              ],
            ],
          ),
          actions: [
            TextButton(
              onPressed: _sending ? null : () => Navigator.pop(context),
              child: const Text('Đóng'),
            ),
            if (_eventId != null)
              TextButton(
                onPressed: _sending ? null : () => _publish(_eventId!),
                child: const Text('Phát lại sự kiện'),
              ),
            FilledButton(
              onPressed: _deal == null || _sending
                  ? null
                  : () => _publish(const Uuid().v4()),
              child: const Text('Phát sự kiện mới'),
            ),
          ],
        ),
      );
    },
  );
}
