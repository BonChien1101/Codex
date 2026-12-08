import 'package:dio/dio.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'auth_session.dart';
import 'browse_screen.dart';
import 'deal_shares_screen.dart';
import 'demo_auth_dialog.dart';
import 'points_wallet_screen.dart';

class ReferralsScreen extends StatelessWidget {
  const ReferralsScreen({
    super.key,
    required this.api,
    required this.session,
  });

  static const route = '/loyalty/referrals';

  final Dio api;
  final AuthSession session;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: session,
    builder: (context, _) {
      if (session.status == SessionStatus.restoring) {
        return const BrowseScreen(
          title: 'Giới thiệu bạn bè',
          children: [
            Text('Đang khôi phục phiên…'),
            SizedBox(height: 8),
            LinearProgressIndicator(),
          ],
        );
      }
      if (session.status == SessionStatus.restoreFailed) {
        return BrowseScreen(
          title: 'Giới thiệu bạn bè',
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
        return BrowseScreen(
          title: 'Giới thiệu bạn bè',
          children: [
            const Text(
              'Đăng nhập để tạo hoặc nhập mã giới thiệu và nhận điểm thưởng.',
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
      return _AccountReferrals(
        key: ObjectKey(account),
        api: api,
        session: session,
      );
    },
  );
}

class _AccountReferrals extends StatefulWidget {
  const _AccountReferrals({
    super.key,
    required this.api,
    required this.session,
  });

  final Dio api;
  final AuthSession session;

  @override
  State<_AccountReferrals> createState() => _AccountReferralsState();
}

class _AccountReferralsState extends State<_AccountReferrals> {
  final _createCodeController = TextEditingController();
  final _applyCodeController = TextEditingController();

  _ReferralsOverview? _state;
  bool _loading = true;
  bool _hasError = false;
  bool _creatingCode = false;
  bool _applyingCode = false;
  String? _applyFeedback;
  int _loadGeneration = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _createCodeController.dispose();
    _applyCodeController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final generation = ++_loadGeneration;
    setState(() {
      _loading = true;
      _hasError = false;
    });
    try {
      final response = await widget.session.authorized(
        (options) => widget.api.get<Map<String, dynamic>>(
          '/loyalty/referrals',
          options: options,
        ),
      );
      if (!mounted || generation != _loadGeneration) return;
      setState(() {
        _state = _ReferralsOverview.fromJson(response.data!);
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

  Future<void> _createCode() async {
    if (_creatingCode || _applyingCode || _loading) return;
    final customCode = _createCodeController.text.trim();
    setState(() => _creatingCode = true);
    try {
      final response = await widget.session.authorized(
        (options) => widget.api.post<Map<String, dynamic>>(
          '/loyalty/referrals/code',
          data: {
            if (customCode.isNotEmpty) 'code': customCode,
          },
          options: options,
        ),
      );
      if (!mounted) return;
      final data = response.data!;
      final outcome = data['outcome'] as String;
      final nextState = _ReferralsOverview.fromJson(data);
      setState(() {
        _loadGeneration++;
        _state = nextState;
        _hasError = false;
      });
      _createCodeController.clear();
      final codeLabel = nextState.myCode?.code ?? '';
      final message = outcome == 'created'
          ? 'Đã tạo mã giới thiệu $codeLabel.'
          : 'Tài khoản đã có mã giới thiệu $codeLabel.';
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(message)));
    } on DioException catch (error) {
      if (!mounted) return;
      final message =
          _extractErrorMessage(error) ??
          'Không thể tạo mã giới thiệu lúc này. Hãy thử lại.';
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(message)));
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          const SnackBar(
            content: Text('Không thể tạo mã giới thiệu lúc này. Hãy thử lại.'),
          ),
        );
    } finally {
      if (mounted) setState(() => _creatingCode = false);
    }
  }

  Future<void> _applyCode() async {
    if (_applyingCode || _creatingCode || _loading) return;
    final code = _applyCodeController.text.trim();
    if (code.isEmpty) {
      const msg = 'Hãy nhập mã giới thiệu trước khi xác nhận.';
      setState(() => _applyFeedback = msg);
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(const SnackBar(content: Text(msg)));
      return;
    }

    setState(() {
      _applyingCode = true;
      _applyFeedback = null;
    });
    try {
      final response = await widget.session.authorized(
        (options) => widget.api.post<Map<String, dynamic>>(
          '/loyalty/referrals/apply',
          data: {'code': code},
          options: options,
        ),
      );
      if (!mounted) return;
      final data = response.data!;
      final outcome = data['outcome'] as String;
      final reason = data['reason'] as String? ?? 'Đã xử lý mã giới thiệu.';
      final nextState = _ReferralsOverview.fromJson(data);
      setState(() {
        _loadGeneration++;
        _state = nextState;
        _hasError = false;
        _applyFeedback = reason;
      });
      if (outcome == 'applied' || outcome == 'already_applied') {
        _applyCodeController.clear();
      }
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(reason)));
    } on DioException catch (error) {
      if (!mounted) return;
      final message =
          _extractErrorMessage(error) ??
          'Không thể áp dụng mã giới thiệu lúc này. Hãy thử lại.';
      setState(() => _applyFeedback = message);
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(message)));
    } catch (_) {
      if (!mounted) return;
      const message = 'Không thể áp dụng mã giới thiệu lúc này. Hãy thử lại.';
      setState(() => _applyFeedback = message);
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(const SnackBar(content: Text(message)));
    } finally {
      if (mounted) setState(() => _applyingCode = false);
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
    final busy = _loading || _creatingCode || _applyingCode;
    final state = _state;
    return BrowseScreen(
      title: 'Giới thiệu bạn bè',
      onRefresh: _load,
      actions: [
        TextButton(
          onPressed: busy ? null : () => _openAndReload(DealSharesScreen.route),
          child: const Text('Bảng vàng chia sẻ'),
        ),
        TextButton(
          onPressed: busy ? null : () => _openAndReload('/purchase'),
          child: const Text('Tạo đơn mua mẫu'),
        ),
        TextButton(
          onPressed: busy
              ? null
              : () => _openAndReload(PointsWalletScreen.route),
          child: const Text('Mở Ví điểm'),
        ),
        IconButton(
          tooltip: 'Làm mới giới thiệu',
          onPressed: busy ? null : _load,
          icon: const Icon(Icons.refresh),
        ),
      ],
      children: [
        if (busy) const LinearProgressIndicator(),
        if (_hasError && state == null && !_loading) ...[
          const Text('Không thể tải thông tin giới thiệu bạn bè.'),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(onPressed: _load, child: const Text('Thử lại')),
          ),
        ] else if (state != null)
          ..._buildContent(context, state, busy: busy),
      ],
    );
  }

  List<Widget> _buildContent(
    BuildContext context,
    _ReferralsOverview state, {
    required bool busy,
  }) {
    final heading = Theme.of(context).textTheme.titleLarge;
    final subheading = Theme.of(context).textTheme.titleMedium;

    return [
      Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '${state.campaignTitle} · Thể lệ v${state.ruleVersion}',
                style: heading,
              ),
              const SizedBox(height: 4),
              Text(
                'Ngày chiến dịch: ${_formatDate(state.today)} · '
                'Múi giờ: ${state.timeZone}',
              ),
              const SizedBox(height: 4),
              Text(
                'Điều kiện nhận thưởng: Người được giới thiệu hoàn thành '
                '${state.targetOrders} đơn duyệt từ ${state.minOrderPoints} điểm '
                'trong ${_formatWindow(state.completionHours)}.',
              ),
              const SizedBox(height: 4),
              Text(
                'Mức thưởng thể lệ v${state.ruleVersion}: '
                '${_rewardSummary(state.inviterRewardPoints, state.inviteeRewardPoints)}',
              ),
              const SizedBox(height: 4),
              Text('Số dư khả dụng: ${state.availablePoints} điểm'),
              if (state.campaignExpired)
                const Padding(
                  padding: EdgeInsets.only(top: 6),
                  child: Text(
                    'Chiến dịch giới thiệu hiện tại đã hết hạn nhập mã.',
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
              Text('Mã giới thiệu của bạn', style: subheading),
              const SizedBox(height: 8),
              if (state.myCode case final myCode?) ...[
                SelectableText(
                  'Mã của bạn: ${myCode.code}',
                  style: subheading,
                ),
                const SizedBox(height: 6),
                Text(
                  'Lượt giới thiệu: ${myCode.totalReferrals}/${myCode.maxReferrals} · '
                  'Hoàn thành: ${myCode.completedReferrals} · '
                  'Đang chờ đơn: ${myCode.inProgressReferrals} · '
                  'Quá hạn: ${myCode.expiredReferrals}',
                ),
                const SizedBox(height: 4),
                Text(
                  'Điểm thưởng đã nhận từ giới thiệu: '
                  '+${myCode.totalEarnedPoints} điểm khả dụng',
                ),
                if (myCode.expiresAt case final expiresAt?)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Text(
                      myCode.expired
                          ? 'Mã này đã hết hạn áp dụng (${_formatInstant(expiresAt)}).'
                          : 'Hạn áp dụng mã: ${_formatInstant(expiresAt)}',
                    ),
                  ),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    OutlinedButton.icon(
                      onPressed: busy
                          ? null
                          : () => _copyText(
                              myCode.code,
                              'Đã sao chép mã giới thiệu ${myCode.code}.',
                            ),
                      icon: const Icon(Icons.copy_outlined),
                      label: const Text('Sao chép mã'),
                    ),
                    OutlinedButton.icon(
                      onPressed: busy
                          ? null
                          : () => _copyText(
                              myCode.shareText,
                              'Đã sao chép nội dung mời bạn bè.',
                            ),
                      icon: const Icon(Icons.share_outlined),
                      label: const Text('Sao chép lời mời'),
                    ),
                  ],
                ),
              ] else ...[
                const Text(
                  'Tạo mã giới thiệu riêng (4–20 ký tự chữ, số hoặc dấu -) '
                  'hoặc để trống để hệ thống cấp tự động.',
                ),
                const SizedBox(height: 10),
                TextField(
                  key: const ValueKey('referral-create-code-input'),
                  controller: _createCodeController,
                  enabled: !busy && !state.campaignExpired,
                  textCapitalization: TextCapitalization.characters,
                  decoration: const InputDecoration(
                    labelText: 'Mã giới thiệu tùy chọn (để trống để tạo tự động)',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 10),
                FilledButton.icon(
                  onPressed: busy || state.campaignExpired ? null : _createCode,
                  icon: const Icon(Icons.add_link),
                  label: const Text('Tạo mã giới thiệu'),
                ),
              ],
            ],
          ),
        ),
      ),
      const SizedBox(height: 16),
      if (state.invitedBy case final invitedBy?)
        Card(
          key: ValueKey('invitee-referral-${invitedBy.id}'),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Tiến độ người được giới thiệu', style: subheading),
                const SizedBox(height: 6),
                Text(
                  '${invitedBy.referralCode} · Mã đã nhập: ${invitedBy.code}',
                  style: subheading,
                ),
                const SizedBox(height: 4),
                Text(
                  'Người giới thiệu: ${invitedBy.inviterDisplayName} · '
                  'Thể lệ v${invitedBy.ruleVersion} (đã khóa)',
                ),
                const SizedBox(height: 4),
                Text(
                  'Điều kiện đã khóa: ${invitedBy.targetOrders} đơn duyệt từ '
                  '${invitedBy.minOrderPoints} điểm · '
                  'Hạn hoàn thành: ${_formatInstant(invitedBy.expiresAt)}',
                ),
                const SizedBox(height: 4),
                Text(
                  'Mức thưởng đã khóa: '
                  '${_rewardSummary(invitedBy.inviterRewardPoints, invitedBy.inviteeRewardPoints)}',
                ),
                const SizedBox(height: 10),
                LinearProgressIndicator(value: invitedBy.progressRatio),
                const SizedBox(height: 6),
                Text(
                  'Tiến độ: ${invitedBy.progressCount}/${invitedBy.targetOrders} · '
                  '${invitedBy.statusLabel}',
                ),
                if (invitedBy.recordedOrders.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Text(
                      'Đơn hợp lệ đã ghi nhận: '
                      '${invitedBy.recordedOrders.join(', ')}',
                    ),
                  ),
                if (invitedBy.lastNote case final note?)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Text('Đối soát: $note'),
                  ),
                if (_applyFeedback case final feedback?)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text(
                      feedback,
                      key: const ValueKey('referral-apply-feedback'),
                    ),
                  ),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    if (invitedBy.state == 'in_progress')
                      FilledButton.tonal(
                        onPressed: busy
                            ? null
                            : () => _openAndReload('/purchase'),
                        child: const Text('Tạo đơn mua mẫu cho lượt giới thiệu'),
                      ),
                    if (invitedBy.state == 'completed')
                      OutlinedButton(
                        onPressed: busy
                            ? null
                            : () => _openAndReload(PointsWalletScreen.route),
                        child: const Text('Kiểm tra thưởng trong Ví điểm'),
                      ),
                  ],
                ),
              ],
            ),
          ),
        )
      else
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Nhập mã giới thiệu', style: subheading),
                const SizedBox(height: 6),
                Text(
                  'Nhập mã từ bạn bè để khóa thể lệ v${state.ruleVersion} '
                  'và hoàn thành ${state.targetOrders} đơn duyệt từ '
                  '${state.minOrderPoints} điểm trong '
                  '${_formatWindow(state.completionHours)}.',
                ),
                const SizedBox(height: 4),
                Text(
                  'Mã mẫu quá hạn để kiểm tra: ${state.sampleExpiredCode}',
                ),
                const SizedBox(height: 10),
                TextField(
                  key: const ValueKey('referral-apply-code-input'),
                  controller: _applyCodeController,
                  enabled: !busy,
                  textCapitalization: TextCapitalization.characters,
                  onSubmitted: (_) => _applyCode(),
                  decoration: const InputDecoration(
                    labelText: 'Mã giới thiệu từ bạn bè',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 10),
                FilledButton(
                  onPressed: busy ? null : _applyCode,
                  child: const Text('Áp dụng mã giới thiệu'),
                ),
                if (_applyFeedback case final feedback?)
                  Padding(
                    padding: const EdgeInsets.only(top: 10),
                    child: Text(
                      feedback,
                      key: const ValueKey('referral-apply-feedback'),
                    ),
                  ),
              ],
            ),
          ),
        ),
      const SizedBox(height: 20),
      Text('Bạn bè bạn đã giới thiệu', style: heading),
      const SizedBox(height: 8),
      if (state.invitedReferrals.isEmpty)
        const Text('Chưa có bạn bè nào nhập mã giới thiệu của bạn.')
      else
        for (final item in state.invitedReferrals)
          Card(
            key: ValueKey('invited-referral-${item.id}'),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '${item.referralCode} · ${item.inviteeDisplayName}',
                    style: subheading,
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Mã ${item.code} · Thể lệ v${item.ruleVersion} (đã khóa) · '
                    'Hạn: ${_formatInstant(item.expiresAt)}',
                  ),
                  const SizedBox(height: 8),
                  LinearProgressIndicator(value: item.progressRatio),
                  const SizedBox(height: 6),
                  Text(
                    'Tiến độ: ${item.progressCount}/${item.targetOrders} · '
                    '${item.inviterStatusLabel}',
                  ),
                  const SizedBox(height: 4),
                  Text(item.statusSummary),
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

