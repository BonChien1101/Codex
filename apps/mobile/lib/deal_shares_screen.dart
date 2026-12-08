import 'package:dio/dio.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import 'affiliate_purchase_screen.dart';
import 'auth_session.dart';
import 'browse_screen.dart';
import 'demo_auth_dialog.dart';
import 'offer_details_screen.dart';
import 'points_wallet_screen.dart';
import 'price_format.dart';
import 'referrals_screen.dart';

class DealSharesScreen extends StatelessWidget {
  const DealSharesScreen({
    super.key,
    required this.api,
    required this.session,
    this.initialCampaignKey,
    this.initialOfferId,
    this.initialShareCode,
  });

  static const route = '/loyalty/deal-shares';

  static String location({String? campaignKey, String? offerId}) {
    final params = <String, String>{
      if (campaignKey != null && campaignKey.isNotEmpty)
        'campaign': campaignKey,
      if (offerId != null && offerId.isNotEmpty) 'offer': offerId,
    };
    return Uri(
      path: route,
      queryParameters: params.isEmpty ? null : params,
    ).toString();
  }

  static String shareOpenLocation(String code) =>
      '/share/${Uri.encodeComponent(code)}';

  final Dio api;
  final AuthSession session;
  final String? initialCampaignKey;
  final String? initialOfferId;
  final String? initialShareCode;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: session,
    builder: (context, _) {
      if (session.status == SessionStatus.restoring) {
        return const BrowseScreen(
          title: 'Chia sẻ deal & Bảng vàng',
          children: [
            Text('Đang khôi phục phiên…'),
            SizedBox(height: 8),
            LinearProgressIndicator(),
          ],
        );
      }
      if (session.status == SessionStatus.restoreFailed) {
        return BrowseScreen(
          title: 'Chia sẻ deal & Bảng vàng',
          children: [
            const Text('Không thể khôi phục phiên.'),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                onPressed: session.restore,
                child: const Text('Thử lại'),
              ),
            ),
          ],
        );
      }
      final account = session.account;
      if (account == null || session.status != SessionStatus.ready) {
        final shareCode = initialShareCode;
        return BrowseScreen(
          title: 'Chia sẻ deal & Bảng vàng',
          children: [
            Text(
              shareCode != null
                  ? 'Bạn đang mở liên kết chia sẻ deal $shareCode. Đăng nhập để ghi nhận lượt mở và mua tích điểm.'
                  : 'Đăng nhập để tạo hoặc mở liên kết chia sẻ deal, nhận điểm thưởng và xem Bảng vàng chiến dịch.',
            ),
            const SizedBox(height: 12),
            Align(
              alignment: Alignment.centerLeft,
              child: FilledButton(
                onPressed: () => showDialog<void>(
                  context: context,
                  barrierDismissible: false,
                  builder: (context) => DemoAuthDialog(
                    title: 'Đăng nhập thử',
                    failureMessage:
                        'Đăng nhập thất bại. Hãy chọn lại tài khoản.',
                    onVerify: session.signIn,
                  ),
                ),
                child: const Text('Đăng nhập thử'),
              ),
            ),
          ],
        );
      }
      return _AccountDealShares(
        key: ObjectKey((account, initialShareCode)),
        api: api,
        session: session,
        initialCampaignKey: initialCampaignKey,
        initialOfferId: initialOfferId,
        initialShareCode: initialShareCode,
      );
    },
  );
}

class _AccountDealShares extends StatefulWidget {
  const _AccountDealShares({
    super.key,
    required this.api,
    required this.session,
    this.initialCampaignKey,
    this.initialOfferId,
    this.initialShareCode,
  });

  final Dio api;
  final AuthSession session;
  final String? initialCampaignKey;
  final String? initialOfferId;
  final String? initialShareCode;

  @override
  State<_AccountDealShares> createState() => _AccountDealSharesState();
}

class _AccountDealSharesState extends State<_AccountDealShares> {
  final _createCodeController = TextEditingController();
  final _openLinkController = TextEditingController();
  final _initialOpenRequestId = const Uuid().v4();

  _DealSharesOverview? _state;
  String? _selectedCampaignKey;
  String? _selectedOfferId;
  String? _createFeedback;
  String? _openFeedback;
  bool _loading = true;
  bool _hasError = false;
  bool _creatingLink = false;
  bool _openingLink = false;
  bool _handledInitialShareCode = false;
  int _loadGeneration = 0;

  @override
  void initState() {
    super.initState();
    _selectedCampaignKey = widget.initialCampaignKey;
    _selectedOfferId = widget.initialOfferId;
    final initialShareCode = widget.initialShareCode;
    if (initialShareCode != null && initialShareCode.trim().isNotEmpty) {
      _handledInitialShareCode = true;
      _openLinkController.text = initialShareCode.trim();
      _openInitialShare(initialShareCode.trim());
    } else {
      _load();
    }
  }

