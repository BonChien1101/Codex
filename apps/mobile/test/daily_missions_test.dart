import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/auth_session.dart';
import 'package:noti_mobile/daily_missions_screen.dart';
import 'package:noti_mobile/offer_details_screen.dart';
import 'package:noti_mobile/points_wallet_screen.dart';

Map<String, dynamic> buildMissionsPayload({
  required bool dealJoined,
  required int dealProgress,
  required int activeRuleVersion,
  int dealRuleVersion = 1,
  bool orderJoined = false,
  String orderState = 'not_started',
  String? orderHint,
  List<Map<String, dynamic>> history = const [],
}) {
  final dealCompleted = dealProgress >= 2;
  final dealState = !dealJoined
      ? 'not_started'
      : dealCompleted
      ? 'completed'
      : 'in_progress';
  return {
    'campaign': {
      'key': 'daily-missions',
      'ruleId': 'rule-mission-1',
      'ruleVersion': activeRuleVersion,
      'title': 'Nhiệm vụ hằng ngày Noti',
      'timeZone': 'Asia/Ho_Chi_Minh',
      'today': '2026-12-06',
      'periodKey': '2026-W49',
      'periodStart': '2026-11-30',
      'periodEnd': '2026-12-06',
      'expired': false,
    },
    'availablePoints': dealCompleted ? 20 : 0,
    'missions': [
      {
        'missionKey': 'deal-explorer',
        'participationId': dealJoined ? 'part-deal-1' : null,
        'missionDate': '2026-12-06',
        'title': 'Khám phá 2 deal còn hạn',
        'description':
            'Mở xem chi tiết 2 deal khác nhau còn hiệu lực trong ngày chiến dịch.',
        'eventKind': 'deal_view',
        'targetCount': 2,
        'minOrderPoints': 0,
        'rewardPoints': 20,
        'progressCount': dealProgress,
        'remainingCount': 2 - dealProgress,
        'state': dealState,
        'ruleVersion': dealRuleVersion,
        'ruleLocked': dealJoined,
        'timeZone': 'Asia/Ho_Chi_Minh',
        'recordedEvents': [
          if (dealProgress >= 1) 'Bình giữ nhiệt',
          if (dealProgress >= 2) 'Tai nghe Bluetooth',
        ],
        'verificationHint': dealJoined
            ? null
            : 'Bấm Tham gia nhiệm vụ trước khi thực hiện để khóa thể lệ và ghi nhận tiến độ.',
      },
      {
        'missionKey': 'qualifying-order',
        'participationId': orderJoined ? 'part-order-1' : null,
        'missionDate': '2026-12-06',
        'title': 'Đơn mua đủ chuẩn trong ngày',
        'description':
            'Có 1 đơn mua khớp lượt nhấp được sàn đối soát duyệt từ 100 điểm trở lên trong ngày chiến dịch.',
        'eventKind': 'qualifying_order',
        'targetCount': 1,
        'minOrderPoints': activeRuleVersion == 2 && !orderJoined ? 80 : 100,
        'rewardPoints': activeRuleVersion == 2 && !orderJoined ? 50 : 35,
        'progressCount': orderState == 'completed' ? 1 : 0,
        'remainingCount': orderState == 'completed' ? 0 : 1,
        'state': orderState,
        'ruleVersion': orderJoined ? 1 : activeRuleVersion,
        'ruleLocked': orderJoined,
        'timeZone': 'Asia/Ho_Chi_Minh',
        'recordedEvents': <String>[],
        'verificationHint': orderHint,
      },
    ],
    'history': history,
  };
}

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets(
    'tham gia nhiệm vụ hằng ngày, xem tiến độ đủ/chưa đủ/hết hạn/đổi thể lệ và đối chiếu Ví điểm',
    (tester) async {
      var failInitial = true;
      var dealJoined = false;
      var dealProgress = 0;
      var activeRuleVersion = 1;
      final viewedOffers = <String>{};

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
            if (options.path == '/loyalty/missions' &&
                options.method == 'GET') {
              if (failInitial) {
                failInitial = false;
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
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: buildMissionsPayload(
                    dealJoined: dealJoined,
                    dealProgress: dealProgress,
                    activeRuleVersion: activeRuleVersion,
                    orderJoined: false,
                    orderState: 'not_started',
                    history: [
                      {
                        'id': 'hist-expired-1',
                        'title': 'Khám phá 2 deal còn hạn',
                        'missionDate': '2026-12-05',
                        'progressCount': 1,
                        'targetCount': 2,
                        'rewardPoints': 20,
                        'state': 'expired',
                        'ruleVersion': 1,
                      },
                    ],
                  ),
                ),
              );
              return;
            }
            if (options.path == '/loyalty/missions/deal-explorer/join' &&
                options.method == 'POST') {
              dealJoined = true;
              // Simulate rule v2 published right after deal-explorer locked v1!
              activeRuleVersion = 2;
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'outcome': 'joined',
                    ...buildMissionsPayload(
                      dealJoined: true,
                      dealProgress: dealProgress,
                      activeRuleVersion: activeRuleVersion,
                      dealRuleVersion: 1,
                      history: [
                        {
                          'id': 'hist-expired-1',
                          'title': 'Khám phá 2 deal còn hạn',
                          'missionDate': '2026-12-05',
                          'progressCount': 1,
                          'targetCount': 2,
                          'rewardPoints': 20,
                          'state': 'expired',
                          'ruleVersion': 1,
                        },
                      ],
                    ),
                  },
                ),
              );
              return;
            }
            if (options.path.startsWith('/offers/')) {
              final id = options.path.split('/').last;
              final expired = id == 'tote';
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'id': id,
                    'kind': 'deal',
                    'title': switch (id) {
                      'thermos' => 'Bình giữ nhiệt',
                      'earbuds' => 'Tai nghe Bluetooth',
                      _ => 'Túi tote canvas',
                    },
                    'description': 'Mô tả ưu đãi mẫu',
                    'marketplaceId': 'shopee',
                    'marketplaceName': 'Shopee',
                    'categoryId': 'home',
                    'categoryName': 'Nhà cửa',
                    'priceVnd': 159000,
                    'voucherCode': null,
                    'expiresAt': expired
                        ? '2026-11-28T00:00:00.000Z'
                        : '2027-03-01T00:00:00.000Z',
                    'expired': expired,
                    'terms': null,
                    'imageAsset': null,
                    'videoAsset': null,
                    'hasAffiliateLink': !expired,
                  },
                ),
              );
              return;
            }
            if (options.path == '/loyalty/missions/deal-views' &&
                options.method == 'POST') {
              final body = options.data as Map<String, dynamic>;
              final offerId = body['offerId'] as String;
              String outcome;
              var awarded = 0;
              if (offerId == 'tote') {
                outcome = 'offer_expired';
              } else if (dealProgress >= 2) {
                outcome = 'already_completed';
              } else if (!viewedOffers.add(offerId)) {
                outcome = 'duplicate_event';
              } else {
                dealProgress += 1;
                if (dealProgress >= 2) {
                  outcome = 'completed';
                  awarded = 20;
                } else {
                  outcome = 'progressed';
                }
              }
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'outcome': outcome,
                    'hasDealMissionToday': true,
                    'updates': [
                      {
                        'participationId': 'part-deal-1',
                        'missionKey': 'deal-explorer',
                        'title': 'Khám phá 2 deal còn hạn',
                        'outcome': outcome,
                        'state': dealProgress >= 2 ? 'completed' : 'in_progress',
                        'progressCount': dealProgress,
                        'targetCount': 2,
                        'rewardPoints': 20,
                        'awardedPoints': awarded,
                        'ruleVersion': 1,
                      },
                    ],
                    ...buildMissionsPayload(
                      dealJoined: true,
                      dealProgress: dealProgress,
                      activeRuleVersion: activeRuleVersion,
                      dealRuleVersion: 1,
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
                    'balances': {'available': 20, 'pending': 0},
                    'heldPoints': 0,
                    'pointsDebt': 0,
                    'orders': <Map<String, dynamic>>[],
                    'entries': [
                      {
                        'id': 'ledger-mission-1',
                        'balance': 'available',
                        'points': 20,
                        'missionParticipationId': 'part-deal-1',
                        'missionTitle':
                            'Nhiệm vụ 2026-12-06 · Khám phá 2 deal còn hạn',
                        'reason':
                            'Hoàn thành nhiệm vụ Khám phá 2 deal còn hạn (2/2, thể lệ v1).',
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
            if (uri?.path == DailyMissionsScreen.route) {
              return MaterialPageRoute<void>(
                settings: settings,
                builder: (_) => DailyMissionsScreen(api: api, session: session),
              );
            }
            if (uri?.path == PointsWalletScreen.route) {
              return MaterialPageRoute<void>(
                settings: settings,
                builder: (_) => PointsWalletScreen(api: api, session: session),
              );
            }
            if (uri != null &&
                uri.pathSegments.length == 2 &&
                uri.pathSegments.first == 'offers') {
              return MaterialPageRoute<void>(
                settings: settings,
                builder: (_) => OfferDetailsScreen(
                  api: api,
                  offerId: uri.pathSegments.last,
                  session: session,
                ),
              );
            }
            return null;
          },
          home: DailyMissionsScreen(api: api, session: session),
        ),
      );
      await tester.pumpAndSettle();

      expect(
        find.text(
          'Đăng nhập để tham gia nhiệm vụ hằng ngày và nhận điểm thưởng.',
        ),
        findsOneWidget,
      );
      await tester.tap(find.text('Đăng nhập thử'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Tài khoản A'));
      await tester.pumpAndSettle();

      expect(
        find.text('Không thể tải danh sách nhiệm vụ hằng ngày.'),
        findsOneWidget,
      );
      await tester.tap(find.text('Thử lại'));
      await tester.pumpAndSettle();

      expect(
        find.text('Nhiệm vụ hằng ngày Noti · Thể lệ v1'),
        findsOneWidget,
      );
      expect(find.text('Tiến độ: 0/2 · Chưa tham gia'), findsOneWidget);
      // Expired history entry from previous day is shown clearly.
      expect(
        find.text('Khám phá 2 deal còn hạn · 05/12/2026'),
        findsOneWidget,
      );
      expect(
        find.textContaining('Tiến độ 1/2 · Đã hết hạn (0 điểm)'),
        findsOneWidget,
      );

      // Join deal-explorer; rule v2 becomes active while deal-explorer keeps locked v1.
      await tester.tap(find.text('Tham gia nhiệm vụ').first);
      await tester.pumpAndSettle();
      expect(
        find.text('Nhiệm vụ hằng ngày Noti · Thể lệ v2'),
        findsOneWidget,
      );
      expect(
        find.text('+20 điểm khả dụng · Giữ thể lệ v1 đã bắt đầu'),
        findsOneWidget,
      );
      expect(
        find.text('+50 điểm khả dụng · Thể lệ v2'),
        findsOneWidget,
      );

      // Open 1st deal -> 1/2 (insufficient).
      final nav = tester.state<NavigatorState>(find.byType(Navigator));
      nav.pushNamed('/offers/thermos');
      await tester.pumpAndSettle();
      expect(
        find.text(
          'Tiến độ nhiệm vụ: Khám phá 2 deal còn hạn · 1/2 (chưa đủ điều kiện nhận thưởng).',
        ),
        findsOneWidget,
      );
      nav.pop();
      await tester.pumpAndSettle();

      // Re-open same deal -> duplicate event does not increase progress.
      nav.pushNamed('/offers/thermos');
      await tester.pumpAndSettle();
      expect(
        find.text(
          'Sự kiện lặp: Deal này đã được ghi nhận (1/2), không cộng thêm tiến độ.',
        ),
        findsOneWidget,
      );
      nav.pop();
      await tester.pumpAndSettle();

      // Open expired deal -> offer_expired does not increase progress.
      nav.pushNamed('/offers/tote');
      await tester.pumpAndSettle();
      expect(
        find.text(
          'Deal đã hết hạn nên không tính vào tiến độ nhiệm vụ (1/2).',
        ),
        findsOneWidget,
      );
      nav.pop();
      await tester.pumpAndSettle();

      // Open 2nd distinct active deal -> 2/2 completed (+20 available points).
      nav.pushNamed('/offers/earbuds');
      await tester.pumpAndSettle();
      expect(
        find.text(
          'Nhiệm vụ hoàn thành: Khám phá 2 deal còn hạn · Tiến độ 2/2 · +20 điểm khả dụng.',
        ),
        findsOneWidget,
      );
      await tester.tap(find.text('Xem nhiệm vụ'));
      await tester.pumpAndSettle();

      expect(
        find.text('Tiến độ: 2/2 · Đã hoàn thành (+20 điểm)'),
        findsOneWidget,
      );
      expect(find.text('Đã nhận thưởng'), findsOneWidget);

      await tester.tap(find.text('Mở Ví điểm'));
      await tester.pumpAndSettle();
      expect(find.text('20 điểm khả dụng'), findsOneWidget);
      expect(find.text('+20 điểm khả dụng'), findsOneWidget);
      expect(
        find.text(
          'Nhiệm vụ 2026-12-06 · Khám phá 2 deal còn hạn\n'
          'Hoàn thành nhiệm vụ Khám phá 2 deal còn hạn (2/2, thể lệ v1).',
        ),
        findsOneWidget,
      );
    },
  );
}

