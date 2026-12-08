import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/auth_session.dart';
import 'package:noti_mobile/points_wallet_screen.dart';
import 'package:noti_mobile/reward_events_screen.dart';

Map<String, dynamic> buildRewardEventsPayload({
  required String selectedKey,
  required List<Map<String, dynamic>> history,
  required int availablePoints,
}) {
  final wheelPlaysToday = history
      .where(
        (item) =>
            item['eventKey'] == 'vong-quay-san-sale-mau' &&
            item['playDate'] == '2026-12-07',
      )
      .length;
  final wheelRemaining = (2 - wheelPlaysToday).clamp(0, 2);
  final wheelAvailability = wheelRemaining > 0 ? 'open' : 'out_of_turns';

  final detailedEvents = <String, Map<String, dynamic>>{
    'vong-quay-san-sale-mau': {
      'key': 'vong-quay-san-sale-mau',
      'title': 'Vòng quay săn sale mẫu',
      'description':
          'Mini-game quay thưởng hằng ngày dùng thể lệ mẫu được duyệt cho bản thử.',
      'gameKind': 'spin_wheel',
      'approvalStatus': 'approved_sample',
      'approvalLabel': 'Thể lệ mẫu được duyệt cho bản thử',
      'mechanismNote':
          'Áp dụng thể lệ mẫu được duyệt cho bản thử (2 lượt mỗi ngày theo múi giờ chiến dịch).',
      'enabled': true,
      'availability': wheelAvailability,
      'canPlay': wheelAvailability == 'open',
      'statusReason': wheelRemaining > 0
          ? 'Còn $wheelRemaining/2 lượt chơi trong ngày 2026-12-07 (Asia/Ho_Chi_Minh).'
          : 'Đã dùng hết 2/2 lượt của ngày 2026-12-07 (Asia/Ho_Chi_Minh). Lượt mới mở khi sang ngày chiến dịch tiếp theo.',
      'startsAt': '2026-11-10T00:00:00.000Z',
      'endsAt': '2027-03-01T00:00:00.000Z',
      'rule': {
        'id': 'rule-wheel-1',
        'version': 1,
        'title': 'Thể lệ mẫu vòng quay bản thử',
        'timeZone': 'Asia/Ho_Chi_Minh',
        'today': '2026-12-07',
        'periodKey': '2026-W50',
        'nextTurnResetAt': '2026-12-07T17:00:00.000Z',
        'turnsPerDay': 2,
        'turnsUsedToday': wheelPlaysToday,
        'turnsRemaining': wheelRemaining,
        'outcomes': const [
          {
            'key': 'bonus_15',
            'sortOrder': 1,
            'label': 'Thưởng 15 điểm khả dụng',
            'rewardPoints': 15,
            'weight': 4,
          },
          {
            'key': 'bonus_30',
            'sortOrder': 2,
            'label': 'Giải may mắn 30 điểm khả dụng',
            'rewardPoints': 30,
            'weight': 2,
          },
          {
            'key': 'good_luck',
            'sortOrder': 3,
            'label': 'Chúc may mắn lần sau',
            'rewardPoints': 0,
            'weight': 2,
          },
        ],
      },
    },
    'lac-hop-qua-cuoi-tuan-mau': {
      'key': 'lac-hop-qua-cuoi-tuan-mau',
      'title': 'Lắc hộp quà cuối tuần mẫu',
      'description':
          'Sự kiện mini-game mẫu đã kết thúc kỳ tham gia để kiểm thử tái lập ca hết kỳ.',
      'gameKind': 'lucky_shake',
      'approvalStatus': 'approved_sample',
      'approvalLabel': 'Thể lệ mẫu được duyệt cho bản thử',
      'mechanismNote':
          'Áp dụng thể lệ mẫu được duyệt cho bản thử; kỳ tham gia của đợt mẫu này đã kết thúc.',
      'enabled': true,
      'availability': 'period_ended',
      'canPlay': false,
      'statusReason':
          'Sự kiện đã kết thúc kỳ tham gia. Bạn vẫn xem được thể lệ mẫu và lịch sử thưởng.',
      'startsAt': '2026-10-20T00:00:00.000Z',
      'endsAt': '2026-11-20T00:00:00.000Z',
      'rule': {
        'id': 'rule-shake-1',
        'version': 1,
        'title': 'Thể lệ mẫu lắc hộp quà bản thử',
        'timeZone': 'Asia/Ho_Chi_Minh',
        'today': '2026-12-07',
        'periodKey': '2026-W50',
        'nextTurnResetAt': '2026-12-07T17:00:00.000Z',
        'turnsPerDay': 1,
        'turnsUsedToday': 0,
        'turnsRemaining': 1,
        'outcomes': const [
          {
            'key': 'gift_20',
            'sortOrder': 1,
            'label': 'Hộp quà 20 điểm khả dụng',
            'rewardPoints': 20,
            'weight': 3,
          },
          {
            'key': 'good_luck',
            'sortOrder': 2,
            'label': 'Chúc may mắn lần sau',
            'rewardPoints': 0,
            'weight': 1,
          },
        ],
      },
    },
    'tui-than-tai': {
      'key': 'tui-than-tai',
      'title': 'Túi Thần Tài',
      'description':
          'Chương trình Túi Thần Tài ghi nhận từ bản tham chiếu, chờ đối chiếu cơ chế.',
      'gameKind': 'fortune_bag',
      'approvalStatus': 'pending_mechanism_check',
      'approvalLabel': 'Chờ đối chiếu cơ chế trước khi dùng thể lệ thật',
      'mechanismNote':
          'Cơ chế nguồn lượt chơi, lịch mở, hạn mức tồn thưởng và cách trao giải của Túi Thần Tài cần đối chiếu trước khi dùng thể lệ thật.',
      'enabled': false,
      'availability': 'pending_mechanism_check',
      'canPlay': false,
      'statusReason':
          'Cơ chế nguồn lượt chơi, lịch mở, hạn mức tồn thưởng và cách trao giải của Túi Thần Tài cần đối chiếu trước khi dùng thể lệ thật.',
      'startsAt': null,
      'endsAt': null,
      'rule': null,
    },
  };

  final selected = detailedEvents[selectedKey] ?? detailedEvents.values.first;
  final eventHistory =
      history.where((item) => item['eventKey'] == selectedKey).toList();
  final totalAwarded = history.fold<int>(
    0,
    (sum, item) => sum + (item['rewardPoints'] as int),
  );

  return {
    'mockedAt': '2026-12-07T08:00:00.000Z',
    'selectedEventKey': selected['key'],
    'event': selected,
    'events': [
      for (final item in detailedEvents.values)
        {
          'key': item['key'],
          'title': item['title'],
          'gameKind': item['gameKind'],
          'approvalStatus': item['approvalStatus'],
          'approvalLabel': item['approvalLabel'],
          'enabled': item['enabled'],
          'availability': item['availability'],
          'canPlay': item['canPlay'],
          'ruleVersion': (item['rule'] as Map<String, dynamic>?)?['version'],
          'turnsPerDay':
              (item['rule'] as Map<String, dynamic>?)?['turnsPerDay'] ?? 0,
          'turnsUsedToday':
              (item['rule'] as Map<String, dynamic>?)?['turnsUsedToday'] ?? 0,
          'turnsRemaining':
              (item['rule'] as Map<String, dynamic>?)?['turnsRemaining'] ?? 0,
          'startsAt': item['startsAt'],
          'endsAt': item['endsAt'],
        },
    ],
    'wallet': {'availablePoints': availablePoints},
    'mySummary': {
      'eventPlays': eventHistory.length,
      'eventWonPlays':
          eventHistory.where((item) => (item['rewardPoints'] as int) > 0).length,
      'eventAwardedPoints': eventHistory.fold<int>(
        0,
        (sum, item) => sum + (item['rewardPoints'] as int),
      ),
      'totalPlays': history.length,
      'totalWonPlays':
          history.where((item) => (item['rewardPoints'] as int) > 0).length,
      'allEventsAwardedPoints': totalAwarded,
    },
    'history': history,
  };
}

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets(
    'hiển thị Thể lệ mẫu được duyệt, tái lập ca thành công, phát lại, hết lượt, hết kỳ, Túi Thần Tài chờ đối chiếu và đối chiếu Ví điểm',
    (tester) async {
      var failInitialLoad = true;
      var availablePoints = 0;
      final history = <Map<String, dynamic>>[];
      final seenRequests = <String, Map<String, dynamic>>{};

      final api = Dio(BaseOptions(baseUrl: 'http://127.0.0.1:3000'));
      api.interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) {
            if (options.path == '/auth/session') {
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 201,
                  data: {
                    'token': 'demo-token',
                    'account': {
                      'displayName': 'Tài khoản A',
                      'savedItem': 'Đèn bàn',
                      'themeMode': 'system',
                    },
                  },
                ),
              );
              return;
            }
            if (options.path == '/loyalty/reward-events' &&
                options.method == 'GET') {
              if (failInitialLoad) {
                failInitialLoad = false;
                handler.reject(
                  DioException.badResponse(
                    statusCode: 503,
                    requestOptions: options,
                    response: Response(
                      requestOptions: options,
                      statusCode: 503,
                    ),
                  ),
                );
                return;
              }
              final key =
                  (options.queryParameters['event'] as String?) ??
                  'vong-quay-san-sale-mau';
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: buildRewardEventsPayload(
                    selectedKey: key,
                    history: history,
                    availablePoints: availablePoints,
                  ),
                ),
              );
              return;
            }
            if (options.path.startsWith('/loyalty/reward-events/') &&
                options.path.endsWith('/play') &&
                options.method == 'POST') {
              final segments = Uri.parse(options.path).pathSegments;
              final eventKey = segments[2];
              final body = (options.data as Map).cast<String, dynamic>();
              final requestId = body['requestId'] as String;
              final mockOutcome = (body['mockOutcome'] as String?) ?? 'auto';

              if (seenRequests.containsKey(requestId)) {
                final previous = seenRequests[requestId]!;
                handler.resolve(
                  Response<Map<String, dynamic>>(
                    requestOptions: options,
                    statusCode: 200,
                    data: {
                      'outcome': 'replayed',
                      'eligible': true,
                      'replayed': true,
                      'play': previous,
                      'reason':
                          'Phát lại yêu cầu ${previous['code']}: giữ nguyên kết quả "${previous['outcomeLabel']}", không trừ thêm lượt và không ghi trùng điểm thưởng.',
                      ...buildRewardEventsPayload(
                        selectedKey: eventKey,
                        history: history,
                        availablePoints: availablePoints,
                      ),
                    },
                  ),
                );
                return;
              }

              if (eventKey == 'tui-than-tai') {
                handler.resolve(
                  Response<Map<String, dynamic>>(
                    requestOptions: options,
                    statusCode: 200,
                    data: {
                      'outcome': 'pending_mechanism_check',
                      'eligible': false,
                      'replayed': false,
                      'play': null,
                      'reason':
                          'Cơ chế nguồn lượt chơi, lịch mở, hạn mức tồn thưởng và cách trao giải của Túi Thần Tài cần đối chiếu trước khi dùng thể lệ thật.',
                      ...buildRewardEventsPayload(
                        selectedKey: eventKey,
                        history: history,
                        availablePoints: availablePoints,
                      ),
                    },
                  ),
                );
                return;
              }

              if (eventKey == 'lac-hop-qua-cuoi-tuan-mau') {
                handler.resolve(
                  Response<Map<String, dynamic>>(
                    requestOptions: options,
                    statusCode: 200,
                    data: {
                      'outcome': 'period_ended',
                      'eligible': false,
                      'replayed': false,
                      'play': null,
                      'reason':
                          'Sự kiện "Lắc hộp quà cuối tuần mẫu" đã kết thúc kỳ tham gia. Không phát sinh lượt chơi hay điểm thưởng mới.',
                      ...buildRewardEventsPayload(
                        selectedKey: eventKey,
                        history: history,
                        availablePoints: availablePoints,
                      ),
                    },
                  ),
                );
                return;
              }

              final usedToday = history
                  .where((item) => item['eventKey'] == eventKey)
                  .length;
              if (usedToday >= 2) {
                handler.resolve(
                  Response<Map<String, dynamic>>(
                    requestOptions: options,
                    statusCode: 200,
                    data: {
                      'outcome': 'out_of_turns',
                      'eligible': false,
                      'replayed': false,
                      'play': null,
                      'reason':
                          'Bạn đã dùng hết 2/2 lượt chơi của ngày 2026-12-07 (Asia/Ho_Chi_Minh). Lượt mới sẽ mở khi sang ngày chiến dịch tiếp theo.',
                      ...buildRewardEventsPayload(
                        selectedKey: eventKey,
                        history: history,
                        availablePoints: availablePoints,
                      ),
                    },
                  ),
                );
                return;
              }

              final turnNumber = usedToday + 1;
              final (key, label, points) = switch (mockOutcome) {
                'bonus_30' => ('bonus_30', 'Giải may mắn 30 điểm khả dụng', 30),
                'good_luck' => ('good_luck', 'Chúc may mắn lần sau', 0),
                _ => ('bonus_15', 'Thưởng 15 điểm khả dụng', 15),
              };
              availablePoints += points;
              final play = {
                'id': 'play-$turnNumber',
                'code': 'SKCT-$turnNumber',
                'eventKey': eventKey,
                'eventTitle': 'Vòng quay săn sale mẫu',
                'gameKind': 'spin_wheel',
                'ruleVersion': 1,
                'timeZone': 'Asia/Ho_Chi_Minh',
                'playDate': '2026-12-07',
                'periodKey': '2026-W50',
                'turnNumber': turnNumber,
                'maxTurns': 2,
                'requestId': requestId,
                'mockOutcomeMode': mockOutcome,
                'outcomeKey': key,
                'outcomeLabel': label,
                'rewardPoints': points,
                'ledgerEntryId': points > 0 ? 'ledger-$turnNumber' : null,
                'createdAt': '2026-12-07T08:00:00.000Z',
              };
              seenRequests[requestId] = play;
              history.insert(0, play);

              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'outcome': 'played',
                    'eligible': true,
                    'replayed': false,
                    'play': play,
                    'reason': points > 0
                        ? 'Lượt $turnNumber/2 (SKCT-$turnNumber): $label · +$points điểm khả dụng đã ghi vào Ví điểm.'
                        : 'Lượt $turnNumber/2 (SKCT-$turnNumber): $label · 0 điểm thưởng.',
                    ...buildRewardEventsPayload(
                      selectedKey: eventKey,
                      history: history,
                      availablePoints: availablePoints,
                    ),
                  },
                ),
              );
              return;
            }
            if (options.path == '/account/points-wallet') {
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'balances': {'available': availablePoints, 'pending': 0},
                    'heldPoints': 0,
                    'pointsDebt': 0,
                    'orders': <Map<String, dynamic>>[],
                    'entries': [
                      for (final play in history)
                        if ((play['rewardPoints'] as int) > 0)
                          {
                            'id': play['ledgerEntryId'],
                            'balance': 'available',
                            'points': play['rewardPoints'],
                            'rewardEventPlayId': play['id'],
                            'rewardEventPlayCode': play['code'],
                            'rewardEventKey': play['eventKey'],
                            'rewardEventTitle':
                                'Sự kiện có thưởng ${play['code']} · ${play['eventTitle']}',
                            'rewardEventOutcomeLabel': play['outcomeLabel'],
                            'ruleVersion': play['ruleVersion'],
                            'reason':
                                '${play['eventTitle']} · Lượt ${play['turnNumber']}/2 ngày 2026-12-07: ${play['outcomeLabel']} (thể lệ mẫu v1).',
                          },
                    ],
                  },
                ),
              );
              return;
            }
            handler.reject(
              DioException(
                requestOptions: options,
                error: 'Unexpected path ${options.path}',
              ),
            );
          },
        ),
      );

      final session = AuthSession(api);
      addTearDown(session.dispose);
      addTearDown(api.close);
      await session.restore();

      await tester.pumpWidget(
        MaterialApp(
          onGenerateRoute: (settings) {
            final uri = Uri.tryParse(settings.name ?? '');
            if (uri?.path == PointsWalletScreen.route) {
              return MaterialPageRoute<void>(
                settings: settings,
                builder: (_) => PointsWalletScreen(api: api, session: session),
              );
            }
            if (uri?.path == RewardEventsScreen.route) {
              return MaterialPageRoute<void>(
                settings: settings,
                builder: (_) => RewardEventsScreen(
                  api: api,
                  session: session,
                  initialEventKey: uri?.queryParameters['event'],
                ),
              );
            }
            return null;
          },
          home: RewardEventsScreen(api: api, session: session),
        ),
      );
      await tester.pumpAndSettle();

      Future<void> tapText(String text) async {
        final target = find.text(text).first;
        await tester.ensureVisible(target);
        await tester.tap(target);
        await tester.pumpAndSettle();
      }

      // Guest prompt -> sign in as Account A
      expect(
        find.text(
          'Đăng nhập để xem thể lệ mẫu, lượt chơi và tham gia sự kiện có thưởng.',
        ),
        findsOneWidget,
      );
      await tapText('Đăng nhập thử');
      await tapText('Tài khoản A');

      // Initial error & retry
      expect(
        find.text('Không thể tải thông tin sự kiện có thưởng.'),
        findsOneWidget,
      );
      await tapText('Thử lại');

      expect(find.text('Thể lệ mẫu được duyệt cho bản thử'), findsWidgets);
      expect(
        find.textContaining('Lượt khả dụng hôm nay: 2/2 lượt'),
        findsOneWidget,
      );

      // 1) Turn 1: select +30 mock outcome and play -> +30 points, 1/2 turns remaining
      await tapText('Giải may mắn 30 điểm khả dụng (+30 điểm)');
      await tapText('Chơi thử nhận thưởng');
      expect(
        find.textContaining(
          '(SKCT-1): Giải may mắn 30 điểm khả dụng · +30 điểm khả dụng',
        ),
        findsWidgets,
      );
      expect(
        find.textContaining('Lượt khả dụng hôm nay: 1/2 lượt'),
        findsOneWidget,
      );

      // 2) Replay Turn 1 -> does NOT consume turn (still 1/2) and does NOT add duplicate points (still 30)
      await tapText('Phát lại lượt vừa chơi');
      expect(
        find.textContaining('Phát lại yêu cầu SKCT-1'),
        findsWidgets,
      );
      expect(
        find.textContaining('Lượt khả dụng hôm nay: 1/2 lượt'),
        findsOneWidget,
      );

      // 3) Turn 2: select 0-point mock outcome -> 0/2 turns remaining
      await tapText('Chúc may mắn lần sau (0 điểm)');
      await tapText('Chơi thử nhận thưởng');
      expect(
        find.textContaining('Lượt khả dụng hôm nay: 0/2 lượt'),
        findsOneWidget,
      );

      // 4) Out of turns -> server verifies and returns out_of_turns
      await tapText('Thử chơi khi hết lượt');
      expect(
        find.textContaining('Bạn đã dùng hết 2/2 lượt chơi của ngày 2026-12-07'),
        findsWidgets,
      );

      // 5) Ended event -> server verifies and returns period_ended
      await tapText('Lắc hộp quà cuối tuần mẫu (Đã hết kỳ)');
      await tapText('Thử chơi sự kiện hết kỳ');
      expect(
        find.textContaining('đã kết thúc kỳ tham gia'),
        findsWidgets,
      );

      // 6) Túi Thần Tài -> pending mechanism check before using real rules
      await tapText('Túi Thần Tài (Chờ đối chiếu)');
      expect(
        find.text('Chờ đối chiếu cơ chế trước khi dùng thể lệ thật'),
        findsWidgets,
      );
      await tapText('Kiểm tra trạng thái Túi Thần Tài');
      expect(
        find.textContaining('Túi Thần Tài cần đối chiếu trước khi dùng thể lệ thật'),
        findsWidgets,
      );

      // 7) Verify Points Wallet contains ONLY 1 entry (+30 points) and tapping it opens RewardEventsScreen
      await tapText('Mở Ví điểm');
      expect(find.text('30 điểm khả dụng'), findsOneWidget);
      expect(find.text('+30 điểm khả dụng'), findsOneWidget);
      expect(
        find.textContaining('Sự kiện có thưởng SKCT-1 · Vòng quay săn sale mẫu'),
        findsOneWidget,
      );
      await tapText('+30 điểm khả dụng');
      expect(find.text('Sự kiện có thưởng'), findsOneWidget);
    },
  );
}