  @override
  void dispose() {
    _createCodeController.dispose();
    _openLinkController.dispose();
    super.dispose();
  }

  void _syncSelectedOffer(_DealSharesOverview next) {
    final deals = next.shareableDeals;
    if (deals.isEmpty) {
      _selectedOfferId = null;
      return;
    }
    if (_selectedOfferId != null &&
        deals.any((deal) => deal.id == _selectedOfferId)) {
      return;
    }
    _selectedOfferId = deals.first.id;
  }

  Future<void> _openInitialShare(String codeOrUrl) async {
    final generation = ++_loadGeneration;
    setState(() {
      _loading = true;
      _hasError = false;
    });
    try {
      final response = await widget.session.authorized(
        (options) => widget.api.post<Map<String, dynamic>>(
          '/loyalty/deal-shares/open',
          data: {
            'codeOrUrl': codeOrUrl,
            'requestId': _initialOpenRequestId,
          },
          options: options,
        ),
      );
      if (!mounted || generation != _loadGeneration) return;
      final data = response.data!;
      final next = _DealSharesOverview.fromJson(data);
      final reason = data['reason'] as String? ?? 'Đã xử lý liên kết chia sẻ.';
      setState(() {
        _state = next;
        _selectedCampaignKey = next.campaign.key;
        _syncSelectedOffer(next);
        _openFeedback = reason;
        _loading = false;
      });
      if (data['eligible'] == true) {
        _openLinkController.clear();
      }
    } catch (_) {
      if (!mounted || generation != _loadGeneration) return;
      setState(() {
        _hasError = true;
        _loading = false;
      });
    }
  }

  Future<void> _load({String? campaignKey}) async {
    final targetCampaign = campaignKey ?? _selectedCampaignKey;
    final generation = ++_loadGeneration;
    setState(() {
      _loading = true;
      _hasError = false;
    });
    try {
      final response = await widget.session.authorized(
        (options) => widget.api.get<Map<String, dynamic>>(
          '/loyalty/deal-shares',
          queryParameters: {
            if (targetCampaign != null && targetCampaign.isNotEmpty)
              'campaign': targetCampaign,
          },
          options: options,
        ),
      );
      if (!mounted || generation != _loadGeneration) return;
      final next = _DealSharesOverview.fromJson(response.data!);
      setState(() {
        _state = next;
        _selectedCampaignKey = next.campaign.key;
        _syncSelectedOffer(next);
        _loading = false;
      });
    } catch (_) {
      if (!mounted || generation != _loadGeneration) return;
      setState(() {
        _hasError = true;
        _loading = false;
      });
    }
  }

  Future<void> _retryInitialOrLoad() {
    final initialCode = widget.initialShareCode;
    if (_state == null &&
        initialCode != null &&
        initialCode.trim().isNotEmpty &&
        _handledInitialShareCode) {
      return _openInitialShare(initialCode.trim());
    }
    return _load();
  }

  Future<void> _selectCampaign(String campaignKey) async {
    if (_loading || _creatingLink || _openingLink) return;
    setState(() {
      _selectedCampaignKey = campaignKey;
      _createFeedback = null;
    });
    await _load(campaignKey: campaignKey);
  }

  Future<void> _openAndReload(String routeName) async {
    await Navigator.of(context).pushNamed<void>(routeName);
    if (mounted) await _load();
  }

  String? _extractErrorMessage(DioException error) =>
      switch (error.response?.data) {
        {'message': final String text} => text,
        {'message': final List<dynamic> items} when items.isNotEmpty =>
          items.first.toString(),
        _ => null,
      };

