import 'package:dio/dio.dart';
import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import 'auth_session.dart';
import 'browse_screen.dart';
import 'demo_auth_dialog.dart';
import 'points_wallet_screen.dart';

class RewardEventsScreen extends StatelessWidget {
  const RewardEventsScreen({
    super.key,
    required this.api,
    required this.session,
    this.initialEventKey,
  });

  static const route = '/loyalty/reward-events';

  static String location({String? eventKey}) {
    final params = <String, String>{
      if (eventKey != null && eventKey.isNotEmpty) 'event': eventKey,
    };
    return Uri(
      path: route,
      queryParameters: params.isEmpty ? null : params,
    ).toString();
  }

  final Dio api;
  final AuthSession session;
  final String? initialEventKey;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: session,
    builder: (context, _) {
      if (session.status == SessionStatus.restoring) {
        return const BrowseScreen(
          title: 'Sự kiện có thưởng',
          children: [
            Text('Đang khôi phục phiên…'),
            SizedBox(height: 8),
            LinearProgressIndicator(),
          ],
        );
      }
      if (session.status == SessionStatus.restoreFailed) {
        return BrowseScreen(
          title: 'Sự kiện có thưởng',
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
          title: 'Sự kiện có thưởng',
          children: [
            const Text(
              'Đăng nhập để xem thể lệ mẫu, lượt chơi và tham gia sự kiện có thưởng.',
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
      return _AccountRewardEvents(
        key: ObjectKey((account, initialEventKey)),
        api: api,
        session: session,
        initialEventKey: initialEventKey,
      );
    },
  );
}

class _AccountRewardEvents extends StatefulWidget {
  const _AccountRewardEvents({
    super.key,
    required this.api,
    required this.session,
    this.initialEventKey,
  });

  final Dio api;
  final AuthSession session;
  final String? initialEventKey;

  @override
  State<_AccountRewardEvents> createState() => _AccountRewardEventsState();
}

class _AccountRewardEventsState extends State<_AccountRewardEvents> {
  static const _uuid = Uuid();

  _RewardEventsOverview? _state;
  String? _selectedEventKey;
  String _selectedMockOutcome = 'auto';
  String? _feedbackMessage;
  final _lastRequestIdByEvent = <String, String>{};
  bool _loading = true;
  bool _hasError = false;
  bool _submitting = false;
  int _loadGeneration = 0;

  @override
  void initState() {
    super.initState();
    _selectedEventKey = widget.initialEventKey;
    _load();
  }

  void _syncSelectedMockOutcome(_RewardEventDetail event) {
    final rule = event.rule;
    if (rule == null) {
      _selectedMockOutcome = 'auto';
      return;
    }
    if (_selectedMockOutcome == 'auto') return;
    final stillValid = rule.outcomes.any(
      (item) => item.key == _selectedMockOutcome,
    );
    if (!stillValid) {
      _selectedMockOutcome = 'auto';
    }
  }

  Future<void> _load({String? eventKey, bool keepFeedback = false}) async {
    final targetKey = eventKey ?? _selectedEventKey;
    final generation = ++_loadGeneration;
    setState(() {
      _loading = true;
      _hasError = false;
      if (!keepFeedback) {
        _feedbackMessage = null;
      }
    });
    try {
      final response = await widget.session.authorized(
        (options) => widget.api.get<Map<String, dynamic>>(
          '/loyalty/reward-events',
          queryParameters: {
            if (targetKey != null && targetKey.isNotEmpty) 'event': targetKey,
          },
          options: options,
        ),
      );
      if (!mounted || generation != _loadGeneration) return;
      final next = _RewardEventsOverview.fromJson(response.data!);
      setState(() {
        _state = next;
        _selectedEventKey = next.event.key;
        _syncSelectedMockOutcome(next.event);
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
    if (mounted) await _load(keepFeedback: true);
  }

  String? _replayableRequestId(_RewardEventsOverview state) {
    final cached = _lastRequestIdByEvent[state.event.key];
    if (cached != null && cached.isNotEmpty) return cached;
    for (final item in state.history) {
      if (item.eventKey == state.event.key && item.requestId.isNotEmpty) {
        return item.requestId;
      }
    }
    return null;
  }

  Future<void> _submitPlay({String? replayRequestId}) async {
    final current = _state;
    if (current == null || _submitting || _loading) return;
    final eventKey = current.event.key;
    final isReplay = replayRequestId != null;
    final requestId = replayRequestId ?? _uuid.v4();

    setState(() => _submitting = true);
    try {
      final response = await widget.session.authorized(
        (options) => widget.api.post<Map<String, dynamic>>(
          '/loyalty/reward-events/$eventKey/play',
          data: {
            'requestId': requestId,
            if (!isReplay && current.event.rule != null)
              'mockOutcome': _selectedMockOutcome,
          },
          options: options,
        ),
      );
      if (!mounted) return;
      final data = response.data!;
      final next = _RewardEventsOverview.fromJson(data);
      final outcome = data['outcome'] as String? ?? '';
      final reason =
          data['reason'] as String? ?? 'Đã xử lý yêu cầu tham gia sự kiện.';
      if (outcome == 'played' || outcome == 'replayed') {
        _lastRequestIdByEvent[eventKey] = requestId;
      }
      setState(() {
        _loadGeneration++;
        _state = next;
        _selectedEventKey = next.event.key;
        _syncSelectedMockOutcome(next.event);
        _feedbackMessage = reason;
        _hasError = false;
      });
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(reason)));
    } on DioException catch (error) {
      if (!mounted) return;
      final serverMessage = switch (error.response?.data) {
        {'message': final String text} => text,
        _ => null,
      };
      final message =
          serverMessage ??
          'Không thể thực hiện lượt chơi lúc này. Hãy thử lại.';
      setState(() => _feedbackMessage = message);
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(message)));
    } catch (_) {
      if (!mounted) return;
      const message = 'Không thể thực hiện lượt chơi lúc này. Hãy thử lại.';
      setState(() => _feedbackMessage = message);
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text(message)));
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final busy = _loading || _submitting;
    final state = _state;
    return BrowseScreen(
      title: 'Sự kiện có thưởng',
      onRefresh: () => _load(keepFeedback: false),
      actions: [
        TextButton(
          onPressed: busy ? null : _openWallet,
          child: const Text('Mở Ví điểm'),
        ),
        IconButton(
          tooltip: 'Làm mới sự kiện',
          onPressed: busy ? null : () => _load(keepFeedback: false),
          icon: const Icon(Icons.refresh),
        ),
      ],
      children: [
        if (busy) const LinearProgressIndicator(),
        if (_hasError && state == null && !_loading) ...[
          const Text('Không thể tải thông tin sự kiện có thưởng.'),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              onPressed: () => _load(keepFeedback: false),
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
    _RewardEventsOverview state, {
    required bool busy,
  }) {
    final heading = Theme.of(context).textTheme.titleLarge;
    final subheading = Theme.of(context).textTheme.titleMedium;
    final event = state.event;
    final rule = event.rule;
    final replayRequestId = _replayableRequestId(state);

    return [
      Text('Chọn sự kiện & mini-game', style: subheading),
      const SizedBox(height: 8),
      Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          for (final item in state.events)
            ChoiceChip(
              label: Text('${item.title} (${item.statusShortLabel})'),
              selected: item.key == event.key,
              onSelected: busy
                  ? null
                  : (selected) {
                      if (!selected || item.key == event.key) return;
                      _selectedEventKey = item.key;
                      _selectedMockOutcome = 'auto';
                      _load(eventKey: item.key);
                    },
            ),
        ],
      ),
      const SizedBox(height: 16),
      Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(event.title, style: heading),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 4,
                children: [
                  Chip(label: Text(event.gameKindLabel)),
                  Chip(label: Text(event.approvalLabel)),
                ],
              ),
              const SizedBox(height: 8),
              Text(event.description),
              const SizedBox(height: 8),
              Text(event.mechanismNote),
              const Divider(height: 24),
              Text(
                'Ví điểm khả dụng: ${state.availablePoints} điểm · Tổng thưởng sự kiện đã nhận: +${state.summary.allEventsAwardedPoints} điểm (${state.summary.totalWonPlays}/${state.summary.totalPlays} lượt trúng)',
              ),
              const SizedBox(height: 4),
              Text(event.scheduleLabel),
              if (rule != null) ...[
                const SizedBox(height: 4),
                Text('${rule.title} · Thể lệ mẫu v${rule.version}'),
                Text(
                  'Ngày chiến dịch: ${_formatIsoDate(rule.today)} · Múi giờ: ${rule.timeZone}',
                ),
                const SizedBox(height: 4),
                Text(
                  'Lượt khả dụng hôm nay: ${rule.turnsRemaining}/${rule.turnsPerDay} lượt (đã dùng ${rule.turnsUsedToday}/${rule.turnsPerDay})',
                ),
              ],
              const SizedBox(height: 8),
              Text('Trạng thái: ${event.statusReason}'),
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
                rule != null
                    ? 'Chơi thử với kết quả mock tái lập'
                    : 'Kiểm tra trạng thái cơ chế sự kiện',
                style: subheading,
              ),
              const SizedBox(height: 8),
              if (rule != null) ...[
                const Text(
                  'Chọn kết quả mock theo thể lệ mẫu được duyệt (hoặc để Theo lượt mẫu để quay tuần tự tái lập):',
                ),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    ChoiceChip(
                      label: const Text('Theo lượt mẫu (Auto)'),
                      selected: _selectedMockOutcome == 'auto',
                      onSelected: busy
                          ? null
                          : (_) =>
                                setState(() => _selectedMockOutcome = 'auto'),
                    ),
                    for (final option in rule.outcomes)
                      ChoiceChip(
                        label: Text(option.chipLabel),
                        selected: _selectedMockOutcome == option.key,
                        onSelected: busy
                            ? null
                            : (_) => setState(
                                () => _selectedMockOutcome = option.key,
                              ),
                      ),
                  ],
                ),
                const SizedBox(height: 12),
              ] else ...[
                Text(event.mechanismNote),
                const SizedBox(height: 12),
              ],
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  if (event.availability == 'open')
                    FilledButton.icon(
                      onPressed: busy ? null : () => _submitPlay(),
                      icon: const Icon(Icons.casino_outlined),
                      label: const Text('Chơi thử nhận thưởng'),
                    )
                  else
                    OutlinedButton.icon(
                      onPressed: busy ? null : () => _submitPlay(),
                      icon: const Icon(Icons.info_outline),
                      label: Text(event.primaryActionLabel),
                    ),
                  if (replayRequestId != null)
                    OutlinedButton.icon(
                      onPressed: busy
                          ? null
                          : () =>
                                _submitPlay(replayRequestId: replayRequestId),
                      icon: const Icon(Icons.replay_outlined),
                      label: const Text('Phát lại lượt vừa chơi'),
                    ),
                ],
              ),
              if (_feedbackMessage case final feedback?) ...[
                const SizedBox(height: 12),
                Text(feedback),
              ],
            ],
          ),
        ),
      ),
      const SizedBox(height: 24),
      Text('Lịch sử lượt chơi và phần thưởng', style: heading),
      const SizedBox(height: 8),
      if (state.history.isEmpty)
        const Text('Chưa có lượt chơi sự kiện nào.')
      else
        for (final play in state.history)
          Card(
            key: ValueKey(play.id),
            child: ListTile(
              leading: Icon(
                play.rewardPoints > 0
                    ? Icons.redeem_outlined
                    : Icons.history_outlined,
              ),
              title: Text(
                '${play.code} · ${play.eventTitle} (Lượt ${play.turnNumber}/${play.maxTurns})',
              ),
              subtitle: Text(
                '${play.rewardSummary}\n'
                'Ngày ${_formatIsoDate(play.playDate)} · Thể lệ mẫu v${play.ruleVersion} · '
                '${play.ledgerEntryId != null ? 'Đã ghi Ví điểm' : 'Không phát sinh bút toán'}',
              ),
              isThreeLine: true,
              trailing: play.ledgerEntryId != null
                  ? TextButton(
                      onPressed: busy ? null : _openWallet,
                      child: const Text('Xem Ví điểm'),
                    )
                  : null,
            ),
          ),
    ];
  }
}

