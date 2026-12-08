import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/affiliate_purchase_screen.dart';
import 'package:noti_mobile/auth_session.dart';
import 'package:noti_mobile/deal_shares_screen.dart';
import 'package:noti_mobile/points_wallet_screen.dart';

Map<String, dynamic> buildDealSharesPayload({
  required String selectedKey,
  List<Map<String, dynamic>> myLinks = const [],
  List<Map<String, dynamic>> mySharedOrders = const [],
  List<Map<String, dynamic>> openedShares = const [],
  List<Map<String, dynamic>> leaderboard = const [],
  int availablePoints = 0,
}) {
  final campaigns = [
    {
      'key': 'bang-vang-dot-1',
      'title': 'Bảng vàng chia sẻ deal Đợt 1',
      'description':
          'Chia sẻ liên kết deal còn hạn cho bạn bè đặt đơn hợp lệ để nhận điểm khả dụng và đua thứ hạng Bảng vàng.',
      'enabled': true,
      'ruleId': 'rule-ds-1',
      'ruleVersion': 1,
      'timeZone': 'Asia/Ho_Chi_Minh',
      'minOrderPoints': 100,
      'sharerRewardPoints': 40,
      'attributionHours': 72,
      'maxRewardedOrdersPerSharer': 50,
      'startsAt': '2026-12-05T00:00:00.000Z',
      'endsAt': null,
      'expired': false,
      'sampleDisabledCode': null,
      'today': '2026-12-06',
      'periodKey': '2026-W49',
      'periodStart': '2026-11-30',
      'periodEnd': '2026-12-06',
    },
    {
      'key': 'bang-vang-dot-mau-tat',
      'title': 'Chiến dịch chia sẻ Flash Sale mẫu',
      'description':
          'Chiến dịch mẫu ở trạng thái đang tắt để kiểm thử điều kiện bật/tắt chiến dịch chia sẻ deal.',
      'enabled': false,
      'ruleId': 'rule-ds-2',
      'ruleVersion': 1,
      'timeZone': 'Asia/Ho_Chi_Minh',
      'minOrderPoints': 80,
      'sharerRewardPoints': 25,
      'attributionHours': 48,
      'maxRewardedOrdersPerSharer': 20,
      'startsAt': '2026-12-05T00:00:00.000Z',
      'endsAt': null,
      'expired': false,
      'sampleDisabledCode': 'SHARE-TAT-MAU',
      'today': '2026-12-06',
      'periodKey': '2026-W49',
      'periodStart': '2026-11-30',
      'periodEnd': '2026-12-06',
    },
  ];
  final selected = campaigns.firstWhere(
    (item) => item['key'] == selectedKey,
    orElse: () => campaigns.first,
  );
  final me = leaderboard.cast<Map<String, dynamic>?>().firstWhere(
    (item) => item?['isCurrentUser'] == true,
    orElse: () => null,
  );
  final openCount = myLinks.fold<int>(
    0,
    (sum, item) => sum + (item['openCount'] as int? ?? 0),
  );
  final pendingOrders = myLinks.fold<int>(
    0,
    (sum, item) => sum + (item['pendingOrders'] as int? ?? 0),
  );
  final qualifyingOrders = myLinks.fold<int>(
    0,
    (sum, item) => sum + (item['qualifyingOrders'] as int? ?? 0),
  );
  final ineligibleOrders = myLinks.fold<int>(
    0,
    (sum, item) => sum + (item['ineligibleOrders'] as int? ?? 0),
  );
  final earnedPoints = myLinks.fold<int>(
    0,
    (sum, item) => sum + (item['earnedPoints'] as int? ?? 0),
  );

  return {
    'campaigns': campaigns,
    'campaign': selected,
    'availablePoints': availablePoints,
    'shareableDeals': const [
      {
        'id': 'thermos',
        'title': 'Bình giữ nhiệt',
        'marketplaceId': 'shopee',
        'marketplaceName': 'Shopee',
        'priceVnd': 159000,
        'expiresAt': '2027-03-01T00:00:00.000Z',
      },
      {
        'id': 'earbuds',
        'title': 'Tai nghe Bluetooth',
        'marketplaceId': 'lazada',
        'marketplaceName': 'Lazada',
        'priceVnd': 299000,
        'expiresAt': '2027-03-01T00:00:00.000Z',
      },
    ],
    'mySummary': {
      'rank': me?['rank'],
      'linkCount': myLinks.length,
      'openCount': openCount,
      'uniqueOpeners': openCount > 0 ? 1 : 0,
      'pendingOrders': pendingOrders,
      'qualifyingOrders': qualifyingOrders,
      'ineligibleOrders': ineligibleOrders,
      'earnedPoints': earnedPoints,
      'maxRewardedOrders': 50,
      'remainingRewardSlots': 50 - qualifyingOrders,
    },
    'myLinks': myLinks,
    'mySharedOrders': mySharedOrders,
    'openedShares': openedShares,
    'leaderboard': leaderboard,
  };
}

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets(
    'tạo Liên kết chia sẻ deal, kiểm tra bật/tắt Chiến dịch chia sẻ deal, tách Lượt mở liên kết chia sẻ khỏi Đơn chia sẻ đủ điều kiện và hiển thị Bảng vàng khớp Ví điểm',
    (tester) async {
      var failFirstLoad = true;
      var selectedCampaign = 'bang-vang-dot-1';
      final myLinks = <Map<String, dynamic>>[];
      final openedShares = <Map<String, dynamic>>[];
      String? recordedClickShareOpenId;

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
            if (options.path == '/loyalty/deal-shares' &&
                options.method == 'GET') {
              if (failFirstLoad) {
                failFirstLoad = false;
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
              selectedCampaign =
                  (options.queryParameters['campaign'] as String?) ??
                  'bang-vang-dot-1';
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: buildDealSharesPayload(
                    selectedKey: selectedCampaign,
                    myLinks: selectedCampaign == 'bang-vang-dot-1'
                        ? myLinks
                        : const [],
                    openedShares: selectedCampaign == 'bang-vang-dot-1'
                        ? openedShares
                        : const [],
                    availablePoints: 40,
                    mySharedOrders: selectedCampaign == 'bang-vang-dot-1'
                        ? const [
                            {
                              'id': 'dso-1',
                              'shareOrderCode': 'CSDL-1',
                              'linkCode': 'DEAL-B1',
                              'offerId': 'thermos',
                              'offerTitle': 'Bình giữ nhiệt',
                              'buyerDisplayName': 'Tài khoản C',
                              'marketplaceId': 'shopee',
                              'marketplaceName': 'Shopee',
                              'orderNumber': 'MOCK-MATCHED-1',
                              'ruleVersion': 1,
                              'minOrderPoints': 100,
                              'sharerRewardPoints': 40,
                              'approvedPoints': 120,
                              'pendingPoints': 0,
                              'awardedPoints': 40,
                              'state': 'qualified',
                              'lastNote':
                                  'Đơn MOCK-MATCHED-1 (Shopee · 120 điểm duyệt) đủ điều kiện: cộng +40 điểm khả dụng cho người chia sẻ (thể lệ v1).',
                              'createdAt': '2026-12-06T08:10:00.000Z',
                              'qualifiedAt': '2026-12-06T08:20:00.000Z',
                              'revokedAt': null,
                            },
                          ]
                        : const [],
                    leaderboard: selectedCampaign == 'bang-vang-dot-1'
                        ? const [
                            {
                              'rank': 1,
                              'displayName': 'Tài khoản B',
                              'isCurrentUser': true,
                              'linkCount': 1,
                              'openCount': 2,
                              'uniqueOpeners': 2,
                              'pendingOrders': 0,
                              'qualifyingOrders': 1,
                              'ineligibleOrders': 0,
                              'earnedPoints': 40,
                              'lastQualifiedAt': '2026-12-06T08:20:00.000Z',
                            },
                            {
                              'rank': 2,
                              'displayName': 'Tài khoản C',
                              'isCurrentUser': false,
                              'linkCount': 1,
                              'openCount': 5,
                              'uniqueOpeners': 4,
                              'pendingOrders': 1,
                              'qualifyingOrders': 0,
                              'ineligibleOrders': 1,
                              'earnedPoints': 0,
                              'lastQualifiedAt': null,
                            },
                          ]
                        : const [],
                  ),
                ),
              );
              return;
            }
            if (options.path == '/loyalty/deal-shares/links' &&
                options.method == 'POST') {
              final body = options.data as Map<String, dynamic>;
              final campaignKey =
                  (body['campaignKey'] as String?) ?? 'bang-vang-dot-1';
              if (campaignKey == 'bang-vang-dot-mau-tat') {
                handler.resolve(
                  Response<Map<String, dynamic>>(
                    requestOptions: options,
                    statusCode: 200,
                    data: {
                      'outcome': 'campaign_disabled',
                      'reason':
                          'Chiến dịch chia sẻ deal này hiện đang tắt, chưa thể tạo liên kết mới.',
                      'link': null,
                      ...buildDealSharesPayload(selectedKey: campaignKey),
                    },
                  ),
                );
                return;
              }
              final code = (body['code'] as String? ?? 'DEAL-B1').toUpperCase();
              final link = {
                'id': 'link-b1',
                'code': code,
                'shareUrl': 'http://127.0.0.1:8080/#/share/$code',
                'shareText':
                    'Săn deal Bình giữ nhiệt trên Noti qua liên kết chia sẻ: http://127.0.0.1:8080/#/share/$code',
                'offerId': 'thermos',
                'offerTitle': 'Bình giữ nhiệt',
                'marketplaceId': 'shopee',
                'marketplaceName': 'Shopee',
                'offerExpired': false,
                'ruleVersion': 1,
                'createdAt': '2026-12-06T08:00:00.000Z',
                'openCount': 3,
                'uniqueOpeners': 2,
                'pendingOrders': 1,
                'qualifyingOrders': 1,
                'ineligibleOrders': 0,
                'earnedPoints': 40,
              };
              myLinks
                ..clear()
                ..add(link);
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'outcome': 'created',
                    'reason': 'Đã tạo liên kết chia sẻ cho Bình giữ nhiệt.',
                    'link': link,
                    ...buildDealSharesPayload(
                      selectedKey: campaignKey,
                      myLinks: myLinks,
                      availablePoints: 40,
                      leaderboard: const [
                        {
                          'rank': 1,
                          'displayName': 'Tài khoản B',
                          'isCurrentUser': true,
                          'linkCount': 1,
                          'openCount': 3,
                          'uniqueOpeners': 2,
                          'pendingOrders': 1,
                          'qualifyingOrders': 1,
                          'ineligibleOrders': 0,
                          'earnedPoints': 40,
                          'lastQualifiedAt': '2026-12-06T08:20:00.000Z',
                        },
                      ],
                    ),
                  },
                ),
              );
              return;
            }
            if (options.path == '/loyalty/deal-shares/open' &&
                options.method == 'POST') {
              final body = options.data as Map<String, dynamic>;
              final raw = (body['codeOrUrl'] as String).trim().toUpperCase();
              if (raw.contains('SHARE-TAT-MAU')) {
                handler.resolve(
                  Response<Map<String, dynamic>>(
                    requestOptions: options,
                    statusCode: 200,
                    data: {
                      'outcome': 'campaign_disabled',
                      'eligible': false,
                      'reason':
                          'Chiến dịch chia sẻ deal này hiện đang tắt nên không ghi nhận lượt mở tính thưởng.',
                      'open': null,
                      ...buildDealSharesPayload(
                        selectedKey: 'bang-vang-dot-mau-tat',
                      ),
                    },
                  ),
                );
                return;
              }
              final open = {
                'id': '0195f000-0000-7000-8000-000000000999',
                'openCode': 'LMCS-1',
                'campaignKey': 'bang-vang-dot-1',
                'campaignTitle': 'Bảng vàng chia sẻ deal Đợt 1',
                'linkId': 'link-a1',
                'linkCode': 'DEAL-A1',
                'sharerDisplayName': 'Tài khoản A',
                'offerId': 'thermos',
                'offerTitle': 'Bình giữ nhiệt',
                'marketplaceId': 'shopee',
                'marketplaceName': 'Shopee',
                'ruleVersion': 1,
                'ruleLocked': true,
                'timeZone': 'Asia/Ho_Chi_Minh',
                'minOrderPoints': 100,
                'sharerRewardPoints': 40,
                'openedAt': '2026-12-06T09:00:00.000Z',
                'expiresAt': '2026-12-09T09:00:00.000Z',
                'expired': false,
                'orderCount': 0,
                'qualifiedOrderCount': 0,
              };
              openedShares
                ..clear()
                ..add(open);
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'outcome': 'opened',
                    'eligible': true,
                    'reason':
                        'Đã mở liên kết chia sẻ deal Bình giữ nhiệt từ Tài khoản A (chưa tính đơn cho đến khi mua và được sàn đối soát duyệt từ 100 điểm).',
                    'open': open,
                    ...buildDealSharesPayload(
                      selectedKey: 'bang-vang-dot-1',
                      myLinks: myLinks,
                      openedShares: openedShares,
                      availablePoints: 40,
                    ),
                  },
                ),
              );
              return;
            }
            if (options.path == '/affiliate/preview' &&
                options.method == 'POST') {
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'marketplaceId': 'shopee',
                    'marketplaceName': 'Shopee',
                    'productUrl': 'https://shopee.vn/product/1001/2001',
                    'offerTitle': 'Bình giữ nhiệt',
                    'requestId': '0195f000-0000-4000-8000-000000000123',
                  },
                ),
              );
              return;
            }
            if (options.path == '/affiliate/clicks' &&
                options.method == 'POST') {
              final body = options.data as Map<String, dynamic>;
              recordedClickShareOpenId = body['shareOpenId'] as String?;
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 201,
                  data: {
                    'id': '0195f000-0000-4000-8000-000000000456',
                    'marketplaceName': 'Shopee',
                    'mockPath':
                        '/affiliate/mock/0195f000-0000-4000-8000-000000000456',
                    'webPath':
                        '/affiliate/web/0195f000-0000-4000-8000-000000000456',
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
                    'balances': {'available': 40, 'pending': 0},
                    'heldPoints': 0,
                    'pointsDebt': 0,
                    'orders': const [],
                    'entries': const [
                      {
                        'id': 'ledger-ds-1',
                        'balance': 'available',
                        'points': 40,
                        'reason':
                            'Thưởng chia sẻ deal Bình giữ nhiệt (mã DEAL-B1) khi Tài khoản C hoàn thành đơn MOCK-MATCHED-1 đạt 120 điểm duyệt (thể lệ v1).',
                        'dealShareOrderId': 'dso-1',
                        'dealShareCode': 'CSDL-1',
                        'dealShareCampaignKey': 'bang-vang-dot-1',
                        'dealShareTitle':
                            'Chia sẻ deal CSDL-1 · Bình giữ nhiệt',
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
      addTearDown(session.dispose);

      await tester.pumpWidget(
        MaterialApp(
          onGenerateRoute: (settings) {
            final uri = Uri.tryParse(settings.name ?? '');
            if (uri?.path == '/purchase') {
              return MaterialPageRoute<void>(
                settings: settings,
                builder: (_) => AffiliatePurchaseScreen(
                  api: api,
                  session: session,
                  offerId: uri?.queryParameters['offer'],
                  shareOpenId: uri?.queryParameters['shareOpen'],
                ),
              );
            }
            if (uri?.path == PointsWalletScreen.route) {
              return MaterialPageRoute<void>(
                settings: settings,
                builder: (_) => PointsWalletScreen(api: api, session: session),
              );
            }
            return MaterialPageRoute<void>(
              settings: settings,
              builder: (_) => DealSharesScreen(
                api: api,
                session: session,
                initialCampaignKey: uri?.queryParameters['campaign'],
                initialOfferId: uri?.queryParameters['offer'],
              ),
            );
          },
        ),
      );
      await tester.pumpAndSettle();

      // Guest state -> Sign in
      expect(
        find.textContaining('Đăng nhập để tạo hoặc mở liên kết chia sẻ deal'),
        findsOneWidget,
      );
      await tester.tap(find.text('Đăng nhập thử'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Tài khoản B'));
      await tester.pumpAndSettle();

      // Error retry state
      expect(
        find.text('Không thể tải thông tin chia sẻ deal và Bảng vàng.'),
        findsOneWidget,
      );
      await tester.tap(find.text('Thử lại'));
      await tester.pumpAndSettle();

      // Active campaign & Bảng vàng loaded
      expect(
        find.text('Bảng vàng chia sẻ deal Đợt 1 · Thể lệ v1'),
        findsOneWidget,
      );
      expect(find.text('Trạng thái chiến dịch: Đang bật'), findsOneWidget);
      expect(find.textContaining('Hạng #1 · Tài khoản B (Bạn)'), findsOneWidget);
      expect(find.textContaining('Hạng #2 · Tài khoản C'), findsOneWidget);

      // Switch to disabled campaign -> verify disabled state and rejected link creation / open
      final disabledChip = find.byKey(
        const ValueKey('deal-share-campaign-bang-vang-dot-mau-tat'),
      );
      await tester.ensureVisible(disabledChip);
      await tester.tap(disabledChip);
      await tester.pumpAndSettle();

      expect(find.text('Trạng thái chiến dịch: Đang tắt'), findsOneWidget);
      expect(find.textContaining('SHARE-TAT-MAU'), findsOneWidget);

      final createBtn = find.byKey(const ValueKey('deal-share-create-button'));
      await tester.ensureVisible(createBtn);
      await tester.tap(createBtn);
      await tester.pumpAndSettle();
      expect(
        find.textContaining('Chiến dịch chia sẻ deal này hiện đang tắt'),
        findsWidgets,
      );

      final openInput = find.byKey(const ValueKey('deal-share-open-input'));
      await tester.ensureVisible(openInput);
      await tester.enterText(openInput, 'SHARE-TAT-MAU');
      final openBtn = find.byKey(const ValueKey('deal-share-open-button'));
      await tester.ensureVisible(openBtn);
      await tester.tap(openBtn);
      await tester.pumpAndSettle();
      expect(
        find.textContaining('hiện đang tắt nên không ghi nhận lượt mở'),
        findsWidgets,
      );

      // Switch back to active campaign -> Create share link & check separated metrics
      final activeChip = find.byKey(
        const ValueKey('deal-share-campaign-bang-vang-dot-1'),
      );
      await tester.ensureVisible(activeChip);
      await tester.tap(activeChip);
      await tester.pumpAndSettle();

      final codeInput = find.byKey(
        const ValueKey('deal-share-create-code-input'),
      );
      await tester.ensureVisible(codeInput);
      await tester.enterText(codeInput, 'DEAL-B1');
      await tester.ensureVisible(createBtn);
      await tester.tap(createBtn);
      await tester.pumpAndSettle();

      expect(find.text('Mã chia sẻ: DEAL-B1'), findsOneWidget);
      expect(
        find.textContaining(
          'Lượt mở link: 3 (2 người mở) · Đơn chờ đối soát: 1 · Đơn đủ điều kiện: 1',
        ),
        findsOneWidget,
      );

      // Open another user's share link -> Purchase via shared link attaches shareOpenId
      await tester.ensureVisible(openInput);
      await tester.enterText(
        openInput,
        'http://127.0.0.1:8080/#/share/DEAL-A1',
      );
      await tester.ensureVisible(openBtn);
      await tester.tap(openBtn);
      await tester.pumpAndSettle();

      expect(
        find.textContaining('Người chia sẻ: Tài khoản A · Mã DEAL-A1'),
        findsOneWidget,
      );
      final buySharedBtn = find.byKey(
        const ValueKey('buy-shared-deal-0195f000-0000-7000-8000-000000000999'),
      );
      await tester.ensureVisible(buySharedBtn);
      await tester.tap(buySharedBtn);
      await tester.pumpAndSettle();

      expect(
        find.text('Đang mua qua liên kết chia sẻ deal'),
        findsOneWidget,
      );
      await tester.tap(find.text('Xác nhận'));
      await tester.pumpAndSettle();
      expect(
        recordedClickShareOpenId,
        '0195f000-0000-7000-8000-000000000999',
      );

      // Navigate back and open PointsWalletScreen -> verify deal share ledger entry
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tester.tap(find.text('Mở Ví điểm'));
      await tester.pumpAndSettle();

      expect(
        find.textContaining('Chia sẻ deal CSDL-1 · Bình giữ nhiệt'),
        findsOneWidget,
      );
    },
  );
}