  Future<void> _createLink() async {
    if (_creatingLink || _openingLink || _loading) return;
    final offerId = _selectedOfferId;
    if (offerId == null) {
      const msg = 'Chưa có deal còn hạn để tạo liên kết chia sẻ.';
      setState(() => _createFeedback = msg);
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(const SnackBar(content: Text(msg)));
      return;
    }
    final customCode = _createCodeController.text.trim();
    setState(() {
      _creatingLink = true;
      _createFeedback = null;
    });
    try {
      final response = await widget.session.authorized(
        (options) => widget.api.post<Map<String, dynamic>>(
          '/loyalty/deal-shares/links',
          data: {
            if (_selectedCampaignKey != null)
              'campaignKey': _selectedCampaignKey,
            'offerId': offerId,
            if (customCode.isNotEmpty) 'code': customCode,
          },
          options: options,
        ),
      );
      if (!mounted) return;
      final data = response.data!;
      final outcome = data['outcome'] as String;
      final reason =
          data['reason'] as String? ?? 'Đã xử lý yêu cầu tạo liên kết chia sẻ.';
      final next = _DealSharesOverview.fromJson(data);
      setState(() {
        _loadGeneration++;
        _state = next;
        _selectedCampaignKey = next.campaign.key;
        _syncSelectedOffer(next);
        _hasError = false;
        _createFeedback = reason;
      });
      if (outcome == 'created' || outcome == 'already_exists') {
        _createCodeController.clear();
      }
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(reason)));
    } on DioException catch (error) {
      if (!mounted) return;
      final message =
          _extractErrorMessage(error) ??
          'Không thể tạo liên kết chia sẻ lúc này. Hãy thử lại.';
      setState(() => _createFeedback = message);
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(message)));
    } catch (_) {
      if (!mounted) return;
      const message = 'Không thể tạo liên kết chia sẻ lúc này. Hãy thử lại.';
      setState(() => _createFeedback = message);
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(const SnackBar(content: Text(message)));
    } finally {
      if (mounted) setState(() => _creatingLink = false);
    }
  }

  Future<void> _openShareLink() async {
    if (_openingLink || _creatingLink || _loading) return;
    final raw = _openLinkController.text.trim();
    if (raw.isEmpty) {
      const msg = 'Hãy nhập mã hoặc dán liên kết chia sẻ deal trước khi mở.';
      setState(() => _openFeedback = msg);
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(const SnackBar(content: Text(msg)));
      return;
    }
    setState(() {
      _openingLink = true;
      _openFeedback = null;
    });
    try {
      final response = await widget.session.authorized(
        (options) => widget.api.post<Map<String, dynamic>>(
          '/loyalty/deal-shares/open',
          data: {'codeOrUrl': raw},
          options: options,
        ),
      );
      if (!mounted) return;
      final data = response.data!;
      final eligible = data['eligible'] == true;
      final reason =
          data['reason'] as String? ?? 'Đã xử lý liên kết chia sẻ deal.';
      final next = _DealSharesOverview.fromJson(data);
      setState(() {
        _loadGeneration++;
        _state = next;
        _selectedCampaignKey = next.campaign.key;
        _syncSelectedOffer(next);
        _hasError = false;
        _openFeedback = reason;
      });
      if (eligible) {
        _openLinkController.clear();
      }
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(reason)));
    } on DioException catch (error) {
      if (!mounted) return;
      final message =
          _extractErrorMessage(error) ??
          'Không thể mở liên kết chia sẻ lúc này. Hãy thử lại.';
      setState(() => _openFeedback = message);
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(message)));
    } catch (_) {
      if (!mounted) return;
      const message = 'Không thể mở liên kết chia sẻ lúc này. Hãy thử lại.';
      setState(() => _openFeedback = message);
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(const SnackBar(content: Text(message)));
    } finally {
      if (mounted) setState(() => _openingLink = false);
    }
  }

  Future<void> _copyText(String value, String message) async {
    await Clipboard.setData(ClipboardData(text: value));
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    final busy = _loading || _creatingLink || _openingLink;
    final state = _state;
    return BrowseScreen(
      title: 'Chia sẻ deal & Bảng vàng',
      onRefresh: _load,
      actions: [
        TextButton(
          onPressed: busy
              ? null
              : () => _openAndReload(ReferralsScreen.route),
          child: const Text('Giới thiệu bạn bè'),
        ),
        TextButton(
          onPressed: busy
              ? null
              : () => _openAndReload(PointsWalletScreen.route),
          child: const Text('Mở Ví điểm'),
        ),
        IconButton(
          tooltip: 'Làm mới chia sẻ deal',
          onPressed: busy ? null : _load,
          icon: const Icon(Icons.refresh),
        ),
      ],
      children: [
        if (busy) const LinearProgressIndicator(),
        if (_hasError && state == null && !_loading) ...[
          const Text('Không thể tải thông tin chia sẻ deal và Bảng vàng.'),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              onPressed: _retryInitialOrLoad,
              child: const Text('Thử lại'),
            ),
          ),
        ] else if (state != null)
          ..._buildContent(context, state, busy: busy),
      ],
    );
  }

  List<Widget> _buildContent(
    BuildContext context,
    _DealSharesOverview state, {
    required bool busy,
  }) {
    final heading = Theme.of(context).textTheme.titleLarge;
    final subheading = Theme.of(context).textTheme.titleMedium;
    final campaign = state.campaign;
    final summary = state.mySummary;

    return [
      Text('Chiến dịch chia sẻ deal', style: subheading),
      const SizedBox(height: 8),
      Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          for (final item in state.campaigns)
            ChoiceChip(
              key: ValueKey('deal-share-campaign-${item.key}'),
              label: Text(
                '${item.title} (${item.enabled ? 'Đang bật' : 'Đang tắt'})',
              ),
              selected: item.key == campaign.key,
              onSelected: busy
                  ? null
                  : (selected) {
                      if (selected && item.key != campaign.key) {
                        _selectCampaign(item.key);
                      }
                    },
            ),
        ],
      ),
      const SizedBox(height: 12),
      Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '${campaign.title} · Thể lệ v${campaign.ruleVersion}',
                style: heading,
              ),
              const SizedBox(height: 4),
              Text(
                campaign.enabled
                    ? 'Trạng thái chiến dịch: Đang bật'
                    : 'Trạng thái chiến dịch: Đang tắt',
                style: subheading,
              ),
              const SizedBox(height: 4),
              Text(campaign.description),
              const SizedBox(height: 6),
              Text(
                'Ngày chiến dịch: ${_formatDate(campaign.today)} · '
                'Múi giờ: ${campaign.timeZone}',
              ),
              const SizedBox(height: 4),
              Text(
                'Điều kiện tính thưởng: Người nhận khác người chia sẻ mở link khi chiến dịch đang bật '
                'và hoàn thành đơn đối soát duyệt từ ${campaign.minOrderPoints} điểm '
                'trong ${_formatWindow(campaign.attributionHours)}.',
              ),
              const SizedBox(height: 4),
              Text(
                'Mức thưởng người chia sẻ: +${campaign.sharerRewardPoints} điểm khả dụng / đơn đủ điều kiện '
                '(tối đa ${campaign.maxRewardedOrdersPerSharer} đơn/chiến dịch)',
              ),
              const SizedBox(height: 4),
              Text('Số dư khả dụng: ${state.availablePoints} điểm'),
              const SizedBox(height: 4),
              Text(
                'Thành tích của bạn: '
                '${summary.rank != null ? 'Hạng #${summary.rank}' : 'Chưa xếp hạng'} · '
                'Lượt mở link: ${summary.openCount} · '
                'Đơn chờ đối soát: ${summary.pendingOrders} · '
                'Đơn đủ điều kiện: ${summary.qualifyingOrders} · '
                'Điểm thưởng: +${summary.earnedPoints} điểm',
              ),
              if (campaign.sampleDisabledCode case final sampleCode?)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(
                    'Mã chia sẻ mẫu của chiến dịch đang tắt để kiểm tra: $sampleCode',
                  ),
                ),
            ],
          ),
        ),
      ),
      const SizedBox(height: 16),
      Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Tạo liên kết chia sẻ deal', style: subheading),
              const SizedBox(height: 6),
              const Text(
                'Chọn một deal còn hạn để cấp liên kết chia sẻ theo chiến dịch đang chọn. '
                'Lượt người nhận mở link được thống kê tách riêng khỏi đơn mua đủ điều kiện.',
              ),
              const SizedBox(height: 10),
              if (state.shareableDeals.isEmpty)
                const Text('Hiện chưa có deal còn hạn để chia sẻ.')
              else
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final deal in state.shareableDeals)
                      ChoiceChip(
                        key: ValueKey('deal-share-offer-${deal.id}'),
                        label: Text(
                          '${deal.title} (${deal.marketplaceName} · ${formatPriceVnd(deal.priceVnd)})',
                        ),
                        selected: deal.id == _selectedOfferId,
                        onSelected: busy
                            ? null
                            : (_) => setState(() => _selectedOfferId = deal.id),
                      ),
                  ],
                ),
              const SizedBox(height: 12),
              TextField(
                key: const ValueKey('deal-share-create-code-input'),
                controller: _createCodeController,
                enabled: !busy,
                textCapitalization: TextCapitalization.characters,
                decoration: const InputDecoration(
                  labelText:
                      'Mã chia sẻ tùy chọn (để trống để hệ thống cấp tự động)',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 10),
              FilledButton.icon(
                key: const ValueKey('deal-share-create-button'),
                onPressed: busy ? null : _createLink,
                icon: const Icon(Icons.add_link),
                label: const Text('Tạo link chia sẻ'),
              ),
              if (_createFeedback case final feedback?)
                Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: Text(
                    feedback,
                    key: const ValueKey('deal-share-create-feedback'),
                  ),
                ),
              if (state.myLinks.isNotEmpty) ...[
                const Divider(height: 24),
                Text('Liên kết chia sẻ của bạn', style: subheading),
                const SizedBox(height: 8),
                for (final link in state.myLinks)
                  Card(
                    key: ValueKey('my-share-link-${link.code}'),
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${link.offerTitle} · ${link.marketplaceName}',
                            style: subheading,
                          ),
                          const SizedBox(height: 4),
                          SelectableText('Mã chia sẻ: ${link.code}'),
                          SelectableText(link.shareUrl),
                          const SizedBox(height: 6),
                          Text(
                            'Lượt mở link: ${link.openCount} (${link.uniqueOpeners} người mở) · '
                            'Đơn chờ đối soát: ${link.pendingOrders} · '
                            'Đơn đủ điều kiện: ${link.qualifyingOrders} · '
                            'Không đạt/hoàn: ${link.ineligibleOrders} · '
                            'Điểm thưởng: +${link.earnedPoints} điểm',
                          ),
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: [
                              OutlinedButton.icon(
                                onPressed: busy
                                    ? null
                                    : () => _copyText(
                                        link.shareUrl,
                                        'Đã sao chép link chia sẻ ${link.code}.',
                                      ),
                                icon: const Icon(Icons.link),
                                label: const Text('Sao chép link chia sẻ'),
                              ),
                              OutlinedButton.icon(
                                onPressed: busy
                                    ? null
                                    : () => _copyText(
                                        link.code,
                                        'Đã sao chép mã chia sẻ ${link.code}.',
                                      ),
                                icon: const Icon(Icons.copy_outlined),
                                label: const Text('Sao chép mã chia sẻ'),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ],
          ),
        ),
      ),
      const SizedBox(height: 16),
      Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Mở link chia sẻ nhận deal', style: subheading),
              const SizedBox(height: 6),
              const Text(
                'Dán đường dẫn chia sẻ (hoặc mã chia sẻ từ bạn bè) để ghi nhận lượt mở liên kết '
                'và chuyển sang tạo đơn mua tích điểm gắn với chiến dịch.',
              ),
              const SizedBox(height: 10),
              TextField(
                key: const ValueKey('deal-share-open-input'),
                controller: _openLinkController,
                enabled: !busy,
                onSubmitted: (_) => _openShareLink(),
                decoration: const InputDecoration(
                  labelText: 'Nhập mã hoặc dán link chia sẻ deal',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 10),
              FilledButton(
                key: const ValueKey('deal-share-open-button'),
                onPressed: busy ? null : _openShareLink,
                child: const Text('Mở link chia sẻ'),
              ),
              if (_openFeedback case final feedback?)
                Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: Text(
                    feedback,
                    key: const ValueKey('deal-share-open-feedback'),
                  ),
                ),
              if (state.openedShares.isNotEmpty) ...[
                const Divider(height: 24),
                Text('Deal đã mở từ link chia sẻ', style: subheading),
                const SizedBox(height: 8),
                for (final open in state.openedShares)
                  Card(
                    key: ValueKey('opened-share-${open.id}'),
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${open.offerTitle} · ${open.marketplaceName}',
                            style: subheading,
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Người chia sẻ: ${open.sharerDisplayName} · '
                            'Mã ${open.linkCode} · Thể lệ v${open.ruleVersion} (đã khóa)',
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Ngưỡng đơn hợp lệ: từ ${open.minOrderPoints} điểm duyệt · '
                            'Hạn ghi nhận: ${_formatInstant(open.expiresAt)}',
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Đơn đã đặt từ lượt mở này: ${open.orderCount} '
                            '(đơn đủ điều kiện: ${open.qualifiedOrderCount})',
                          ),
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: [
                              FilledButton.tonal(
                                key: ValueKey('buy-shared-deal-${open.id}'),
                                onPressed: busy
                                    ? null
                                    : () => _openAndReload(
                                        AffiliatePurchaseScreen.location(
                                          offerId: open.offerId,
                                          shareOpenId: open.id,
                                        ),
                                      ),
                                child: const Text('Mua deal qua link chia sẻ'),
                              ),
                              TextButton(
                                onPressed: busy
                                    ? null
                                    : () => _openAndReload(
                                        OfferDetailsScreen.location(
                                          open.offerId,
                                        ),
                                      ),
                                child: const Text('Xem chi tiết deal'),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ],
          ),
        ),
      ),
      const SizedBox(height: 20),
      Text('Bảng vàng · ${campaign.title}', style: heading),
      const SizedBox(height: 4),
      const Text(
        'Xếp hạng theo số đơn đủ điều kiện đã đối soát duyệt và điểm thưởng thực nhận '
        '(lượt mở link và đơn đang chờ đối soát được tách riêng).',
      ),
      const SizedBox(height: 8),
      if (state.leaderboard.isEmpty)
        const Text(
          'Chưa có thành viên nào tạo liên kết chia sẻ trong chiến dịch này.',
        )
      else
        for (final entry in state.leaderboard)
          Card(
            key: ValueKey('leaderboard-rank-${entry.rank}'),
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Hạng #${entry.rank} · ${entry.displayName}'
                    '${entry.isCurrentUser ? ' (Bạn)' : ''}',
                    style: subheading,
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Đơn đủ điều kiện: ${entry.qualifyingOrders} · '
                    'Điểm thưởng: +${entry.earnedPoints} điểm khả dụng',
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Đơn chờ đối soát: ${entry.pendingOrders} · '
                    'Không đạt/hoàn: ${entry.ineligibleOrders} · '
                    'Lượt mở link: ${entry.openCount}',
                  ),
                ],
              ),
            ),
          ),
      const SizedBox(height: 20),
      Text('Tiến độ & đối soát đơn từ link của bạn', style: heading),
      const SizedBox(height: 8),
      if (state.mySharedOrders.isEmpty)
        const Text(
          'Chưa có đơn mua nào phát sinh từ liên kết chia sẻ của bạn trong chiến dịch này.',
        )
      else
        for (final order in state.mySharedOrders)
          Card(
            key: ValueKey('shared-order-${order.id}'),
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '${order.shareOrderCode} · ${order.offerTitle} (${order.marketplaceName})',
                    style: subheading,
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Người mua: ${order.buyerDisplayName} · '
                    'Đơn ${order.orderNumber} · Thể lệ v${order.ruleVersion}',
                  ),
                  const SizedBox(height: 4),
                  Text('Trạng thái: ${order.statusLabel}'),
                  if (order.lastNote case final note?)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text('Đối soát: $note'),
                    ),
                ],
              ),
            ),
          ),
    ];
  }
}