String _rewardSummary(int inviterPoints, int inviteePoints) {
  if (inviterPoints > 0 && inviteePoints > 0) {
    return 'Người giới thiệu +$inviterPoints điểm khả dụng · '
        'Người được giới thiệu +$inviteePoints điểm khả dụng';
  }
  if (inviterPoints > 0) {
    return 'Chỉ người giới thiệu +$inviterPoints điểm khả dụng '
        '(người được giới thiệu 0 điểm)';
  }
  return 'Chỉ người được giới thiệu +$inviteePoints điểm khả dụng '
      '(người giới thiệu 0 điểm)';
}

class _ReferralsOverview {
  _ReferralsOverview({
    required this.campaignTitle,
    required this.ruleVersion,
    required this.timeZone,
    required this.today,
    required this.targetOrders,
    required this.minOrderPoints,
    required this.completionHours,
    required this.inviterRewardPoints,
    required this.inviteeRewardPoints,
    required this.campaignExpired,
    required this.sampleExpiredCode,
    required this.availablePoints,
    required this.myCode,
    required this.invitedBy,
    required this.invitedReferrals,
  });

  factory _ReferralsOverview.fromJson(Map<String, dynamic> data) {
    final campaign = data['campaign'] as Map<String, dynamic>;
    final rawCode = data['myCode'] as Map<String, dynamic>?;
    final rawInvitedBy = data['invitedBy'] as Map<String, dynamic>?;
    final rawInvitedList = (data['invitedReferrals'] as List<dynamic>? ?? [])
        .cast<Map<String, dynamic>>();
    return _ReferralsOverview(
      campaignTitle: campaign['title'] as String,
      ruleVersion: campaign['ruleVersion'] as int,
      timeZone: campaign['timeZone'] as String,
      today: campaign['today'] as String,
      targetOrders: campaign['targetOrders'] as int,
      minOrderPoints: campaign['minOrderPoints'] as int,
      completionHours: campaign['completionHours'] as int,
      inviterRewardPoints: campaign['inviterRewardPoints'] as int,
      inviteeRewardPoints: campaign['inviteeRewardPoints'] as int,
      campaignExpired: campaign['expired'] as bool? ?? false,
      sampleExpiredCode:
          campaign['sampleExpiredCode'] as String? ?? 'NOTI-HET-HAN',
      availablePoints: data['availablePoints'] as int,
      myCode: rawCode == null ? null : _MyReferralCode.fromJson(rawCode),
      invitedBy: rawInvitedBy == null
          ? null
          : _InviteeReferral.fromJson(rawInvitedBy),
      invitedReferrals: rawInvitedList.map(_InvitedFriend.fromJson).toList(),
    );
  }