String _formatIsoDate(String isoDate) {
  final parts = isoDate.split('-');
  if (parts.length != 3) return isoDate;
  return '${parts[2]}/${parts[1]}/${parts[0]}';
}

String _formatInstantShort(String? isoInstant) {
  if (isoInstant == null || isoInstant.isEmpty) return '';
  final parsed = DateTime.tryParse(isoInstant);
  if (parsed == null) return isoInstant;
  final vn = parsed.toUtc().add(const Duration(hours: 7));
  final day = vn.day.toString().padLeft(2, '0');
  final month = vn.month.toString().padLeft(2, '0');
  return '$day/$month/${vn.year}';
}

class _RewardEventsOverview {
  _RewardEventsOverview({
    required this.selectedEventKey,
    required this.event,
    required this.events,
    required this.availablePoints,
    required this.summary,
    required this.history,
  });

  factory _RewardEventsOverview.fromJson(Map<String, dynamic> data) {
    final wallet =
        (data['wallet'] as Map?)?.cast<String, dynamic>() ?? const {};
    return _RewardEventsOverview(
      selectedEventKey: data['selectedEventKey'] as String,
      event: _RewardEventDetail.fromJson(
        (data['event'] as Map).cast<String, dynamic>(),
      ),
      events: (data['events'] as List)
          .cast<Map<dynamic, dynamic>>()
          .map(
            (item) =>
                _RewardEventSummary.fromJson(item.cast<String, dynamic>()),
          )
          .toList(),
      availablePoints: wallet['availablePoints'] as int? ?? 0,
      summary: _MyRewardEventsSummary.fromJson(
        (data['mySummary'] as Map).cast<String, dynamic>(),
      ),
      history: (data['history'] as List)
          .cast<Map<dynamic, dynamic>>()
          .map(
            (item) => _RewardEventPlay.fromJson(item.cast<String, dynamic>()),
          )
          .toList(),
    );
  }

