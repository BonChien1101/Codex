import 'package:dio/dio.dart';
import 'package:material_ui/material_ui.dart';

import 'auth_session.dart';
import 'browse_screen.dart';
import 'daily_missions_screen.dart';
import 'demo_auth_dialog.dart';
import 'points_wallet_screen.dart';

class LoyaltyCheckInScreen extends StatelessWidget {
  const LoyaltyCheckInScreen({
    super.key,
    required this.api,
    required this.session,
  });

  static const route = '/loyalty/check-in';

  final Dio api;
  final AuthSession session;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: session,
    builder: (context, _) {
      if (session.status == SessionStatus.restoring) {
        return const BrowseScreen(
          title: 'Điểm danh và hạng',
          children: [
            Text('Đang khôi phục phiên…'),
            SizedBox(height: 8),
            LinearProgressIndicator(),
          ],
        );
      }
      if (session.status == SessionStatus.restoreFailed) {
        return BrowseScreen(
          title: 'Điểm danh và hạng',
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
          title: 'Điểm danh và hạng',
          children: [
            const Text(
              'Đăng nhập để xem hạng thành viên và điểm danh nhận điểm.',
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
      return _AccountLoyaltyCheckIn(
        key: ObjectKey(account),
        api: api,
        session: session,
      );
    },
  );
}

class _AccountLoyaltyCheckIn extends StatefulWidget {
  const _AccountLoyaltyCheckIn({
    super.key,
    required this.api,
    required this.session,
  });

  final Dio api;
  final AuthSession session;

  @override
  State<_AccountLoyaltyCheckIn> createState() => _AccountLoyaltyCheckInState();
}

class _AccountLoyaltyCheckInState extends State<_AccountLoyaltyCheckIn> {
  _LoyaltyState? _state;
  bool _loading = true;
  bool _hasError = false;
  bool _submitting = false;
  int _loadGeneration = 0;

  @override
  void initState() {
    super.initState();
    _load();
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
          '/loyalty/check-in',
          options: options,
        ),
      );
      if (!mounted || generation != _loadGeneration) return;
      setState(() {
        _state = _LoyaltyState.fromJson(response.data!);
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

  Future<void> _openWallet() async {
    await Navigator.of(context).pushNamed<void>(PointsWalletScreen.route);
    if (mounted) await _load();
  }

  Future<void> _claimToday() async {
    if (_submitting || _loading) return;
    setState(() => _submitting = true);
    try {
      final response = await widget.session.authorized(
        (options) => widget.api.post<Map<String, dynamic>>(
          '/loyalty/check-in',
          options: options,
        ),
      );
      if (!mounted) return;
      final data = response.data!;
      final outcome = data['outcome'] as String;
      final checkIn = _CheckInReceipt.fromJson(
        data['checkIn'] as Map<String, dynamic>,
      );
      setState(() {
        _loadGeneration++;
        _state = _LoyaltyState.fromJson(data);
        _hasError = false;
      });
      final message = outcome == 'claimed'
          ? 'Đã điểm danh ngày ${checkIn.dayNumber} · +${checkIn.totalPoints} điểm khả dụng.'
          : 'Tài khoản đã điểm danh hôm nay. Không cộng thêm lần nhận.';
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(message)));
    } on DioException catch (error) {
      if (!mounted) return;
      final serverMessage = switch (error.response?.data) {
        {'message': final String text} => text,
        _ => null,
      };
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            serverMessage ?? 'Không thể điểm danh lúc này. Hãy thử lại.',
          ),
        ),
      );
      if (error.response?.statusCode == 409) {
        await _load();
      }
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Không thể điểm danh lúc này. Hãy thử lại.'),
        ),
      );
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final busy = _loading || _submitting;
    final state = _state;
    return BrowseScreen(
      title: 'Điểm danh và hạng',
      onRefresh: _load,
      actions: [
        TextButton(
          onPressed: busy
              ? null
              : () async {
                  await Navigator.of(
                    context,
                  ).pushNamed<void>(DailyMissionsScreen.route);
                  if (mounted) await _load();
                },
          child: const Text('Nhiệm vụ hằng ngày'),
        ),
        TextButton(
          onPressed: busy ? null : _openWallet,
          child: const Text('Mở Ví điểm'),
        ),
        IconButton(
          tooltip: 'Làm mới điểm danh',
          onPressed: busy ? null : _load,
          icon: const Icon(Icons.refresh),
        ),
      ],
      children: [
        if (busy) const LinearProgressIndicator(),
        if (_hasError && state == null && !_loading) ...[
          const Text('Không thể tải thông tin điểm danh và hạng thành viên.'),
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
    _LoyaltyState state, {
    required bool busy,
  }) {
    final heading = Theme.of(context).textTheme.titleLarge;
    final subheading = Theme.of(context).textTheme.titleMedium;
    final nextTier = state.nextTier;
    final todayCheckIn = state.todayCheckIn;
    final todayPoints = state.todayPoints;

    return [
      Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Hạng ${state.currentTier.name}', style: heading),
              const SizedBox(height: 4),
              Text(
                'Điểm xét hạng: ${state.qualifyingPoints} điểm · '
                'Khả dụng: ${state.availablePoints} điểm',
              ),
              const SizedBox(height: 4),
              Text(
                nextTier != null
                    ? 'Còn ${nextTier.pointsNeeded} điểm xét hạng để lên '
                          'hạng ${nextTier.name} (từ ${nextTier.minPoints} điểm)'
                    : 'Đã đạt hạng thành viên cao nhất',
              ),
              const SizedBox(height: 8),
              Text('Quyền lợi hiện tại: ${state.currentTier.benefits}'),
            ],
          ),
        ),
      ),
      const SizedBox(height: 12),
      Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '${state.campaignTitle} · Thể lệ v${state.ruleVersion}',
                style: subheading,
              ),
              const SizedBox(height: 4),
              Text(
                'Kỳ ${state.periodKey} '
                '(${_formatDate(state.periodStart)} – ${_formatDate(state.periodEnd)})',
              ),
              Text(
                'Ngày chiến dịch: ${_formatDate(state.today)} · '
                'Múi giờ: ${state.timeZone}',
              ),
              Text('Tiến độ kỳ này: ${state.claimedDaysInPeriod}/7 ngày'),
              const SizedBox(height: 12),
              if (!state.checkedInToday &&
                  state.todayDayNumber != null &&
                  todayPoints != null) ...[
                Text(
                  todayPoints.bonus > 0
                      ? 'Hôm nay (Ngày ${state.todayDayNumber}): '
                            '+${todayPoints.total} điểm khả dụng '
                            '(${todayPoints.base} điểm mốc ngày + '
                            '${todayPoints.bonus} điểm hạng ${state.currentTier.name})'
                      : 'Hôm nay (Ngày ${state.todayDayNumber}): '
                            '+${todayPoints.total} điểm khả dụng '
                            '(${todayPoints.base} điểm mốc ngày · '
                            'hạng ${state.currentTier.name})',
                ),
                const SizedBox(height: 8),
                FilledButton(
                  onPressed: busy ? null : _claimToday,
                  child: const Text('Điểm danh hôm nay'),
                ),
              ] else if (state.checkedInToday && todayCheckIn != null) ...[
                Text(
                  'Đã điểm danh hôm nay · Ngày ${todayCheckIn.dayNumber} '
                  '(+${todayCheckIn.totalPoints} điểm khả dụng)',
                ),
                const SizedBox(height: 8),
                const FilledButton(
                  onPressed: null,
                  child: Text('Đã nhận hôm nay'),
                ),
              ] else
                const Text('Đã hoàn tất toàn bộ 7 mốc của kỳ này.'),
            ],
          ),
        ),
      ),
      const SizedBox(height: 24),
      Text('Mốc ngày điểm danh', style: heading),
      const SizedBox(height: 8),
      for (final milestone in state.milestones)
        Card(
          key: ValueKey('checkin-milestone-${milestone.dayNumber}'),
          child: ListTile(
            leading: Icon(
              switch (milestone.state) {
                'claimed' => Icons.check_circle,
                'available' => Icons.today,
                _ => Icons.radio_button_unchecked,
              },
            ),
            title: Text(
              'Ngày ${milestone.dayNumber} · +${milestone.totalPoints} điểm',
            ),
            subtitle: Text(
              '${milestone.breakdownLabel}\n${milestone.statusLabel}',
            ),
            isThreeLine: true,
          ),
        ),
      const SizedBox(height: 24),
      Text('Quyền lợi theo hạng', style: heading),
      const SizedBox(height: 8),
      for (final tier in state.tiers)
        Card(
          key: ValueKey('loyalty-tier-${tier.key}'),
          child: ListTile(
            leading: Icon(
              tier.current ? Icons.workspace_premium : Icons.military_tech,
            ),
            title: Text(
              tier.current
                  ? 'Hạng ${tier.name} · Đang áp dụng'
                  : 'Hạng ${tier.name}',
            ),
            subtitle: Text(
              'Từ ${tier.minPoints} điểm xét hạng · '
              '+${tier.bonusPoints} điểm mỗi lần điểm danh\n'
              '${tier.benefits}',
            ),
            isThreeLine: true,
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

class _LoyaltyState {
  _LoyaltyState({
    required this.campaignTitle,
    required this.ruleVersion,
    required this.timeZone,
    required this.today,
    required this.periodKey,
    required this.periodStart,
    required this.periodEnd,
    required this.qualifyingPoints,
    required this.availablePoints,
    required this.currentTier,
    required this.nextTier,
    required this.tiers,
    required this.checkedInToday,
    required this.claimedDaysInPeriod,
    required this.todayDayNumber,
    required this.todayPoints,
    required this.todayCheckIn,
    required this.milestones,
  });

  factory _LoyaltyState.fromJson(Map<String, dynamic> data) {
    final campaign = data['campaign'] as Map<String, dynamic>;
    final membership = data['membership'] as Map<String, dynamic>;
    final status = data['status'] as Map<String, dynamic>;
    final nextTierJson = membership['nextTier'] as Map<String, dynamic>?;
    final todayPointsJson = status['todayPoints'] as Map<String, dynamic>?;
    final todayCheckInJson = status['todayCheckIn'] as Map<String, dynamic>?;

    return _LoyaltyState(
      campaignTitle: campaign['title'] as String,
      ruleVersion: campaign['ruleVersion'] as int,
      timeZone: campaign['timeZone'] as String,
      today: campaign['today'] as String,
      periodKey: campaign['periodKey'] as String,
      periodStart: campaign['periodStart'] as String,
      periodEnd: campaign['periodEnd'] as String,
      qualifyingPoints: membership['qualifyingPoints'] as int,
      availablePoints: membership['availablePoints'] as int,
      currentTier: _TierInfo.fromJson(
        membership['currentTier'] as Map<String, dynamic>,
      ),
      nextTier: nextTierJson == null ? null : _NextTier.fromJson(nextTierJson),
      tiers: (membership['tiers'] as List)
          .cast<Map<String, dynamic>>()
          .map(_TierInfo.fromJson)
          .toList(),
      checkedInToday: status['checkedInToday'] as bool,
      claimedDaysInPeriod: status['claimedDaysInPeriod'] as int,
      todayDayNumber: status['todayDayNumber'] as int?,
      todayPoints: todayPointsJson == null
          ? null
          : _DayPoints.fromJson(todayPointsJson),
      todayCheckIn: todayCheckInJson == null
          ? null
          : _CheckInReceipt.fromJson(todayCheckInJson),
      milestones: (data['milestones'] as List)
          .cast<Map<String, dynamic>>()
          .map(_Milestone.fromJson)
          .toList(),
    );
  }

  final String campaignTitle;
  final int ruleVersion;
  final String timeZone;
  final String today;
  final String periodKey;
  final String periodStart;
  final String periodEnd;
  final int qualifyingPoints;
  final int availablePoints;
  final _TierInfo currentTier;
  final _NextTier? nextTier;
  final List<_TierInfo> tiers;
  final bool checkedInToday;
  final int claimedDaysInPeriod;
  final int? todayDayNumber;
  final _DayPoints? todayPoints;
  final _CheckInReceipt? todayCheckIn;
  final List<_Milestone> milestones;
}

class _TierInfo {
  const _TierInfo({
    required this.key,
    required this.name,
    required this.minPoints,
    required this.bonusPoints,
    required this.benefits,
    required this.current,
  });

  factory _TierInfo.fromJson(Map<String, dynamic> data) => _TierInfo(
    key: data['key'] as String,
    name: data['name'] as String,
    minPoints: data['minPoints'] as int,
    bonusPoints: data['bonusPoints'] as int,
    benefits: data['benefits'] as String,
    current: data['current'] as bool? ?? false,
  );

  final String key;
  final String name;
  final int minPoints;
  final int bonusPoints;
  final String benefits;
  final bool current;
}

class _NextTier {
  const _NextTier({
    required this.name,
    required this.minPoints,
    required this.pointsNeeded,
  });

  factory _NextTier.fromJson(Map<String, dynamic> data) => _NextTier(
    name: data['name'] as String,
    minPoints: data['minPoints'] as int,
    pointsNeeded: data['pointsNeeded'] as int,
  );

  final String name;
  final int minPoints;
  final int pointsNeeded;
}

class _DayPoints {
  const _DayPoints({
    required this.base,
    required this.bonus,
    required this.total,
  });

  factory _DayPoints.fromJson(Map<String, dynamic> data) => _DayPoints(
    base: data['base'] as int,
    bonus: data['bonus'] as int,
    total: data['total'] as int,
  );

  final int base;
  final int bonus;
  final int total;
}

class _CheckInReceipt {
  const _CheckInReceipt({
    required this.id,
    required this.dayNumber,
    required this.totalPoints,
  });

  factory _CheckInReceipt.fromJson(Map<String, dynamic> data) =>
      _CheckInReceipt(
        id: data['id'] as String,
        dayNumber: data['dayNumber'] as int,
        totalPoints: data['totalPoints'] as int,
      );

  final String id;
  final int dayNumber;
  final int totalPoints;
}

class _Milestone {
  const _Milestone({
    required this.dayNumber,
    required this.basePoints,
    required this.bonusPoints,
    required this.totalPoints,
    required this.tierName,
    required this.state,
    required this.checkedInDate,
    required this.ruleVersion,
  });

  factory _Milestone.fromJson(Map<String, dynamic> data) => _Milestone(
    dayNumber: data['dayNumber'] as int,
    basePoints: data['basePoints'] as int,
    bonusPoints: data['bonusPoints'] as int,
    totalPoints: data['totalPoints'] as int,
    tierName: data['tierName'] as String,
    state: data['state'] as String,
    checkedInDate: data['checkedInDate'] as String?,
    ruleVersion: data['ruleVersion'] as int,
  );

  final int dayNumber;
  final int basePoints;
  final int bonusPoints;
  final int totalPoints;
  final String tierName;
  final String state;
  final String? checkedInDate;
  final int ruleVersion;

  String get breakdownLabel => bonusPoints > 0
      ? '$basePoints điểm mốc ngày + $bonusPoints điểm hạng $tierName'
      : '$basePoints điểm mốc ngày · hạng $tierName';

  String get statusLabel => switch (state) {
    'claimed' =>
      'Đã nhận · ${_formatDate(checkedInDate ?? '')} · thể lệ v$ruleVersion',
    'available' => 'Hôm nay · Chưa nhận',
    _ => 'Chưa nhận',
  };
}

