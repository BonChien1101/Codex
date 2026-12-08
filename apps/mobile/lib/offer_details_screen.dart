import 'package:dio/dio.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:video_player/video_player.dart';

import 'account_panel.dart';
import 'affiliate_purchase_screen.dart';
import 'auth_session.dart';
import 'browse_screen.dart';
import 'daily_missions_screen.dart';
import 'deal_shares_screen.dart';
import 'home_catalog.dart';
import 'sale_clock_screen.dart';

class OfferDetailsScreen extends StatefulWidget {
  const OfferDetailsScreen({
    super.key,
    required this.api,
    required this.offerId,
    required this.session,
  });

  final Dio api;
  final String offerId;
  final AuthSession session;

  static String location(String offerId) =>
      '/offers/${Uri.encodeComponent(offerId)}';

  static Future<void> open(BuildContext context, String offerId) async {
    await Navigator.of(context).pushNamed<void>(location(offerId));
  }

  @override
  State<OfferDetailsScreen> createState() => _OfferDetailsScreenState();
}

class _OfferDetailsScreenState extends State<OfferDetailsScreen> {
  late Future<_OfferDetails> _request = _load();
  Object? _recordedAccount;
  _DealMissionFeedback? _missionFeedback;
  bool _offerLoaded = false;

  @override
  void initState() {
    super.initState();
    widget.session.addListener(_onSessionChanged);
  }

  @override
  void dispose() {
    widget.session.removeListener(_onSessionChanged);
    super.dispose();
  }

  void _onSessionChanged() {
    final account = widget.session.account;
    if (account == null) {
      _recordedAccount = null;
      if (_missionFeedback != null && mounted) {
        setState(() => _missionFeedback = null);
      }
      return;
    }
    if (_offerLoaded) {
      _recordDealViewIfSignedIn();
    }
  }

  Future<_OfferDetails> _load() async {
    final response = await widget.api.get<Map<String, dynamic>>(
      '/offers/${Uri.encodeComponent(widget.offerId)}',
    );
    final details = _OfferDetails.fromJson(response.data!);
    _offerLoaded = true;
    _recordedAccount = null;
    _recordDealViewIfSignedIn();
    return details;
  }

  Future<void> _recordDealViewIfSignedIn() async {
    final account = widget.session.account;
    if (account == null || widget.session.status != SessionStatus.ready) return;
    if (identical(_recordedAccount, account)) return;
    _recordedAccount = account;
    try {
      final response = await widget.session.authorized(
        (options) => widget.api.post<Map<String, dynamic>>(
          '/loyalty/missions/deal-views',
          data: {'offerId': widget.offerId},
          options: options,
        ),
      );
      if (!mounted || !identical(_recordedAccount, account)) return;
      final data = response.data;
      if (data == null || data['hasDealMissionToday'] != true) return;
      final feedback = _DealMissionFeedback.fromJson(data);
      if (feedback != null) {
        setState(() => _missionFeedback = feedback);
      }
    } catch (_) {
      // Deal view tracking is non-blocking when mission endpoints are unavailable.
    }
  }

  Future<void> _reload() async {
    final next = _load();
    setState(() {
      _request = next;
    });
    try {
      await next;
    } catch (_) {
      // Errors are rendered by FutureBuilder.
    }
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<_OfferDetails>(
      future: _request,
      builder: (context, snapshot) => BrowseScreen(
        title: 'Chi tiết ưu đãi',
        onRefresh: _reload,
        actions: [
          IconButton(
            tooltip: 'Làm mới chi tiết ưu đãi',
            onPressed: _reload,
            icon: const Icon(Icons.refresh),
          ),
        ],
        children: _content(snapshot),
      ),
    );
  }