  final String campaignTitle;
  final int ruleVersion;
  final String timeZone;
  final String today;
  final int targetOrders;
  final int minOrderPoints;
  final int completionHours;
  final int inviterRewardPoints;
  final int inviteeRewardPoints;
  final bool campaignExpired;
  final String sampleExpiredCode;
  final int availablePoints;
  final _MyReferralCode? myCode;
  final _InviteeReferral? invitedBy;
  final List<_InvitedFriend> invitedReferrals;
}

class _MyReferralCode {
  _MyReferralCode({
    required this.id,
    required this.code,
    required this.shareText,
    required this.ruleVersion,
    required this.expiresAt,
    required this.expired,
    required this.totalReferrals,
    required this.completedReferrals,
    required this.inProgressReferrals,
    required this.expiredReferrals,
    required this.maxReferrals,
    required this.totalEarnedPoints,
  });

  factory _MyReferralCode.fromJson(Map<String, dynamic> data) => _MyReferralCode(
    id: data['id'] as String,
    code: data['code'] as String,
    shareText: data['shareText'] as String,
    ruleVersion: data['ruleVersion'] as int,
    expiresAt: data['expiresAt'] as String?,
    expired: data['expired'] as bool? ?? false,
    totalReferrals: data['totalReferrals'] as int,
    completedReferrals: data['completedReferrals'] as int,
    inProgressReferrals: data['inProgressReferrals'] as int,
    expiredReferrals: data['expiredReferrals'] as int,
    maxReferrals: data['maxReferrals'] as int,
    totalEarnedPoints: data['totalEarnedPoints'] as int,
  );