  final String selectedEventKey;
  final _RewardEventDetail event;
  final List<_RewardEventSummary> events;
  final int availablePoints;
  final _MyRewardEventsSummary summary;
  final List<_RewardEventPlay> history;
}

class _RewardEventSummary {
  _RewardEventSummary({
    required this.key,
    required this.title,
    required this.availability,
    required this.approvalStatus,
  });

  factory _RewardEventSummary.fromJson(Map<String, dynamic> data) =>
      _RewardEventSummary(
        key: data['key'] as String,
        title: data['title'] as String,
        availability: data['availability'] as String,
        approvalStatus: data['approvalStatus'] as String,
      );

  final String key;
  final String title;
  final String availability;
  final String approvalStatus;

  String get statusShortLabel => switch (availability) {
    'open' => 'Đang mở',
    'out_of_turns' => 'Hết lượt',
    'period_ended' => 'Đã hết kỳ',
    'pending_mechanism_check' => 'Chờ đối chiếu',
    'not_started' => 'Sắp mở',
    'event_disabled' => 'Tạm dừng',
    _ => availability,
  };
}

class _RewardEventDetail {
  _RewardEventDetail({
    required this.key,
    required this.title,
    required this.description,
    required this.gameKind,
    required this.approvalStatus,
    required this.approvalLabel,
    required this.mechanismNote,
    required this.enabled,
    required this.availability,
    required this.canPlay,
    required this.statusReason,
    required this.startsAt,
    required this.endsAt,
    required this.rule,
  });

