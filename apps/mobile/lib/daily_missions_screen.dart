import 'package:dio/dio.dart';
import 'package:material_ui/material_ui.dart';

import 'auth_session.dart';
import 'browse_screen.dart';
import 'community_missions_screen.dart';
import 'demo_auth_dialog.dart';
import 'loyalty_checkin_screen.dart';
import 'points_wallet_screen.dart';

class DailyMissionsScreen extends StatelessWidget {
  const DailyMissionsScreen({
    super.key,
    required this.api,
    required this.session,
  });

  static const route = '/loyalty/missions';

  final Dio api;
  final AuthSession session;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: session,
    builder: (context, _) {
      if (session.status == SessionStatus.restoring) {
        return const BrowseScreen(
          title: 'Nhiệm vụ hằng ngày',
          children: [
            Text('Đang khôi phục phiên…'),
            SizedBox(height: 8),
            LinearProgressIndicator(),
          ],
        );
      }
      if (session.status == SessionStatus.restoreFailed) {
        return BrowseScreen(
          title: 'Nhiệm vụ hằng ngày',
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
          title: 'Nhiệm vụ hằng ngày',
          children: [
            const Text(
              'Đăng nhập để tham gia nhiệm vụ hằng ngày và nhận điểm thưởng.',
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
      return _AccountDailyMissions(
        key: ObjectKey(account),
        api: api,
        session: session,
      );
    },
  );
}

class _AccountDailyMissions extends StatefulWidget {
  const _AccountDailyMissions({
    super.key,
    required this.api,
    required this.session,
  });

  final Dio api;
  final AuthSession session;

  @override
  State<_AccountDailyMissions> createState() => _AccountDailyMissionsState();
}

class _AccountDailyMissionsState extends State<_AccountDailyMissions> {
  _DailyMissionsState? _state;
  bool _loading = true;
  bool _hasError = false;
  String? _joiningKey;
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
          '/loyalty/missions',
          options: options,
        ),
      );
      if (!mounted || generation != _loadGeneration) return;
      setState(() {
        _state = _DailyMissionsState.fromJson(response.data!);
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

  Future<void> _joinMission(_MissionItem mission) async {
    if (_joiningKey != null || _loading) return;
    setState(() => _joiningKey = mission.missionKey);
    try {
      final response = await widget.session.authorized(
        (options) => widget.api.post<Map<String, dynamic>>(
          '/loyalty/missions/${Uri.encodeComponent(mission.missionKey)}/join',
          options: options,
        ),
      );
      if (!mounted) return;
      final data = response.data!;
      final outcome = data['outcome'] as String;
      setState(() {
        _loadGeneration++;
        _state = _DailyMissionsState.fromJson(data);
        _hasError = false;
      });
      final message = switch (outcome) {
        'joined' => 'Đã tham gia nhiệm vụ "${mission.title}".',
        'already_joined' =>
          'Tài khoản đã tham gia nhiệm vụ này trong ngày hôm nay.',
        'expired' => 'Nhiệm vụ đã hết hạn trong kỳ hiện tại.',
        _ => 'Đã cập nhật trạng thái nhiệm vụ.',
      };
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
            serverMessage ?? 'Không thể tham gia nhiệm vụ lúc này. Hãy thử lại.',
          ),
        ),
      );
      await _load();
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Không thể tham gia nhiệm vụ lúc này. Hãy thử lại.'),
        ),
      );
    } finally {
      if (mounted) setState(() => _joiningKey = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final busy = _loading || _joiningKey != null;
    final state = _state;
    return BrowseScreen(
      title: 'Nhiệm vụ hằng ngày',
      onRefresh: _load,
      actions: [
        TextButton(
          onPressed: busy
              ? null
              : () => _openAndReload(CommunityMissionsScreen.route),
          child: const Text('Nhiệm vụ cộng đồng'),
        ),
        TextButton(
          onPressed: busy
              ? null
              : () => _openAndReload(LoyaltyCheckInScreen.route),
          child: const Text('Điểm danh & hạng'),
        ),
        TextButton(
          onPressed: busy
              ? null
              : () => _openAndReload(PointsWalletScreen.route),
          child: const Text('Mở Ví điểm'),
        ),
        IconButton(
          tooltip: 'Làm mới nhiệm vụ',
          onPressed: busy ? null : _load,
          icon: const Icon(Icons.refresh),
        ),
      ],
      children: [
        if (busy) const LinearProgressIndicator(),
        if (_hasError && state == null && !_loading) ...[
          const Text('Không thể tải danh sách nhiệm vụ hằng ngày.'),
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
    _DailyMissionsState state, {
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
              Text('Số dư khả dụng: ${state.availablePoints} điểm'),
              if (state.campaignExpired)
                const Padding(
                  padding: EdgeInsets.only(top: 4),
                  child: Text('Chiến dịch nhiệm vụ hiện tại đã hết hạn.'),
                ),
            ],
          ),
        ),
      ),
      const SizedBox(height: 20),
      Text('Nhiệm vụ hôm nay', style: heading),
      const SizedBox(height: 8),
      for (final mission in state.missions)
        Card(
          key: ValueKey('daily-mission-${mission.missionKey}'),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(mission.title, style: subheading),
                const SizedBox(height: 4),
                Text(mission.rewardAndRuleLabel(state.ruleVersion)),
                const SizedBox(height: 6),
                Text(mission.description),
                if (mission.eventKind == 'qualifying_order')
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Text(
                      'Ngưỡng đơn đủ chuẩn: tối thiểu ${mission.minOrderPoints} điểm đã duyệt.',
                    ),
                  ),
                const SizedBox(height: 10),
                LinearProgressIndicator(value: mission.progressRatio),
                const SizedBox(height: 6),
                Text(
                  'Tiến độ: ${mission.progressCount}/${mission.targetCount} · '
                  '${mission.statusLabel}',
                ),
                if (mission.recordedEvents.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Text(
                      'Đã ghi nhận: ${mission.recordedEvents.join(', ')}',
                    ),
                  ),
                if (mission.verificationHint case final hint?)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Text(hint),
                  ),
                const SizedBox(height: 12),
                _buildMissionActions(mission, busy: busy),
              ],
            ),
          ),
        ),
      if (state.history.isNotEmpty) ...[
        const SizedBox(height: 24),
        Text('Lịch sử nhiệm vụ gần đây', style: heading),
        const SizedBox(height: 8),
        for (final item in state.history)
          Card(
            key: ValueKey('mission-history-${item.id}'),
            child: ListTile(
              leading: Icon(
                item.state == 'completed'
                    ? Icons.check_circle
                    : Icons.timer_off_outlined,
              ),
              title: Text('${item.title} · ${_formatDate(item.missionDate)}'),
              subtitle: Text(
                'Tiến độ ${item.progressCount}/${item.targetCount} · '
                '${item.historyStatusLabel}\n'
                'Thể lệ v${item.ruleVersion}',
              ),
              isThreeLine: true,
            ),
          ),
      ],
    ];
  }

  Widget _buildMissionActions(_MissionItem mission, {required bool busy}) {
    switch (mission.state) {
      case 'not_started':
        return FilledButton(
          onPressed: busy ? null : () => _joinMission(mission),
          child: const Text('Tham gia nhiệm vụ'),
        );
      case 'in_progress':
        if (mission.eventKind == 'deal_view') {
          return Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              OutlinedButton.icon(
                onPressed: busy ? null : () => _openAndReload('/deals'),
                icon: const Icon(Icons.local_offer_outlined),
                label: const Text('Mở Deal Feed'),
              ),
            ],
          );
        }
        return Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            OutlinedButton.icon(
              onPressed: busy
                  ? null
                  : () async {
                      await Navigator.of(context).pushNamed<void>('/purchase');
                      if (mounted) await _load();
                    },
              icon: const Icon(Icons.add_shopping_cart_outlined),
              label: const Text('Tạo đơn mua mẫu'),
            ),
            TextButton(
              onPressed: busy
                  ? null
                  : () => _openAndReload(PointsWalletScreen.route),
              child: const Text('Đối soát trong Ví điểm'),
            ),
          ],
        );
      case 'completed':
        return const FilledButton(
          onPressed: null,
          child: Text('Đã nhận thưởng'),
        );
      default:
        return const FilledButton(
          onPressed: null,
          child: Text('Đã hết hạn'),
        );
    }
  }
}