String _formatDate(String isoDate) {
  final parts = isoDate.split('-');
  if (parts.length != 3) return isoDate;
  return '${parts[2]}/${parts[1]}/${parts[0]}';
}

String _formatInstant(String isoInstant) {
  final parsed = DateTime.tryParse(isoInstant)?.toLocal();
  if (parsed == null) return isoInstant;
  String two(int value) => value.toString().padLeft(2, '0');
  return '${two(parsed.day)}/${two(parsed.month)}/${parsed.year} '
      '${two(parsed.hour)}:${two(parsed.minute)}';
}

String _formatWindow(int hours) {
  if (hours % 24 == 0) {
    final days = hours ~/ 24;
    return '$days ngày ($hours giờ)';
  }
  return '$hours giờ';
}

class _DealSharesOverview {
  _DealSharesOverview({
    required this.campaigns,
    required this.campaign,
    required this.availablePoints,
    required this.shareableDeals,
    required this.mySummary,
    required this.myLinks,
    required this.mySharedOrders,
    required this.openedShares,
    required this.leaderboard,
  });

  factory _DealSharesOverview.fromJson(Map<String, dynamic> data) {
    final rawCampaigns = (data['campaigns'] as List<dynamic>? ?? [])
        .cast<Map<String, dynamic>>();
    final selected = _ShareCampaign.fromJson(
      data['campaign'] as Map<String, dynamic>,
    );
    return _DealSharesOverview(
      campaigns: rawCampaigns.isEmpty
          ? [selected]
          : rawCampaigns.map(_ShareCampaign.fromJson).toList(),
      campaign: selected,
      availablePoints: data['availablePoints'] as int? ?? 0,
      shareableDeals: (data['shareableDeals'] as List<dynamic>? ?? [])
          .cast<Map<String, dynamic>>()
          .map(_ShareableDeal.fromJson)
          .toList(),
      mySummary: _MyShareSummary.fromJson(
        data['mySummary'] as Map<String, dynamic>? ?? const {},
      ),
      myLinks: (data['myLinks'] as List<dynamic>? ?? [])
          .cast<Map<String, dynamic>>()
          .map(_MyDealShareLink.fromJson)
          .toList(),
      mySharedOrders: (data['mySharedOrders'] as List<dynamic>? ?? [])
          .cast<Map<String, dynamic>>()
          .map(_SharedDealOrder.fromJson)
          .toList(),
      openedShares: (data['openedShares'] as List<dynamic>? ?? [])
          .cast<Map<String, dynamic>>()
          .map(_OpenedDealShare.fromJson)
          .toList(),
      leaderboard: (data['leaderboard'] as List<dynamic>? ?? [])
          .cast<Map<String, dynamic>>()
          .map(_LeaderboardEntry.fromJson)
          .toList(),
    );
  }