  final String id;
  final String code;
  final String shareText;
  final int ruleVersion;
  final String? expiresAt;
  final bool expired;
  final int totalReferrals;
  final int completedReferrals;
  final int inProgressReferrals;
  final int expiredReferrals;
  final int maxReferrals;
  final int totalEarnedPoints;
}

class _InviteeReferral {
  _InviteeReferral({
    required this.id,
    required this.referralCode,
    required this.code,
    required this.inviterDisplayName,
    required this.ruleVersion,
    required this.targetOrders,
    required this.minOrderPoints,
    required this.inviterRewardPoints,
    required this.inviteeRewardPoints,
    required this.progressCount,
    required this.state,
    required this.lastNote,
    required this.expiresAt,
    required this.recordedOrders,
    required this.inviteeRewardPointsAwarded,
  });

  factory _InviteeReferral.fromJson(Map<String, dynamic> data) {
    final reward = data['inviteeReward'] as Map<String, dynamic>?;
    return _InviteeReferral(
      id: data['id'] as String,
      referralCode: data['referralCode'] as String,
      code: data['code'] as String,
      inviterDisplayName: data['inviterDisplayName'] as String,
      ruleVersion: data['ruleVersion'] as int,
      targetOrders: data['targetOrders'] as int,
      minOrderPoints: data['minOrderPoints'] as int,
      inviterRewardPoints: data['inviterRewardPoints'] as int,
      inviteeRewardPoints: data['inviteeRewardPoints'] as int,
      progressCount: data['progressCount'] as int,
      state: data['state'] as String,
      lastNote: data['lastNote'] as String?,
      expiresAt: data['expiresAt'] as String,
      recordedOrders: (data['recordedOrders'] as List<dynamic>? ?? [])
          .cast<String>(),
      inviteeRewardPointsAwarded: reward?['points'] as int?,
    );
  }

