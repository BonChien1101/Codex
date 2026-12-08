import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/auth_session.dart';
import 'package:noti_mobile/loyalty_checkin_screen.dart';
import 'package:noti_mobile/points_wallet_screen.dart';

Map<String, dynamic> buildState({
  required bool checkedInToday,
  required int qualifyingPoints,
  required int availablePoints,
  String tierKey = 'silver',
  String tierName = 'Bạc',
  int tierBonus = 5,
}) {
  final claimed = checkedInToday ? 1 : 0;
  final total = 10 + tierBonus;
  final receipt = {
    'id': 'checkin-1',
    'ledgerEntryId': 'ledger-1',
    'date': '2026-12-05',
    'periodKey': '2026-W49',
    'dayNumber': 1,
    'tierKey': tierKey,
    'tierName': tierName,
    'basePoints': 10,
    'bonusPoints': tierBonus,
    'totalPoints': total,
    'ruleVersion': 1,
  };
  return {
    'campaign': {
      'key': 'daily-checkin',
      'ruleId': 'rule-1',
      'ruleVersion': 1,
      'title': 'Điểm danh tuần Noti',
      'timeZone': 'Asia/Ho_Chi_Minh',
      'today': '2026-12-05',
      'periodKey': '2026-W49',
      'periodStart': '2026-11-30',
      'periodEnd': '2026-12-06',
    },
    'membership': {
      'qualifyingPoints': qualifyingPoints,
      'availablePoints': availablePoints,
      'currentTier': {
        'key': tierKey,
        'name': tierName,
        'minPoints': 100,
        'bonusPoints': tierBonus,
        'benefits': 'Cộng thêm 5 điểm khả dụng cho mỗi ngày điểm danh hợp lệ.',
      },
      'nextTier': {
        'key': 'gold',
        'name': 'Vàng',
        'minPoints': 250,
        'bonusPoints': 15,
        'pointsNeeded': 250 - qualifyingPoints,
      },
      'tiers': [
        {
          'key': 'bronze',
          'name': 'Đồng',
          'minPoints': 0,
          'bonusPoints': 0,
          'benefits': 'Nhận điểm cơ bản theo từng mốc ngày điểm danh trong tuần.',
          'current': tierKey == 'bronze',
        },
        {
          'key': 'silver',
          'name': 'Bạc',
          'minPoints': 100,
          'bonusPoints': 5,
          'benefits': 'Cộng thêm 5 điểm khả dụng cho mỗi ngày điểm danh hợp lệ.',
          'current': tierKey == 'silver',
        },
        {
          'key': 'gold',
          'name': 'Vàng',
          'minPoints': 250,
          'bonusPoints': 15,
          'benefits': 'Cộng thêm 15 điểm khả dụng cho mỗi ngày điểm danh hợp lệ.',
          'current': tierKey == 'gold',
        },
      ],
    },
    'status': {
      'checkedInToday': checkedInToday,
      'claimedDaysInPeriod': claimed,
      'todayDayNumber': checkedInToday ? 1 : 1,
      'todayPoints': {'base': 10, 'bonus': tierBonus, 'total': total},
      'todayCheckIn': checkedInToday ? receipt : null,
    },
    'milestones': [
      {
        'dayNumber': 1,
        'basePoints': 10,
        'bonusPoints': tierBonus,
        'totalPoints': total,
        'tierName': tierName,
        'state': checkedInToday ? 'claimed' : 'available',
        'checkedInDate': checkedInToday ? '2026-12-05' : null,
        'ledgerEntryId': checkedInToday ? 'ledger-1' : null,
        'ruleVersion': 1,
      },
      for (final (day, base) in [
        (2, 15),
        (3, 20),
        (4, 25),
        (5, 30),
        (6, 35),
        (7, 50),
      ])
        {
          'dayNumber': day,
          'basePoints': base,
          'bonusPoints': tierBonus,
          'totalPoints': base + tierBonus,
          'tierName': tierName,
          'state': 'upcoming',
          'checkedInDate': null,
          'ledgerEntryId': null,
          'ruleVersion': 1,
        },
    ],
    if (checkedInToday) 'checkIn': receipt,
  };
}

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets(
    'hiển thị hạng, điểm danh theo thể lệ mẫu và đọc bút toán trong Ví điểm',
    (tester) async {
      var claimed = false;
      var failInitialLoad = true;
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
                      'displayName': 'Tài khoản B',
                      'savedItem': 'Tai nghe',
                      'themeMode': 'system',
                    },
                  },
                ),
              );
              return;
            }
            if (options.path == '/loyalty/check-in' &&
                options.method == 'GET') {
              if (failInitialLoad) {
                failInitialLoad = false;
                handler.reject(
                  DioException.badResponse(
                    statusCode: 503,
                    requestOptions: options,
                    response: Response(requestOptions: options, statusCode: 503),
                  ),
                );
                return;
              }
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: buildState(
                    checkedInToday: claimed,
                    qualifyingPoints: claimed ? 135 : 120,
                    availablePoints: claimed ? 135 : 120,
                  ),
                ),
              );
              return;
            }
            if (options.path == '/loyalty/check-in' &&
                options.method == 'POST') {
              claimed = true;
              final next = buildState(
                checkedInToday: true,
                qualifyingPoints: 135,
                availablePoints: 135,
              );
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {'outcome': 'claimed', ...next},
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
                    'balances': {'available': 135, 'pending': 0},
                    'heldPoints': 0,
                    'pointsDebt': 0,
                    'orders': <Map<String, dynamic>>[],
                    'entries': [
                      {
                        'id': 'ledger-1',
                        'balance': 'available',
                        'points': 15,
                        'checkInId': 'checkin-1',
                        'checkInTitle': 'Điểm danh 2026-W49 · Ngày 1',
                        'reason':
                            'Điểm danh ngày 1 (10 điểm mốc ngày + 5 điểm hạng Bạc, thể lệ v1).',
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
            if (settings.name == PointsWalletScreen.route) {
              return MaterialPageRoute<void>(
                settings: settings,
                builder: (_) => PointsWalletScreen(api: api, session: session),
              );
            }
            if (settings.name == LoyaltyCheckInScreen.route) {
              return MaterialPageRoute<void>(
                settings: settings,
                builder: (_) =>
                    LoyaltyCheckInScreen(api: api, session: session),
              );
            }
            return null;
          },
          home: LoyaltyCheckInScreen(api: api, session: session),
        ),
      );
      await tester.pumpAndSettle();

      expect(
        find.text('Đăng nhập để xem hạng thành viên và điểm danh nhận điểm.'),
        findsOneWidget,
      );

      await tester.tap(find.text('Đăng nhập thử'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Tài khoản B'));
      await tester.pumpAndSettle();

      expect(
        find.text('Không thể tải thông tin điểm danh và hạng thành viên.'),
        findsOneWidget,
      );
      await tester.tap(find.text('Thử lại'));
      await tester.pumpAndSettle();

      expect(find.text('Hạng Bạc'), findsOneWidget);
      expect(find.text('Hạng Bạc · Đang áp dụng'), findsOneWidget);
      expect(
        find.text('Kỳ 2026-W49 (30/11/2026 – 06/12/2026)'),
        findsOneWidget,
      );
      expect(
        find.text('Ngày chiến dịch: 05/12/2026 · Múi giờ: Asia/Ho_Chi_Minh'),
        findsOneWidget,
      );
      expect(find.text('Ngày 1 · +15 điểm'), findsOneWidget);
      expect(find.textContaining('Hôm nay · Chưa nhận'), findsOneWidget);

      await tester.tap(find.text('Điểm danh hôm nay'));
      await tester.pumpAndSettle();

      expect(
        find.text('Đã điểm danh ngày 1 · +15 điểm khả dụng.'),
        findsOneWidget,
      );
      expect(find.text('Đã nhận hôm nay'), findsOneWidget);
      expect(
        find.textContaining('Đã nhận · 05/12/2026 · thể lệ v1'),
        findsOneWidget,
      );

      await tester.tap(find.text('Mở Ví điểm'));
      await tester.pumpAndSettle();

      expect(find.text('135 điểm khả dụng'), findsOneWidget);
      expect(find.text('+15 điểm khả dụng'), findsOneWidget);
      expect(
        find.text(
          'Điểm danh 2026-W49 · Ngày 1\n'
          'Điểm danh ngày 1 (10 điểm mốc ngày + 5 điểm hạng Bạc, thể lệ v1).',
        ),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'thiết bị thứ hai bấm điểm danh khi tài khoản đã nhận không cộng thêm lần',
    (tester) async {
      var firstView = true;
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
                    'token': 'device-2-token',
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
            if (options.path == '/loyalty/check-in' &&
                options.method == 'GET') {
              final wasFirst = firstView;
              firstView = false;
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: buildState(
                    checkedInToday: !wasFirst,
                    qualifyingPoints: wasFirst ? 0 : 10,
                    availablePoints: wasFirst ? 0 : 10,
                    tierKey: 'bronze',
                    tierName: 'Đồng',
                    tierBonus: 0,
                  ),
                ),
              );
              return;
            }
            if (options.path == '/loyalty/check-in' &&
                options.method == 'POST') {
              final synced = buildState(
                checkedInToday: true,
                qualifyingPoints: 10,
                availablePoints: 10,
                tierKey: 'bronze',
                tierName: 'Đồng',
                tierBonus: 0,
              );
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {'outcome': 'already_claimed', ...synced},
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
        MaterialApp(home: LoyaltyCheckInScreen(api: api, session: session)),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('Đăng nhập thử'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Tài khoản A'));
      await tester.pumpAndSettle();

      expect(find.text('Điểm danh hôm nay'), findsOneWidget);
      await tester.tap(find.text('Điểm danh hôm nay'));
      await tester.pumpAndSettle();

      expect(
        find.text('Tài khoản đã điểm danh hôm nay. Không cộng thêm lần nhận.'),
        findsOneWidget,
      );
      expect(find.text('Đã nhận hôm nay'), findsOneWidget);
      expect(
        find.text('Điểm xét hạng: 10 điểm · Khả dụng: 10 điểm'),
        findsOneWidget,
      );
    },
  );
}

