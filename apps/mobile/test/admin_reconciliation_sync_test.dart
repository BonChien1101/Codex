import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/auth_session.dart';
import 'package:noti_mobile/complaints_screen.dart';
import 'package:noti_mobile/points_wallet_screen.dart';

void main() {
  testWidgets(
    'Ví điểm và Chi tiết khiếu nại đồng bộ kết quả đối soát đơn, phản hồi hỗ trợ và một bút toán điều chỉnh duy nhất từ Admin',
    (tester) async {
      FlutterSecureStorage.setMockInitialValues({'noti.sessionToken': 'demo-a'});
      final api = Dio(BaseOptions(baseUrl: 'http://127.0.0.1:3000'));
      final session = AuthSession(api);
      addTearDown(api.close);
      addTearDown(session.dispose);

      var stage = 'pending';

      api.interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) {
            expect(options.headers['Authorization'], 'Bearer demo-a');
            if (options.path == '/auth/session') {
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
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

            if (options.path == '/account/points-wallet') {
              final resolved = stage == 'resolved';
              final orderApproved = stage == 'evidence_requested' || resolved;
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'balances': {
                      'available': (orderApproved ? 120 : 0) + (resolved ? 140 : 0),
                      'pending': orderApproved ? 0 : 120,
                    },
                    'heldPoints': 0,
                    'pointsDebt': 0,
                    'orders': [
                      {
                        'id': 'line-1',
                        'orderNumber': 'MOCK-MATCHED-1001',
                        'productName': 'Bình giữ nhiệt',
                        'marketplaceId': 'shopee',
                        'marketplaceName': 'Shopee',
                        'status': orderApproved ? 'approved' : 'pending',
                        'sourceVersion': orderApproved ? 2 : 1,
                      },
                    ],
                    'entries': [
                      if (resolved)
                        {
                          'id': 'adj-entry-1',
                          'balance': 'available',
                          'points': 140,
                          'reason': 'Bù điểm cho đơn chưa ghi nhận. Đã đối chiếu hóa đơn Shopee hợp lệ.',
                          'complaintId': 'case-99',
                          'complaintCode': 'KN-99',
                          'createdAt': '2026-12-08T08:30:00Z',
                        },
                      if (orderApproved) ...[
                        {
                          'id': 'ord-avail-1',
                          'orderLineId': 'line-1',
                          'orderNumber': 'MOCK-MATCHED-1001',
                          'balance': 'available',
                          'points': 120,
                          'reason': 'Sàn xác nhận đơn đủ điều kiện tích điểm.',
                          'createdAt': '2026-12-08T08:10:00Z',
                        },
                        {
                          'id': 'ord-pend-rev-1',
                          'orderLineId': 'line-1',
                          'orderNumber': 'MOCK-MATCHED-1001',
                          'balance': 'pending',
                          'points': -120,
                          'reason': 'Sàn xác nhận đơn đủ điều kiện tích điểm.',
                          'createdAt': '2026-12-08T08:10:00Z',
                        },
                      ],
                      {
                        'id': 'ord-pend-1',
                        'orderLineId': 'line-1',
                        'orderNumber': 'MOCK-MATCHED-1001',
                        'balance': 'pending',
                        'points': 120,
                        'reason': null,
                        'createdAt': '2026-12-08T08:00:00Z',
                      },
                    ],
                  },
                ),
              );
              return;
            }

            if (options.path == '/order-complaints/case-99') {
              final waiting = stage == 'evidence_requested';
              final resolved = stage == 'resolved';
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'id': 'case-99',
                    'code': 'KN-99',
                    'kind': 'order',
                    'status': resolved
                        ? 'resolved'
                        : waiting
                        ? 'evidence_requested'
                        : 'submitted',
                    'marketplaceId': 'shopee',
                    'marketplaceName': 'Shopee',
                    'orderNumber': 'SHOP-MISSING-99',
                    'orderedOn': '2026-12-03',
                    'matched': false,
                    'evidenceMaxBytes': 5242880,
                    'history': [
                      {'status': 'submitted', 'at': '2026-12-08T08:00:00Z'},
                      if (waiting || resolved)
                        {
                          'status': 'evidence_requested',
                          'at': '2026-12-08T08:15:00Z',
                          'actorName': 'Hỗ trợ mẫu',
                          'note': 'Vui lòng bổ sung ảnh chụp rõ mã đơn hàng trên Shopee.',
                        },
                      if (resolved) ...[
                        {
                          'status': 'evidence_received',
                          'at': '2026-12-08T08:20:00Z',
                        },
                        {
                          'status': 'resolved',
                          'at': '2026-12-08T08:30:00Z',
                          'actorName': 'Hỗ trợ mẫu',
                          'note': 'Đã đối chiếu hóa đơn Shopee hợp lệ.',
                        },
                      ],
                    ],
                    'evidence': [
                      {
                        'id': 'ev-1',
                        'fileName': 'Hoa-don.jpg',
                        'contentType': 'image/jpeg',
                      },
                    ],
                    'decision': resolved
                        ? {
                            'outcome': 'approved',
                            'message':
                                'Bù +140 điểm khả dụng cho đơn chưa ghi nhận. Đã đối chiếu hóa đơn Shopee hợp lệ.',
                            'adjustment': {
                              'id': 'adj-entry-1',
                              'points': 140,
                              'reason':
                                  'Bù điểm cho đơn chưa ghi nhận. Đã đối chiếu hóa đơn Shopee hợp lệ.',
                            },
                          }
                        : null,
                  },
                ),
              );
              return;
            }

            handler.reject(
              DioException.badResponse(
                statusCode: 404,
                requestOptions: options,
                response: Response(requestOptions: options, statusCode: 404),
              ),
            );
          },
        ),
      );

      await tester.runAsync(session.restore);
      await tester.pumpWidget(
        MaterialApp(
          onGenerateRoute: (settings) {
            if (settings.name == '/order-complaints/case-99') {
              return MaterialPageRoute<void>(
                settings: settings,
                builder: (_) => ComplaintsScreen(
                  api: api,
                  session: session,
                  caseId: 'case-99',
                ),
              );
            }
            return null;
          },
          home: PointsWalletScreen(api: api, session: session),
        ),
      );
      await tester.pumpAndSettle();

      // 1) Initial state: 0 available, 120 pending
      expect(find.text('0 điểm khả dụng'), findsOneWidget);
      expect(find.text('120 điểm chờ duyệt'), findsOneWidget);

      // 2) Admin reconciles order line 1 (approved) AND requests supplemental evidence on KN-99
      stage = 'evidence_requested';
      await tester.tap(find.byTooltip('Làm mới Ví điểm'));
      await tester.pumpAndSettle();
      expect(find.text('120 điểm khả dụng'), findsOneWidget);
      expect(find.text('0 điểm chờ duyệt'), findsOneWidget);
      expect(find.text('Shopee · Đã duyệt điểm\nMOCK-MATCHED-1001'), findsOneWidget);

      final navigator = tester.state<NavigatorState>(find.byType(Navigator));
      navigator.pushNamed('/order-complaints/case-99');
      await tester.pumpAndSettle();
      expect(find.text('Mã hồ sơ KN-99'), findsOneWidget);
      expect(find.text('Cần bổ sung minh chứng'), findsOneWidget);
      expect(
        find.textContaining(
          'Phản hồi hỗ trợ (Hỗ trợ mẫu): Vui lòng bổ sung ảnh chụp rõ mã đơn hàng trên Shopee.',
        ),
        findsOneWidget,
      );

      // 3) Admin approves KN-99 (+140 points, replayed safely with 1 unique ledger entry)
      stage = 'resolved';
      await tester.tap(find.byTooltip('Làm mới khiếu nại'));
      await tester.pumpAndSettle();
      expect(find.text('Chấp nhận khiếu nại'), findsOneWidget);
      expect(find.text('Bút toán điều chỉnh +140 điểm khả dụng'), findsOneWidget);
      expect(
        find.textContaining('Phản hồi hỗ trợ (Hỗ trợ mẫu): Đã đối chiếu hóa đơn Shopee hợp lệ.'),
        findsOneWidget,
      );

      navigator.pop();
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Làm mới Ví điểm'));
      await tester.pumpAndSettle();
      expect(find.text('260 điểm khả dụng'), findsOneWidget);
      expect(find.text('+140 điểm khả dụng'), findsOneWidget);
    },
  );
}