String _formatDate(String isoDate) {
  final parts = isoDate.split('-');
  if (parts.length != 3) return isoDate;
  return '${parts[2]}/${parts[1]}/${parts[0]}';
}

class _DailyMissionsState {
  const _DailyMissionsState({
    required this.campaignTitle,
    required this.ruleVersion,
    required this.timeZone,
    required this.today,
    required this.campaignExpired,
    required this.availablePoints,
    required this.missions,
    required this.history,
  });

  factory _DailyMissionsState.fromJson(Map<String, dynamic> data) {
    final campaign = data['campaign'] as Map<String, dynamic>;
    return _DailyMissionsState(
      campaignTitle: campaign['title'] as String,
      ruleVersion: campaign['ruleVersion'] as int,
      timeZone: campaign['timeZone'] as String,
      today: campaign['today'] as String,
      campaignExpired: campaign['expired'] == true,
      availablePoints: data['availablePoints'] as int,
      missions: (data['missions'] as List)
          .cast<Map<String, dynamic>>()
          .map(_MissionItem.fromJson)
          .toList(),
      history: (data['history'] as List? ?? const [])
          .cast<Map<String, dynamic>>()
          .map(_MissionHistoryItem.fromJson)
          .toList(),
    );
  }

  final String campaignTitle;
  final int ruleVersion;
  final String timeZone;
  final String today;
  final bool campaignExpired;
  final int availablePoints;
  final List<_MissionItem> missions;
  final List<_MissionHistoryItem> history;
}