  final List<_ShareCampaign> campaigns;
  final _ShareCampaign campaign;
  final int availablePoints;
  final List<_ShareableDeal> shareableDeals;
  final _MyShareSummary mySummary;
  final List<_MyDealShareLink> myLinks;
  final List<_SharedDealOrder> mySharedOrders;
  final List<_OpenedDealShare> openedShares;
  final List<_LeaderboardEntry> leaderboard;
}

class _ShareCampaign {
  _ShareCampaign({
    required this.key,
    required this.title,
    required this.description,
    required this.enabled,
    required this.ruleVersion,
    required this.timeZone,
    required this.today,
    required this.minOrderPoints,
    required this.sharerRewardPoints,
    required this.attributionHours,
    required this.maxRewardedOrdersPerSharer,
    required this.sampleDisabledCode,
  });

  factory _ShareCampaign.fromJson(Map<String, dynamic> data) => _ShareCampaign(
    key: data['key'] as String,
    title: data['title'] as String,
    description: data['description'] as String? ?? '',
    enabled: data['enabled'] as bool? ?? false,
    ruleVersion: data['ruleVersion'] as int,
    timeZone: data['timeZone'] as String,
    today: data['today'] as String,
    minOrderPoints: data['minOrderPoints'] as int,
    sharerRewardPoints: data['sharerRewardPoints'] as int,
    attributionHours: data['attributionHours'] as int,
    maxRewardedOrdersPerSharer: data['maxRewardedOrdersPerSharer'] as int? ?? 50,
    sampleDisabledCode: data['sampleDisabledCode'] as String?,
  );