  final String id;
  final String referralCode;
  final String code;
  final String inviterDisplayName;
  final int ruleVersion;
  final int targetOrders;
  final int minOrderPoints;
  final int inviterRewardPoints;
  final int inviteeRewardPoints;
  final int progressCount;
  final String state;
  final String? lastNote;
  final String expiresAt;
  final List<String> recordedOrders;
  final int? inviteeRewardPointsAwarded;

  double get progressRatio => targetOrders <= 0
      ? 0
      : (progressCount / targetOrders).clamp(0.0, 1.0);

  String get statusLabel => switch (state) {
    'completed' => inviteeRewardPointsAwarded != null
        ? 'Đã nhận thưởng (+$inviteeRewardPointsAwarded điểm khả dụng)'
        : 'Đã hoàn thành (0 điểm theo thể lệ v$ruleVersion)',
    'expired' => 'Đã hết hạn',
    _ => 'Đang chờ đơn hợp lệ',
  };
}

class _InvitedFriend {
  _InvitedFriend({
    required this.id,
    required this.referralCode,
    required this.code,
    required this.inviteeDisplayName,
    required this.ruleVersion,
    required this.targetOrders,
    required this.progressCount,
    required this.state,
    required this.statusSummary,
    required this.expiresAt,
    required this.inviterRewardPointsAwarded,
  });

