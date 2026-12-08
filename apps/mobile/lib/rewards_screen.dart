import 'package:dio/dio.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import 'auth_session.dart';
import 'browse_screen.dart';
import 'complaints_screen.dart';

class RewardsScreen extends StatelessWidget {
  const RewardsScreen({
    super.key,
    required this.api,
    required this.session,
    required this.showGifts,
  });

  static const catalogRoute = '/rewards';
  static const giftsRoute = '/my-gifts';

  final Dio api;
  final AuthSession session;
  final bool showGifts;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: session,
    builder: (context, _) {
      final account = session.account;
      if (account == null || session.status != SessionStatus.ready) {
        return BrowseScreen(
          title: showGifts ? 'Quà của tôi' : 'Đổi quà',
          children: const [Text('Đăng nhập để đổi quà và xem quà của bạn.')],
        );
      }
      return _AccountRewards(
        key: ObjectKey(account),
        api: api,
        session: session,
        showGifts: showGifts,
      );
    },
  );
}

class _AccountRewards extends StatefulWidget {
  const _AccountRewards({
    super.key,
    required this.api,
    required this.session,
    required this.showGifts,
  });

  final Dio api;
  final AuthSession session;
  final bool showGifts;

  @override
  State<_AccountRewards> createState() => _AccountRewardsState();
}

class _AccountRewardsState extends State<_AccountRewards> {
  late Future<Map<String, dynamic>> _data = _load();
  final _requestIds = <String, String>{};
  bool _submitting = false;

  Future<Map<String, dynamic>> _load() async {
    final response = await widget.session.authorized(
      (options) => widget.api.get<Map<String, dynamic>>(
        widget.showGifts ? '/rewards/my-gifts' : '/rewards',
        options: options,
      ),
    );
    return response.data!;
  }

  void _refresh() {
    final data = _load();
    setState(() {
      _data = data;
    });
  }

  Future<void> _openGifts() async {
    await Navigator.of(context).pushNamed<void>(RewardsScreen.giftsRoute);
    if (mounted) _refresh();
  }