  factory _RewardEventDetail.fromJson(Map<String, dynamic> data) =>
      _RewardEventDetail(
        key: data['key'] as String,
        title: data['title'] as String,
        description: data['description'] as String,
        gameKind: data['gameKind'] as String,
        approvalStatus: data['approvalStatus'] as String,
        approvalLabel: data['approvalLabel'] as String,
        mechanismNote: data['mechanismNote'] as String,
        enabled: data['enabled'] as bool,
        availability: data['availability'] as String,
        canPlay: data['canPlay'] as bool,
        statusReason: data['statusReason'] as String,
        startsAt: data['startsAt'] as String?,
        endsAt: data['endsAt'] as String?,
        rule: switch (data['rule']) {
          final Map<dynamic, dynamic> raw =>
            _RewardEventRule.fromJson(raw.cast<String, dynamic>()),
          _ => null,
        },
      );

  final String key;
  final String title;
  final String description;
  final String gameKind;
  final String approvalStatus;
  final String approvalLabel;
  final String mechanismNote;
  final bool enabled;
  final String availability;
  final bool canPlay;
  final String statusReason;
  final String? startsAt;
  final String? endsAt;
  final _RewardEventRule? rule;

  String get gameKindLabel => switch (gameKind) {
    'spin_wheel' => 'Vòng quay may mắn',
    'lucky_shake' => 'Lắc hộp quà',
    'fortune_bag' => 'Túi Thần Tài',
    _ => 'Mini-game sự kiện',
  };

  String get scheduleLabel {
    if (startsAt == null && endsAt == null) {
      return 'Lịch mở: Chưa mở lịch — chờ đối chiếu cơ chế trước khi áp dụng thể lệ thật';
    }
    final startText = _formatInstantShort(startsAt);
    final endText = endsAt != null ? _formatInstantShort(endsAt) : 'Không giới hạn';
    return 'Kỳ sự kiện (GMT+7): $startText – $endText';
  }

  String get primaryActionLabel => switch (availability) {
    'open' => 'Chơi thử nhận thưởng',
    'out_of_turns' => 'Thử chơi khi hết lượt',
    'period_ended' => 'Thử chơi sự kiện hết kỳ',
    'pending_mechanism_check' =>
      key == 'tui-than-tai'
          ? 'Kiểm tra trạng thái Túi Thần Tài'
          : 'Kiểm tra trạng thái cơ chế',
    _ => 'Kiểm tra điều kiện tham gia',
  };
}