  final String key;
  final String title;
  final String description;
  final bool enabled;
  final int ruleVersion;
  final String timeZone;
  final String today;
  final int minOrderPoints;
  final int sharerRewardPoints;
  final int attributionHours;
  final int maxRewardedOrdersPerSharer;
  final String? sampleDisabledCode;
}

class _ShareableDeal {
  _ShareableDeal({
    required this.id,
    required this.title,
    required this.marketplaceName,
    required this.priceVnd,
  });

  factory _ShareableDeal.fromJson(Map<String, dynamic> data) => _ShareableDeal(
    id: data['id'] as String,
    title: data['title'] as String,
    marketplaceName: data['marketplaceName'] as String,
    priceVnd: data['priceVnd'] as int,
  );

  final String id;
  final String title;
  final String marketplaceName;
  final int priceVnd;
}

class _MyShareSummary {
  _MyShareSummary({
    required this.rank,
    required this.openCount,
    required this.pendingOrders,
    required this.qualifyingOrders,
    required this.ineligibleOrders,
    required this.earnedPoints,
  });

  factory _MyShareSummary.fromJson(Map<String, dynamic> data) => _MyShareSummary(
    rank: data['rank'] as int?,
    openCount: data['openCount'] as int? ?? 0,
    pendingOrders: data['pendingOrders'] as int? ?? 0,
    qualifyingOrders: data['qualifyingOrders'] as int? ?? 0,
    ineligibleOrders: data['ineligibleOrders'] as int? ?? 0,
    earnedPoints: data['earnedPoints'] as int? ?? 0,
  );

