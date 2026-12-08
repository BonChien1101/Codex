import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/auth_session.dart';
import 'package:noti_mobile/rewards_screen.dart';

void main() {
  testWidgets(
    'Đối chiếu Cửa hàng đổi quà phản ánh tồn có thể đổi mới trong khi Đơn đổi quà đã tạo giữ Điểm chốt và Điều kiện chốt',
    (tester) async {
      FlutterSecureStorage.setMockInitialValues({'noti.sessionToken': 'demo-token-a'});
      final api = Dio(BaseOptions(baseUrl: 'http://127.0.0.1:3000'));
      final session = AuthSession(api);
      addTearDown(api.close);
      addTearDown(session.dispose);

      var updatedByAdmin = false;

      api.interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) {
            if (options.path == '/auth/session') {
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'account': {
                      'displayName': 'Tài khoản A',
                      'savedItem': 'Tai nghe',
                      'themeMode': 'system',
                    },
                  },
                ),
              );
              return;
            }

            if (options.path == '/rewards' && options.method == 'GET') {
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'available': 60,
                    'rewards': [
                      if (!updatedByAdmin)
                        {
                          'id': 'demo-voucher-20k',
                          'kind': 'voucher',
                          'title': 'Voucher mẫu 20.000 ₫',
                          'terms': 'Dùng một lần cho đơn mẫu từ 99.000 ₫.',
                          'pointsCost': 60,
                          'stock': 0,
                          'expiresAt': '2027-03-01T10:00:00Z',
                          'expired': false,
                        }
                      else
                        {
                          'id': 'demo-voucher-20k',
                          'kind': 'voucher',
                          'title': 'Voucher mẫu 20.000 ₫ (Đợt mới)',
                          'terms': 'Dùng một lần cho đơn mẫu từ 199.000 ₫.',
                          'pointsCost': 90,
                          'stock': 2,
                          'expiresAt': '2027-09-01T10:00:00Z',
                          'expired': false,
                        },
                    ],
                  },
                ),
              );
              return;
            }

            if (options.path == '/rewards/my-gifts' && options.method == 'GET') {
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'gifts': [
                      {
                        'id': '0195f000-0000-4000-8000-000000000999',
                        'rewardId': 'demo-voucher-20k',
                        'kind': 'voucher',
                        'title': 'Voucher mẫu 20.000 ₫',
                        'terms': 'Dùng một lần cho đơn mẫu từ 99.000 ₫.',
                        'pointsCost': 60,
                        'code': null,
                        'status': 'pending',
                        'expiresAt': '2027-03-01T10:00:00Z',
                      },
                    ],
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
          routes: {
            RewardsScreen.giftsRoute: (_) =>
                RewardsScreen(api: api, session: session, showGifts: true),
          },
          home: RewardsScreen(api: api, session: session, showGifts: false),
        ),
      );
      await tester.pumpAndSettle();

      // 1) Before admin restock: 1 unit is held so redeemable stock is 0 ("Quà đã hết hàng.")
      expect(find.text('Voucher mẫu 20.000 ₫'), findsOneWidget);
      expect(find.text('60 điểm · Còn 0 suất'), findsOneWidget);
      expect(find.text('Quà đã hết hàng.'), findsOneWidget);

      // 2) Admin updates reward to 90 points, new terms, and totalStock = 3 (1 held -> 2 redeemable)
      updatedByAdmin = true;
      await tester.tap(find.byTooltip('Làm mới'));
      await tester.pumpAndSettle();
      expect(find.text('Voucher mẫu 20.000 ₫ (Đợt mới)'), findsOneWidget);
      expect(find.text('90 điểm · Còn 2 suất'), findsOneWidget);
      expect(find.text('Dùng một lần cho đơn mẫu từ 199.000 ₫.'), findsOneWidget);

      // 3) Existing redemption in "Quà của tôi" still shows locked 60 points & original 99.000 ₫ terms
      await tester.tap(find.text('Quà của tôi'));
      await tester.pumpAndSettle();
      expect(find.text('Voucher mẫu 20.000 ₫'), findsOneWidget);
      expect(find.text('Điểm chốt: 60 điểm'), findsOneWidget);
      expect(
        find.text('Điều kiện chốt: Dùng một lần cho đơn mẫu từ 99.000 ₫.'),
        findsOneWidget,
      );
    },
  );
}