  List<Widget> _content(AsyncSnapshot<_OfferDetails> snapshot) {
    if (snapshot.connectionState != ConnectionState.done) {
      return const [Text('Đang tải chi tiết…'), LinearProgressIndicator()];
    }
    final error = snapshot.error;
    if (error is DioException && error.response?.statusCode == 404) {
      return const [Text('Không tìm thấy ưu đãi này.')];
    }
    if (snapshot.hasError) {
      return [
        const Text('Không thể tải chi tiết ưu đãi.'),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton(
            onPressed: () => setState(() => _request = _load()),
            child: const Text('Thử lại'),
          ),
        ),
      ];
    }

    final details = snapshot.requireData;
    final offer = details.offer;
    final terms = details.terms;
    final imageAsset = details.imageAsset;
    final videoAsset = details.videoAsset;
    final end = offer.expiresAt.toLocal();
    final time = MaterialLocalizations.of(
      context,
    ).formatTimeOfDay(TimeOfDay.fromDateTime(end), alwaysUse24HourFormat: true);
    final status = offer.expired ? 'Đã hết hạn' : 'Còn hạn';
    final price = offer.priceLabel;
    final code = offer.expired ? null : offer.voucherCode;
    final textTheme = Theme.of(context).textTheme;

    return [
      Text(offer.title, style: textTheme.headlineSmall),
      const SizedBox(height: 8),
      Text(details.source),
      const SizedBox(height: 8),
      Text(offer.description),
      if (price != null) Text(price, style: textTheme.titleMedium),
      Text('$status · ${end.day}/${end.month}/${end.year} · $time'),
      if (terms != null) ...[
        const SizedBox(height: 16),
        Text('Điều kiện sử dụng', style: textTheme.titleMedium),
        Text(terms),
      ],
      if (code != null) ...[
        const SizedBox(height: 16),
        Wrap(
          spacing: 12,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Text(code, style: textTheme.titleMedium),
            OutlinedButton.icon(
              icon: const Icon(Icons.copy),
              label: const Text('Sao chép mã'),
              onPressed: () => _copyCode(code),
            ),
          ],
        ),
      ],
      if (imageAsset != null) ...[
        const SizedBox(height: 16),
        ClipRRect(
          borderRadius: BorderRadius.circular(12),
          child: Image.asset(
            imageAsset,
            semanticLabel: 'Ảnh ${offer.title}',
            errorBuilder: (context, error, stackTrace) =>
                const Text('Không thể tải ảnh ưu đãi.'),
          ),
        ),
      ],
      if (videoAsset != null)
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            icon: const Icon(Icons.play_circle_outline),
            label: const Text('Xem video'),
            onPressed: () => showDialog<void>(
              context: context,
              builder: (context) => _OfferVideo(asset: videoAsset),
            ),
          ),
        ),
      if (_missionFeedback case final feedback?) ...[
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(feedback.message),
                Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton(
                    onPressed: () => Navigator.of(
                      context,
                    ).pushNamed<void>(DailyMissionsScreen.route),
                    child: const Text('Xem nhiệm vụ'),
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
      if (details.hasAffiliateLink &&
          offer.kind == OfferKind.deal &&
          !offer.expired)
        FilledButton(
          onPressed: () =>
              AffiliatePurchaseScreen.open(context, offerId: offer.id),
          child: const Text('Mua tích điểm'),
        ),
      if (offer.kind == OfferKind.deal && !offer.expired) ...[
        OutlinedButton.icon(
          onPressed: () => Navigator.of(context).pushNamed<void>(
            DealSharesScreen.location(offerId: offer.id),
          ),
          icon: const Icon(Icons.share_outlined),
          label: const Text('Chia sẻ nhận thưởng'),
        ),
        OutlinedButton.icon(
          onPressed: () =>
              Navigator.of(context)
                  .pushNamed<void>(SaleClockScreen.route, arguments: offer),
          icon: const Icon(Icons.add_alarm),
          label: const Text('Nhắc giờ săn sale'),
        ),
      ],
      const Divider(height: 32),
      AccountPanel(session: widget.session),
    ];
  }

  Future<void> _copyCode(String code) async {
    String message;
    try {
      await Clipboard.setData(ClipboardData(text: code));
      message = 'Đã sao chép mã $code.';
    } catch (_) {
      message = 'Không thể sao chép mã. Vui lòng thử lại.';
    }
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }
}