  final int? rank;
  final int openCount;
  final int pendingOrders;
  final int qualifyingOrders;
  final int ineligibleOrders;
  final int earnedPoints;
}

class _MyDealShareLink {
  _MyDealShareLink({
    required this.id,
    required this.code,
    required this.shareUrl,
    required this.offerId,
    required this.offerTitle,
    required this.marketplaceName,
    required this.openCount,
    required this.uniqueOpeners,
    required this.pendingOrders,
    required this.qualifyingOrders,
    required this.ineligibleOrders,
    required this.earnedPoints,
  });

  factory _MyDealShareLink.fromJson(Map<String, dynamic> data) =>
      _MyDealShareLink(
        id: data['id'] as String,
        code: data['code'] as String,
        shareUrl: data['shareUrl'] as String,
        offerId: data['offerId'] as String,
        offerTitle: data['offerTitle'] as String,
        marketplaceName: data['marketplaceName'] as String,
        openCount: data['openCount'] as int? ?? 0,
        uniqueOpeners: data['uniqueOpeners'] as int? ?? 0,
        pendingOrders: data['pendingOrders'] as int? ?? 0,
        qualifyingOrders: data['qualifyingOrders'] as int? ?? 0,
        ineligibleOrders: data['ineligibleOrders'] as int? ?? 0,
        earnedPoints: data['earnedPoints'] as int? ?? 0,
      );

  final String id;
  final String code;
  final String shareUrl;
  final String offerId;
  final String offerTitle;
  final String marketplaceName;
  final int openCount;
  final int uniqueOpeners;
  final int pendingOrders;
  final int qualifyingOrders;
  final int ineligibleOrders;
  final int earnedPoints;
}