class _MissionItem {
  const _MissionItem({
    required this.missionKey,
    required this.title,
    required this.description,
    required this.eventKind,
    required this.targetCount,
    required this.minOrderPoints,
    required this.rewardPoints,
    required this.progressCount,
    required this.state,
    required this.ruleVersion,
    required this.ruleLocked,
    required this.recordedEvents,
    required this.verificationHint,
  });

  factory _MissionItem.fromJson(Map<String, dynamic> data) => _MissionItem(
    missionKey: data['missionKey'] as String,
    title: data['title'] as String,
    description: data['description'] as String,
    eventKind: data['eventKind'] as String,
    targetCount: data['targetCount'] as int,
    minOrderPoints: data['minOrderPoints'] as int? ?? 0,
    rewardPoints: data['rewardPoints'] as int,
    progressCount: data['progressCount'] as int,
    state: data['state'] as String,
    ruleVersion: data['ruleVersion'] as int,
    ruleLocked: data['ruleLocked'] == true,
    recordedEvents: (data['recordedEvents'] as List? ?? const [])
        .cast<String>(),
    verificationHint: data['verificationHint'] as String?,
  );

  final String missionKey;
  final String title;
  final String description;
  final String eventKind;
  final int targetCount;
  final int minOrderPoints;
  final int rewardPoints;
  final int progressCount;
  final String state;
  final int ruleVersion;
  final bool ruleLocked;
  final List<String> recordedEvents;
  final String? verificationHint;

  double get progressRatio =>
      targetCount <= 0 ? 0 : (progressCount / targetCount).clamp(0.0, 1.0);

  String rewardAndRuleLabel(int activeRuleVersion) {
    final lockedDifferent = ruleLocked && ruleVersion != activeRuleVersion;
    if (lockedDifferent) {
      return '+$rewardPoints điểm khả dụng · Giữ thể lệ v$ruleVersion đã bắt đầu';
    }
    return '+$rewardPoints điểm khả dụng · Thể lệ v$ruleVersion';
  }

  String get statusLabel => switch (state) {
    'not_started' => 'Chưa tham gia',
    'in_progress' => 'Chưa đủ điều kiện',
    'completed' => 'Đã hoàn thành (+$rewardPoints điểm)',
    'expired' => 'Đã hết hạn',
    _ => state,
  };
}

class _MissionHistoryItem {
  const _MissionHistoryItem({
    required this.id,
    required this.title,
    required this.missionDate,
    required this.progressCount,
    required this.targetCount,
    required this.rewardPoints,
    required this.state,
    required this.ruleVersion,
  });

  factory _MissionHistoryItem.fromJson(Map<String, dynamic> data) =>
      _MissionHistoryItem(
        id: data['id'] as String,
        title: data['title'] as String,
        missionDate: data['missionDate'] as String,
        progressCount: data['progressCount'] as int,
        targetCount: data['targetCount'] as int,
        rewardPoints: data['rewardPoints'] as int,
        state: data['state'] as String,
        ruleVersion: data['ruleVersion'] as int,
      );

  final String id;
  final String title;
  final String missionDate;
  final int progressCount;
  final int targetCount;
  final int rewardPoints;
  final String state;
  final int ruleVersion;

  String get historyStatusLabel => switch (state) {
    'completed' => 'Đã hoàn thành (+$rewardPoints điểm)',
    'expired' => 'Đã hết hạn (0 điểm)',
    _ => 'Chưa đủ điều kiện',
  };
}
