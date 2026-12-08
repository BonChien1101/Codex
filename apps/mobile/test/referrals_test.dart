import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/auth_session.dart';
import 'package:noti_mobile/points_wallet_screen.dart';
import 'package:noti_mobile/referrals_screen.dart';

Map<String, dynamic> buildReferralsPayload({
  required int activeRuleVersion,
  String? myCode,
  Map<String, dynamic>? invitedBy,
  List<Map<String, dynamic>> invitedReferrals = const [],
  int availablePoints = 0,
}) {
  return {
    'campaign': {
      'key': 'friend-referrals',
      'ruleId': 'rule-ref-$activeRuleVersion',
      'ruleVersion': activeRuleVersion,
      'title': 'Giới thiệu bạn bè Noti',
      'timeZone': 'Asia/Ho_Chi_Minh',
      'today': '2026-12-05',
      'periodKey': '2026-W49',
      'periodStart': '2026-11-30',
      'periodEnd': '2026-12-06',
      'targetOrders': 1,
      'minOrderPoints': activeRuleVersion == 2 ? 80 : 100,
      'completionHours': 168,
      'inviterRewardPoints': activeRuleVersion == 2 ? 80 : 50,
      'inviteeRewardPoints': activeRuleVersion == 2 ? 0 : 30,
      'maxReferralsPerInviter': 50,
      'endsAt': null,
      'expired': false,
      'sampleExpiredCode': 'NOTI-HET-HAN',
    },
    'availablePoints': availablePoints,
    'myCode': myCode == null
        ? null
        : {
            'id': 'code-1',
            'code': myCode,
            'shareText': 'Nhập mã giới thiệu $myCode trên Noti.',
            'ruleVersion': 1,
            'startsAt': '2026-12-05T08:00:00.000Z',
            'expiresAt': null,
            'expired': false,
            'totalReferrals': invitedReferrals.length,
            'completedReferrals': invitedReferrals
                .where((item) => item['state'] == 'completed')
                .length,
            'inProgressReferrals': invitedReferrals
                .where((item) => item['state'] == 'in_progress')
                .length,
            'expiredReferrals': invitedReferrals
                .where((item) => item['state'] == 'expired')
                .length,
            'maxReferrals': 50,
            'remainingSlots': 50 - invitedReferrals.length,
            'totalEarnedPoints': invitedReferrals.fold<int>(
              0,
              (sum, item) =>
                  sum +
                  ((item['inviterReward'] as Map<String, dynamic>?)?['points']
                          as int? ??
                      0),
            ),
          },
    'invitedBy': invitedBy,
    'invitedReferrals': invitedReferrals,
  };
}

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets(
    'tạo Mã giới thiệu, xử lý tự giới thiệu, quá hạn, đơn không đạt điều kiện và đối chiếu Phần thưởng giới thiệu trong Ví điểm',
    (tester) async {
      var failInitial = true;
      var activeRuleVersion = 1;
      String? myCode;
      Map<String, dynamic>? invitedBy;
      var availablePoints = 0;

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
            if (options.path == '/loyalty/referrals' &&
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
                  data: buildReferralsPayload(
                    activeRuleVersion: activeRuleVersion,
                    myCode: myCode,
                    invitedBy: invitedBy,
                    availablePoints: availablePoints,
                    invitedReferrals: const [
                      {
                        'id': 'ref-expired-friend',
                        'referralCode': 'GTBB-2',
                        'code': 'BANBE-B1',
                        'inviteeDisplayName': 'Tài khoản C',
                        'ruleVersion': 1,
                        'ruleLocked': true,
                        'timeZone': 'Asia/Ho_Chi_Minh',
                        'targetOrders': 1,
                        'minOrderPoints': 100,
                        'inviterRewardPoints': 50,
                        'inviteeRewardPoints': 30,
                        'progressCount': 0,
                        'remainingOrders': 1,
                        'state': 'expired',
                        'statusSummary': 'Đã quá hạn hoàn thành đơn hợp lệ (0 điểm).',
                        'attributedAt': '2026-12-01T08:00:00.000Z',
                        'expiresAt': '2026-12-04T08:00:00.000Z',
                        'completedAt': null,
                        'expiredAt': '2026-12-04T08:00:00.000Z',
                        'inviterReward': null,
                        'inviteeRewarded': false,
                      },
                    ],
                  ),
                ),
              );
              return;
            }
            if (options.path == '/loyalty/referrals/code' &&
                options.method == 'POST') {
              final body = options.data as Map<String, dynamic>;
              myCode = (body['code'] as String? ?? 'NOTI-AUTO01').toUpperCase();
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'outcome': 'created',
                    ...buildReferralsPayload(
                      activeRuleVersion: activeRuleVersion,
                      myCode: myCode,
                      invitedBy: invitedBy,
                      availablePoints: availablePoints,
                    ),
                  },
                ),
              );
              return;
            }
            if (options.path == '/loyalty/referrals/apply' &&
                options.method == 'POST') {
              final body = options.data as Map<String, dynamic>;
              final code = (body['code'] as String).trim().toUpperCase();
              if (code == myCode) {
                handler.resolve(
                  Response<Map<String, dynamic>>(
                    requestOptions: options,
                    statusCode: 200,
                    data: {
                      'outcome': 'self_referral',
                      'reason': 'Không thể nhập mã giới thiệu của chính bạn.',
                      'referral': null,
                      ...buildReferralsPayload(
                        activeRuleVersion: activeRuleVersion,
                        myCode: myCode,
                        invitedBy: invitedBy,
                        availablePoints: availablePoints,
                      ),
                    },
                  ),
                );
                return;
              }
              if (code == 'NOTI-HET-HAN') {
                handler.resolve(
                  Response<Map<String, dynamic>>(
                    requestOptions: options,
                    statusCode: 200,
                    data: {
                      'outcome': 'code_expired',
                      'reason': 'Mã giới thiệu này đã hết hạn áp dụng.',
                      'referral': null,
                      ...buildReferralsPayload(
                        activeRuleVersion: activeRuleVersion,
                        myCode: myCode,
                        invitedBy: invitedBy,
                        availablePoints: availablePoints,
                      ),
                    },
                  ),
                );
                return;
              }
              // Valid code from Account A -> locks rule v1 while campaign moves to v2
              activeRuleVersion = 2;
              invitedBy = {
                'id': 'ref-valid-1',
                'referralCode': 'GTBB-1',
                'code': code,
                'inviterDisplayName': 'Tài khoản A',
                'ruleVersion': 1,
                'ruleLocked': true,
                'timeZone': 'Asia/Ho_Chi_Minh',
                'targetOrders': 1,
                'minOrderPoints': 100,
                'inviterRewardPoints': 50,
                'inviteeRewardPoints': 30,
                'progressCount': 0,
                'remainingOrders': 1,
                'state': 'in_progress',
                'lastNote':
                    'Đơn MOCK-LAZADA đạt 80/100 điểm duyệt — chưa đạt điều kiện đơn hợp lệ của thể lệ v1.',
                'attributedAt': '2026-12-05T09:00:00.000Z',
                'expiresAt': '2026-12-12T09:00:00.000Z',
                'completedAt': null,
                'expiredAt': null,
                'recordedOrders': <String>[],
                'inviteeReward': null,
                'inviterRewarded': false,
              };
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'outcome': 'applied',
                    'reason':
                        'Đã ghi nhận mã giới thiệu. Hoàn thành đơn hợp lệ đúng hạn để nhận thưởng.',
                    'referral': invitedBy,
                    ...buildReferralsPayload(
                      activeRuleVersion: activeRuleVersion,
                      myCode: myCode,
                      invitedBy: invitedBy,
                      availablePoints: availablePoints,
                    ),
                  },
                ),
              );
              return;
            }
            if (options.path == '/account/points-wallet' &&
                options.method == 'GET') {
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'balances': {'available': 150, 'pending': 0},
                    'heldPoints': 0,
                    'pointsDebt': 0,
                    'orders': const [],
                    'entries': [
                      {
                        'id': 'ledger-ref-1',
                        'balance': 'available',
                        'points': 30,
                        'reason':
                            'Thưởng người được giới thiệu nhập mã NOTI-MOIA1 và hoàn thành 1/1 đơn hợp lệ (thể lệ v1).',
                        'referralRewardId': 'rw-1',
                        'referralId': 'ref-valid-1',
                        'referralTitle':
                            'Giới thiệu bạn bè GTBB-1 · Nhập mã NOTI-MOIA1',
                        'referralCode': 'GTBB-1',
                        'referralRole': 'invitee',
                        'ruleVersion': 1,
                      },
                    ],
                  },
                ),
              );
              return;
            }
            handler.next(options);
          },
        ),
      );

      final session = AuthSession(api)..restore();
      addTearDown(() {
        session.dispose();
        api.close(force: true);
      });
      await tester.pumpWidget(
        MaterialApp(
          home: ReferralsScreen(api: api, session: session),
          routes: {
            PointsWalletScreen.route: (_) =>
                PointsWalletScreen(api: api, session: session),
            ReferralsScreen.route: (_) =>
                ReferralsScreen(api: api, session: session),
          },
        ),
      );
      await tester.pumpAndSettle();

      // 1. Guest prompt -> Sign in as Account B
      expect(
        find.text(
          'Đăng nhập để tạo hoặc nhập mã giới thiệu và nhận điểm thưởng.',
        ),
        findsOneWidget,
      );
      await tester.tap(find.text('Đăng nhập thử'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Tài khoản B'));
      await tester.pumpAndSettle();

      // 2. Initial load error -> Retry succeeds
      expect(
        find.text('Không thể tải thông tin giới thiệu bạn bè.'),
        findsOneWidget,
      );
      await tester.tap(find.text('Thử lại'));
      await tester.pumpAndSettle();

      expect(find.text('Giới thiệu bạn bè Noti · Thể lệ v1'), findsOneWidget);
      expect(
        find.text('GTBB-2 · Tài khoản C'),
        findsOneWidget,
      );
      expect(
        find.text('Tiến độ: 0/1 · Đã hết hạn'),
        findsOneWidget,
      );

      // 3. Create custom referral code BANBE-B1
      final createInput = find.byKey(
        const ValueKey('referral-create-code-input'),
      );
      await tester.ensureVisible(createInput);
      await tester.enterText(createInput, 'banbe-b1');
      final createBtn = find.text('Tạo mã giới thiệu');
      await tester.ensureVisible(createBtn);
      await tester.tap(createBtn);
      await tester.pumpAndSettle();
      expect(find.text('Mã của bạn: BANBE-B1'), findsOneWidget);

      // 4. Self-referral attempt -> blocked
      final applyInput = find.byKey(const ValueKey('referral-apply-code-input'));
      final applyBtn = find.text('Áp dụng mã giới thiệu');
      await tester.ensureVisible(applyInput);
      await tester.enterText(applyInput, 'BANBE-B1');
      await tester.ensureVisible(applyBtn);
      await tester.tap(applyBtn);
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('referral-apply-feedback')),
        findsOneWidget,
      );
      expect(
        find.text('Không thể nhập mã giới thiệu của chính bạn.'),
        findsWidgets,
      );

      // 5. Expired code attempt (NOTI-HET-HAN) -> blocked
      await tester.ensureVisible(applyInput);
      await tester.enterText(applyInput, 'NOTI-HET-HAN');
      await tester.ensureVisible(applyBtn);
      await tester.tap(applyBtn);
      await tester.pumpAndSettle();
      expect(
        find.text('Mã giới thiệu này đã hết hạn áp dụng.'),
        findsWidgets,
      );

      // 6. Valid code from Account A -> locks rule v1 even while active campaign shows v2, shows ineligible order note
      await tester.ensureVisible(applyInput);
      await tester.enterText(applyInput, 'NOTI-MOIA1');
      await tester.ensureVisible(applyBtn);
      await tester.tap(applyBtn);
      await tester.pumpAndSettle();

      expect(find.text('Giới thiệu bạn bè Noti · Thể lệ v2'), findsOneWidget);
      expect(
        find.text('Người giới thiệu: Tài khoản A · Thể lệ v1 (đã khóa)'),
        findsOneWidget,
      );
      expect(
        find.text('Tiến độ: 0/1 · Đang chờ đơn hợp lệ'),
        findsOneWidget,
      );
      expect(
        find.textContaining('80/100 điểm duyệt'),
        findsOneWidget,
      );

      // 7. Simulate referral completed (+30 points) -> refresh -> open Wallet -> tap ledger entry back to Referrals
      availablePoints = 150;
      invitedBy = {
        ...invitedBy!,
        'progressCount': 1,
        'remainingOrders': 0,
        'state': 'completed',
        'recordedOrders': ['MOCK-SHOPEE-1 (Shopee · 120 điểm duyệt)'],
        'inviteeReward': {'points': 30, 'ledgerEntryId': 'ledger-ref-1'},
        'inviterRewarded': true,
        'lastNote':
            'Đã hoàn thành lượt giới thiệu: cộng +50 điểm cho người giới thiệu và +30 điểm cho người được giới thiệu (thể lệ v1).',
      };
      await tester.tap(find.byTooltip('Làm mới giới thiệu'));
      await tester.pumpAndSettle();

      expect(
        find.text('Tiến độ: 1/1 · Đã nhận thưởng (+30 điểm khả dụng)'),
        findsOneWidget,
      );

      await tester.ensureVisible(find.text('Kiểm tra thưởng trong Ví điểm'));
      await tester.tap(find.text('Kiểm tra thưởng trong Ví điểm'));
      await tester.pumpAndSettle();

      expect(find.text('150 điểm khả dụng'), findsOneWidget);
      expect(find.text('+30 điểm khả dụng'), findsOneWidget);
      final walletEntry = find.textContaining(
        'Giới thiệu bạn bè GTBB-1 · Nhập mã NOTI-MOIA1',
      );
      expect(walletEntry, findsOneWidget);

      await tester.pump(const Duration(seconds: 5));
      await tester.pumpAndSettle();
      await tester.ensureVisible(walletEntry);
      await tester.tap(walletEntry);
      await tester.pumpAndSettle();
      expect(
        find.text('GTBB-1 · Mã đã nhập: NOTI-MOIA1'),
        findsOneWidget,
      );
    },
  );
}