class _OpenedDealShare {
  _OpenedDealShare({
    required this.id,
    required this.linkCode,
    required this.sharerDisplayName,
    required this.offerId,
    required this.offerTitle,
    required this.marketplaceName,
    required this.ruleVersion,
    required this.minOrderPoints,
    required this.expiresAt,
    required this.orderCount,
    required this.qualifiedOrderCount,
  });

  factory _OpenedDealShare.fromJson(Map<String, dynamic> data) =>
      _OpenedDealShare(
        id: data['id'] as String,
        linkCode: data['linkCode'] as String,
        sharerDisplayName: data['sharerDisplayName'] as String,
        offerId: data['offerId'] as String,
        offerTitle: data['offerTitle'] as String,
        marketplaceName: data['marketplaceName'] as String,
        ruleVersion: data['ruleVersion'] as int,
        minOrderPoints: data['minOrderPoints'] as int,
        expiresAt: data['expiresAt'] as String,
        orderCount: data['orderCount'] as int? ?? 0,
        qualifiedOrderCount: data['qualifiedOrderCount'] as int? ?? 0,
      );

  final String id;
  final String linkCode;
  final String sharerDisplayName;
  final String offerId;
  final String offerTitle;
  final String marketplaceName;
  final int ruleVersion;
  final int minOrderPoints;
  final String expiresAt;
  final int orderCount;
  final int qualifiedOrderCount;
}

class _LeaderboardEntry {
  _LeaderboardEntry({
    required this.rank,
    required this.displayName,
    required this.isCurrentUser,
    required this.openCount,
    required this.pendingOrders,
    required this.qualifyingOrders,
    required this.ineligibleOrders,
    required this.earnedPoints,
  });

  factory _LeaderboardEntry.fromJson(Map<String, dynamic> data) =>
      _LeaderboardEntry(
        rank: data['rank'] as int,
        displayName: data['displayName'] as String,
        isCurrentUser: data['isCurrentUser'] as bool? ?? false,
        openCount: data['openCount'] as int? ?? 0,
        pendingOrders: data['pendingOrders'] as int? ?? 0,
        qualifyingOrders: data['qualifyingOrders'] as int? ?? 0,
        ineligibleOrders: data['ineligibleOrders'] as int? ?? 0,
        earnedPoints: data['earnedPoints'] as int? ?? 0,
      );

  final int rank;
  final String displayName;
  final bool isCurrentUser;
  final int openCount;
  final int pendingOrders;
  final int qualifyingOrders;
  final int ineligibleOrders;
  final int earnedPoints;
}

class _SharedDealOrder {
  _SharedDealOrder({
    required this.id,
    required this.shareOrderCode,
    required this.offerTitle,
    required this.buyerDisplayName,
    required this.marketplaceName,
    required this.orderNumber,
    required this.ruleVersion,
    required this.minOrderPoints,
    required this.approvedPoints,
    required this.pendingPoints,
    required this.awardedPoints,
    required this.state,
    required this.lastNote,
  });

  factory _SharedDealOrder.fromJson(Map<String, dynamic> data) =>
      _SharedDealOrder(
        id: data['id'] as String,
        shareOrderCode: data['shareOrderCode'] as String,
        offerTitle: data['offerTitle'] as String,
        buyerDisplayName: data['buyerDisplayName'] as String,
        marketplaceName: data['marketplaceName'] as String,
        orderNumber: data['orderNumber'] as String,
        ruleVersion: data['ruleVersion'] as int,
        minOrderPoints: data['minOrderPoints'] as int,
        approvedPoints: data['approvedPoints'] as int? ?? 0,
        pendingPoints: data['pendingPoints'] as int? ?? 0,
        awardedPoints: data['awardedPoints'] as int? ?? 0,
        state: data['state'] as String,
        lastNote: data['lastNote'] as String?,
      );

  final String id;
  final String shareOrderCode;
  final String offerTitle;
  final String buyerDisplayName;
  final String marketplaceName;
  final String orderNumber;
  final int ruleVersion;
  final int minOrderPoints;
  final int approvedPoints;
  final int pendingPoints;
  final int awardedPoints;
  final String state;
  final String? lastNote;

  String get statusLabel => switch (state) {
    'qualified' => 'Đủ điều kiện (+$awardedPoints điểm khả dụng)',
    'insufficient_order' =>
      'Chưa đủ điều kiện ($approvedPoints/$minOrderPoints điểm duyệt)',
    'rejected' => 'Bị từ chối / hủy đơn (0 điểm)',
    'expired' => 'Quá hạn ghi nhận (0 điểm)',
    'limit_reached' => 'Đạt giới hạn thưởng chiến dịch (0 điểm)',
    'revoked' => 'Đã hoàn hàng · Thu hồi thưởng (0 điểm)',
    _ => 'Chờ đối soát ($pendingPoints điểm chờ duyệt)',
  };
}