class _RewardEventRule {
  _RewardEventRule({
    required this.id,
    required this.version,
    required this.title,
    required this.timeZone,
    required this.today,
    required this.periodKey,
    required this.turnsPerDay,
    required this.turnsUsedToday,
    required this.turnsRemaining,
    required this.outcomes,
  });

  factory _RewardEventRule.fromJson(Map<String, dynamic> data) =>
      _RewardEventRule(
        id: data['id'] as String,
        version: data['version'] as int,
        title: data['title'] as String,
        timeZone: data['timeZone'] as String,
        today: data['today'] as String,
        periodKey: data['periodKey'] as String,
        turnsPerDay: data['turnsPerDay'] as int,
        turnsUsedToday: data['turnsUsedToday'] as int,
        turnsRemaining: data['turnsRemaining'] as int,
        outcomes: (data['outcomes'] as List)
            .cast<Map<dynamic, dynamic>>()
            .map(
              (item) =>
                  _RewardOutcomeOption.fromJson(item.cast<String, dynamic>()),
            )
            .toList(),
      );

  final String id;
  final int version;
  final String title;
  final String timeZone;
  final String today;
  final String periodKey;
  final int turnsPerDay;
  final int turnsUsedToday;
  final int turnsRemaining;
  final List<_RewardOutcomeOption> outcomes;
}

class _RewardOutcomeOption {
  _RewardOutcomeOption({
    required this.key,
    required this.label,
    required this.rewardPoints,
  });

  factory _RewardOutcomeOption.fromJson(Map<String, dynamic> data) =>
      _RewardOutcomeOption(
        key: data['key'] as String,
        label: data['label'] as String,
        rewardPoints: data['rewardPoints'] as int,
      );

  final String key;
  final String label;
  final int rewardPoints;

  String get chipLabel =>
      rewardPoints > 0 ? '$label (+$rewardPoints điểm)' : '$label (0 điểm)';
}

class _MyRewardEventsSummary {
  _MyRewardEventsSummary({
    required this.eventPlays,
    required this.eventWonPlays,
    required this.eventAwardedPoints,
    required this.totalPlays,
    required this.totalWonPlays,
    required this.allEventsAwardedPoints,
  });

  factory _MyRewardEventsSummary.fromJson(Map<String, dynamic> data) =>
      _MyRewardEventsSummary(
        eventPlays: data['eventPlays'] as int? ?? 0,
        eventWonPlays: data['eventWonPlays'] as int? ?? 0,
        eventAwardedPoints: data['eventAwardedPoints'] as int? ?? 0,
        totalPlays: data['totalPlays'] as int? ?? 0,
        totalWonPlays: data['totalWonPlays'] as int? ?? 0,
        allEventsAwardedPoints: data['allEventsAwardedPoints'] as int? ?? 0,
      );

  final int eventPlays;
  final int eventWonPlays;
  final int eventAwardedPoints;
  final int totalPlays;
  final int totalWonPlays;
  final int allEventsAwardedPoints;
}

class _RewardEventPlay {
  _RewardEventPlay({
    required this.id,
    required this.code,
    required this.eventKey,
    required this.eventTitle,
    required this.ruleVersion,
    required this.playDate,
    required this.turnNumber,
    required this.maxTurns,
    required this.requestId,
    required this.outcomeKey,
    required this.outcomeLabel,
    required this.rewardPoints,
    required this.ledgerEntryId,
  });

  factory _RewardEventPlay.fromJson(Map<String, dynamic> data) =>
      _RewardEventPlay(
        id: data['id'] as String,
        code: data['code'] as String,
        eventKey: data['eventKey'] as String,
        eventTitle: data['eventTitle'] as String,
        ruleVersion: data['ruleVersion'] as int,
        playDate: data['playDate'] as String,
        turnNumber: data['turnNumber'] as int,
        maxTurns: data['maxTurns'] as int,
        requestId: data['requestId'] as String? ?? '',
        outcomeKey: data['outcomeKey'] as String,
        outcomeLabel: data['outcomeLabel'] as String,
        rewardPoints: data['rewardPoints'] as int,
        ledgerEntryId: data['ledgerEntryId'] as String?,
      );

  final String id;
  final String code;
  final String eventKey;
  final String eventTitle;
  final int ruleVersion;
  final String playDate;
  final int turnNumber;
  final int maxTurns;
  final String requestId;
  final String outcomeKey;
  final String outcomeLabel;
  final int rewardPoints;
  final String? ledgerEntryId;

  String get rewardSummary => rewardPoints > 0
      ? '$outcomeLabel · +$rewardPoints điểm khả dụng'
      : '$outcomeLabel · 0 điểm thưởng';
}