  factory _InvitedFriend.fromJson(Map<String, dynamic> data) {
    final reward = data['inviterReward'] as Map<String, dynamic>?;
    return _InvitedFriend(
      id: data['id'] as String,
      referralCode: data['referralCode'] as String,
      code: data['code'] as String,
      inviteeDisplayName: data['inviteeDisplayName'] as String,
      ruleVersion: data['ruleVersion'] as int,
      targetOrders: data['targetOrders'] as int,
      progressCount: data['progressCount'] as int,
      state: data['state'] as String,
      statusSummary: data['statusSummary'] as String,
      expiresAt: data['expiresAt'] as String,
      inviterRewardPointsAwarded: reward?['points'] as int?,
    );
  }

  final String id;
  final String referralCode;
  final String code;
  final String inviteeDisplayName;
  final int ruleVersion;
  final int targetOrders;
  final int progressCount;
  final String state;
  final String statusSummary;
  final String expiresAt;
  final int? inviterRewardPointsAwarded;

  double get progressRatio => targetOrders <= 0
      ? 0
      : (progressCount / targetOrders).clamp(0.0, 1.0);

  String get inviterStatusLabel => switch (state) {
    'completed' => inviterRewardPointsAwarded != null
        ? 'Đã nhận thưởng (+$inviterRewardPointsAwarded điểm khả dụng)'
        : 'Đã hoàn thành (0 điểm theo thể lệ v$ruleVersion)',
    'expired' => 'Đã hết hạn',
    _ => 'Đang chờ đơn hợp lệ',
  };
}