class _OfferDetails {
  _OfferDetails.fromJson(Map<String, dynamic> json)
    : offer = HomeOffer.fromJson(json),
      source = '${json['marketplaceName']} · ${json['categoryName']}',
      terms = json['terms'] as String?,
      imageAsset = json['imageAsset'] as String?,
      videoAsset = json['videoAsset'] as String?,
      hasAffiliateLink = json['hasAffiliateLink'] == true;

  final HomeOffer offer;
  final String source;
  final String? terms;
  final String? imageAsset;
  final String? videoAsset;
  final bool hasAffiliateLink;
}

class _DealMissionFeedback {
  const _DealMissionFeedback(this.message);

  static _DealMissionFeedback? fromJson(Map<String, dynamic> data) {
    final updates = (data['updates'] as List? ?? const [])
        .cast<Map<String, dynamic>>();
    if (updates.isEmpty) return null;
    final primary = updates.first;
    final title = primary['title'] as String;
    final progress = primary['progressCount'] as int;
    final target = primary['targetCount'] as int;
    final awarded = primary['awardedPoints'] as int? ?? 0;
    final outcome = primary['outcome'] as String;
    final message = switch (outcome) {
      'completed' =>
        'Nhiệm vụ hoàn thành: $title · Tiến độ $progress/$target · +$awarded điểm khả dụng.',
      'progressed' =>
        'Tiến độ nhiệm vụ: $title · $progress/$target (chưa đủ điều kiện nhận thưởng).',
      'duplicate_event' =>
        'Sự kiện lặp: Deal này đã được ghi nhận ($progress/$target), không cộng thêm tiến độ.',
      'already_completed' =>
        'Nhiệm vụ $title đã hoàn thành ($progress/$target), không cộng thêm điểm thưởng.',
      'offer_expired' =>
        'Deal đã hết hạn nên không tính vào tiến độ nhiệm vụ ($progress/$target).',
      'not_a_deal' =>
        'Mã voucher không tính lượt xem deal cho nhiệm vụ ($progress/$target).',
      'expired' =>
        'Nhiệm vụ $title đã hết hạn ($progress/$target).',
      _ => 'Tiến độ nhiệm vụ $title: $progress/$target.',
    };
    return _DealMissionFeedback(message);
  }

  final String message;
}

class _OfferVideo extends StatefulWidget {
  const _OfferVideo({required this.asset});

  final String asset;

  @override
  State<_OfferVideo> createState() => _OfferVideoState();
}

class _OfferVideoState extends State<_OfferVideo> {
  late final _controller = VideoPlayerController.asset(widget.asset);
  late final _initialization = _controller.initialize();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Video ưu đãi'),
      content: SizedBox(
        width: 480,
        child: FutureBuilder<void>(
          future: _initialization,
          builder: (context, snapshot) {
            if (snapshot.hasError) return const Text('Không thể mở video.');
            if (snapshot.connectionState != ConnectionState.done) {
              return const LinearProgressIndicator();
            }
            return ValueListenableBuilder<VideoPlayerValue>(
              valueListenable: _controller,
              builder: (context, value, child) {
                if (value.hasError) return const Text('Không thể phát video.');
                return Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    AspectRatio(
                      aspectRatio: value.aspectRatio,
                      child: VideoPlayer(_controller),
                    ),
                    IconButton(
                      tooltip: value.isPlaying ? 'Tạm dừng' : 'Phát video',
                      icon: Icon(
                        value.isPlaying ? Icons.pause : Icons.play_arrow,
                      ),
                      onPressed: value.isPlaying
                          ? _controller.pause
                          : _controller.play,
                    ),
                  ],
                );
              },
            );
          },
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Đóng'),
        ),
      ],
    );
  }
}