  Future<void> _confirm(_Reward reward) async {
    var simulateDelay = false;
    final defer = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, updateDialog) => AlertDialog(
          title: const Text('Xác nhận đổi quà'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Dùng ${reward.pointsCost} điểm để đổi ${reward.title}?'),
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                value: simulateDelay,
                onChanged: (value) => updateDialog(() {
                  simulateDelay = value ?? false;
                }),
                title: const Text('Mô phỏng xử lý chậm'),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(context).pop(),
              child: const Text('Hủy'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(context).pop(simulateDelay),
              child: const Text('Xác nhận đổi'),
            ),
          ],
        ),
      ),
    );
    if (defer == null || !mounted || _submitting) return;

    final requestId = _requestIds.putIfAbsent(reward.id, const Uuid().v4);
    setState(() => _submitting = true);
    try {
      await widget.session.authorized(
        (options) => widget.api.post<Map<String, dynamic>>(
          '/rewards/${reward.id}/redeem',
          data: {'requestId': requestId, 'defer': defer},
          options: options,
        ),
      );
    } catch (error) {
      if (!mounted) return;
      final data = error is DioException ? error.response?.data : null;
      final message = switch (data is Map ? data['code'] : null) {
        'out_of_stock' => 'Quà đã hết hàng.',
        'insufficient_points' => 'Bạn chưa đủ điểm khả dụng.',
        'expired' => 'Quà đã hết hạn.',
        _ => null,
      };
      if (message != null) _refresh();
      _notify(message ?? 'Không thể xác nhận kết quả đổi quà. Hãy thử lại.');
      return;
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
    if (!mounted) return;
    _requestIds.remove(reward.id);
    await _openGifts();
  }

  Future<void> _simulateCallback(String giftId, String outcome) async {
    setState(() => _submitting = true);
    try {
      await widget.session.authorized(
        (options) => widget.api.post<Map<String, dynamic>>(
          '/rewards/my-gifts/$giftId/mock-callback',
          data: {'outcome': outcome},
          options: options,
        ),
      );
      if (mounted) _refresh();
    } catch (_) {
      _notify('Không thể cập nhật kết quả đổi quà. Hãy thử lại.');
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _copyCode(String code) async {
    try {
      await Clipboard.setData(ClipboardData(text: code));
      _notify('Đã sao chép mã.');
    } catch (_) {
      _notify('Không thể sao chép mã. Hãy thử lại.');
    }
  }

  void _notify(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<Map<String, dynamic>>(
    future: _data,
    builder: (context, snapshot) {
      final title = widget.showGifts ? 'Quà của tôi' : 'Đổi quà';
      final loading = snapshot.connectionState == ConnectionState.waiting;
      final busy = loading || _submitting;
      return BrowseScreen(
        title: title,
        actions: [
          if (!widget.showGifts)
            TextButton(
              onPressed: _submitting ? null : _openGifts,
              child: const Text('Quà của tôi'),
            )
          else
            TextButton(
              onPressed: busy
                  ? null
                  : () => Navigator.of(context).pushNamed<void>(ComplaintsScreen.route),
              child: const Text('Khiếu nại'),
            ),
          IconButton(
            tooltip: 'Làm mới',
            onPressed: busy ? null : _refresh,
            icon: const Icon(Icons.refresh),
          ),
        ],
        children: [
          if (busy) const LinearProgressIndicator(),
          if (!loading && snapshot.hasError) ...[
            Text(
              'Không thể tải ${widget.showGifts ? 'quà của bạn' : 'danh mục quà'}.',
            ),
            TextButton(onPressed: _refresh, child: const Text('Thử lại')),
          ] else if (snapshot.data case final data?)
            ...(widget.showGifts ? _gifts(data, busy) : _catalog(data, busy)),
        ],
      );
    },
  );

  List<Widget> _catalog(Map<String, dynamic> data, bool busy) {
    final available = data['available'] as int;
    final rewards = (data['rewards'] as List).cast<Map<String, dynamic>>();
    return [
      Text(
        '$available điểm khả dụng',
        style: Theme.of(context).textTheme.titleLarge,
      ),
      const SizedBox(height: 16),
      if (rewards.isEmpty) const Text('Chưa có quà trong danh mục.'),
      for (final json in rewards) _rewardCard(_Reward(json), available, busy),
    ];
  }

  Widget _rewardCard(_Reward reward, int available, bool busy) {
    final unavailable = reward.unavailableReason(available);
    return _RewardCard(
      title: reward.title,
      children: [
        Text('${reward.pointsCost} điểm · Còn ${reward.stock} suất'),
        Text(_expiryLabel(context, reward.expiresAt)),
        Text(reward.terms),
        if (unavailable != null) Text(unavailable),
        FilledButton(
          onPressed: busy || unavailable != null
              ? null
              : () => _confirm(reward),
          child: Text(switch (reward.kind) {
            'phone_card' => 'Đổi thẻ điện thoại',
            'physical' => 'Đổi quà vật lý',
            _ => 'Đổi voucher',
          }),
        ),
      ],
    );
  }

  List<Widget> _gifts(Map<String, dynamic> data, bool busy) {
    final gifts = (data['gifts'] as List).cast<Map<String, dynamic>>();
    return [
      if (gifts.isEmpty) const Text('Bạn chưa đổi quà nào.'),
      for (final gift in gifts) _giftCard(gift, busy),
    ];
  }

  Widget _giftCard(Map<String, dynamic> gift, bool busy) {
    final status = gift['status'];
    final giftId = gift['id'] as String;
    final pointsCost = gift['pointsCost'];
    final terms = gift['terms'];
    return _RewardCard(
      title: gift['title'] as String,
      children: [
        if (pointsCost is int) Text('Điểm chốt: $pointsCost điểm'),
        if (terms is String && terms.isNotEmpty)
          Text('Điều kiện chốt: $terms'),
        if (status == 'issued')
          if (gift['kind'] == 'phone_card' || gift['kind'] == 'physical')
            ExpansionTile(
              key: ValueKey(giftId),
              title: const Text('Xem chi tiết'),
              tilePadding: EdgeInsets.zero,
              expandedCrossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _GiftDetails(
                  api: widget.api,
                  session: widget.session,
                  giftId: giftId,
                  onCopyCode: _copyCode,
                ),
              ],
            )
          else
            ..._giftCode(context, gift, _copyCode)
        else if (status == 'failed')
          const Text('Đổi quà thất bại. Điểm đã được hoàn.')
        else ...[
          Text(
            status == 'unknown'
                ? 'Chưa rõ kết quả. Điểm và suất quà vẫn được giữ.'
                : 'Đang xử lý. Điểm và suất quà đang được giữ.',
          ),
          Wrap(
            spacing: 8,
            children: [
              for (final (outcome, label) in [
                ('unknown', 'Mô phỏng chưa rõ kết quả'),
                ('issued', 'Mô phỏng cấp quà'),
                ('failed', 'Mô phỏng thất bại cuối'),
              ])
                OutlinedButton(
                  onPressed: busy
                      ? null
                      : () => _simulateCallback(giftId, outcome),
                  child: Text(label),
                ),
            ],
          ),
        ],
        if (status == 'issued')
          OutlinedButton(
            onPressed: busy
                ? null
                : () => Navigator.of(context).pushNamed<void>(
                    ComplaintsScreen.createRoute,
                    arguments: (id: giftId, title: gift['title'] as String),
                  ),
            child: const Text('Khiếu nại quà này'),
          ),
      ],
    );
  }
}

class _GiftDetails extends StatefulWidget {
  const _GiftDetails({
    required this.api,
    required this.session,
    required this.giftId,
    required this.onCopyCode,
  });

  final Dio api;
  final AuthSession session;
  final String giftId;
  final ValueChanged<String> onCopyCode;

  @override
  State<_GiftDetails> createState() => _GiftDetailsState();
}

class _GiftDetailsState extends State<_GiftDetails> {
  late Future<Map<String, dynamic>> _details = _load();

  Future<Map<String, dynamic>> _load({String? deliveryStatus}) async {
    final path = '/rewards/my-gifts/${widget.giftId}';
    final response = await widget.session.authorized(
      (options) => deliveryStatus == null
          ? widget.api.get<Map<String, dynamic>>(path, options: options)
          : widget.api.post<Map<String, dynamic>>(
              '$path/mock-delivery',
              data: {'status': deliveryStatus},
              options: options,
            ),
    );
    return response.data!;
  }

  void _reload({String? deliveryStatus}) {
    final details = _load(deliveryStatus: deliveryStatus);
    setState(() {
      _details = details;
    });
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<Map<String, dynamic>>(
    future: _details,
    builder: (context, snapshot) {
      final loading = snapshot.connectionState == ConnectionState.waiting;
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 8,
        children: [
          if (loading) const LinearProgressIndicator(),
          if (!loading && snapshot.hasError) ...[
            const Text('Không thể tải chi tiết quà.'),
            TextButton(
              onPressed: _reload,
              child: const Text('Thử lại'),
            ),
          ] else if (snapshot.data case final gift?)
            if (gift['delivery'] case final Map<String, dynamic> delivery)
              ..._delivery(delivery, loading)
            else ...[
              ..._giftCode(context, gift, widget.onCopyCode),
              Text(gift['instructions'] as String),
            ],
        ],
      );
    },
  );

  List<Widget> _delivery(Map<String, dynamic> delivery, bool loading) {
    final timeline = (delivery['timeline'] as List)
        .cast<Map<String, dynamic>>();
    final status = delivery['status'];
    final currentLabel = timeline.firstWhere(
      (step) => step['status'] == status,
    )['label'];
    final next = switch (status) {
      'preparing' => ('shipping', 'Mô phỏng đang giao'),
      'shipping' => ('delivered', 'Mô phỏng đã giao'),
      _ => null,
    };
    return [
      const Text('Địa chỉ kiểm thử'),
      Text(delivery['address'] as String),
      const Text('Tiến độ giao hàng mẫu'),
      Text('Hiện tại: $currentLabel'),
      for (final step in timeline)
        Row(
          spacing: 8,
          children: [
            Icon(
              step['reached'] == true
                  ? Icons.check_circle_outline
                  : Icons.radio_button_unchecked,
              size: 18,
              semanticLabel: step['reached'] == true
                  ? 'Đã đến bước'
                  : 'Chưa đến bước',
            ),
            Text(step['label'] as String),
          ],
        ),
      if (next case (final target, final label))
        OutlinedButton(
          onPressed: loading
              ? null
              : () => _reload(deliveryStatus: target),
          child: Text(label),
        ),
    ];
  }
}

List<Widget> _giftCode(
  BuildContext context,
  Map<String, dynamic> gift,
  ValueChanged<String> onCopyCode,
) {
  final code = gift['code'] as String;
  return [
    Text(_expiryLabel(context, DateTime.parse(gift['expiresAt'] as String))),
    SelectableText(code),
    OutlinedButton.icon(
      onPressed: () => onCopyCode(code),
      icon: const Icon(Icons.copy),
      label: const Text('Sao chép mã'),
    ),
  ];
}

class _RewardCard extends StatelessWidget {
  const _RewardCard({required this.title, required this.children});

  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Card(
    child: Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 8,
        children: [
          Text(title, style: Theme.of(context).textTheme.titleMedium),
          ...children,
        ],
      ),
    ),
  );
}

class _Reward {
  _Reward(Map<String, dynamic> json)
    : id = json['id'] as String,
      kind = json['kind'] as String? ?? 'voucher',
      title = json['title'] as String,
      terms = json['terms'] as String,
      pointsCost = json['pointsCost'] as int,
      stock = json['stock'] as int,
      expiresAt = DateTime.parse(json['expiresAt'] as String),
      expired = json['expired'] as bool;

  final String id;
  final String kind;
  final String title;
  final String terms;
  final int pointsCost;
  final int stock;
  final DateTime expiresAt;
  final bool expired;

  String? unavailableReason(int available) {
    if (expired) return 'Quà đã hết hạn.';
    if (stock == 0) return 'Quà đã hết hàng.';
    if (available < pointsCost) return 'Bạn chưa đủ điểm khả dụng.';
    return null;
  }
}

String _expiryLabel(BuildContext context, DateTime expiresAt) {
  final end = expiresAt.toLocal();
  final time = MaterialLocalizations.of(
    context,
  ).formatTimeOfDay(TimeOfDay.fromDateTime(end), alwaysUse24HourFormat: true);
  return 'Hạn dùng ${end.day}/${end.month}/${end.year} · $time';
}
