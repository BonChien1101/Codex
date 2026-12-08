import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/auth_session.dart';
import 'package:noti_mobile/home_screen.dart';
import 'package:noti_mobile/offer_details_screen.dart';

void main() {
  testWidgets(
    'Làm mới Trang chủ và Chi tiết ưu đãi phản ánh deal được lên lịch mở, cập nhật giá và ẩn theo giờ local',
    (tester) async {
      final api = Dio(BaseOptions(baseUrl: 'http://127.0.0.1:3000'));
      addTearDown(api.close);

      var stage = 'scheduled';
      api.interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) {
            if (options.path == '/home') {
              final offers = switch (stage) {
                'scheduled' || 'hidden' => <Map<String, dynamic>>[
                  {
                    'id': 'thermos',
                    'kind': 'deal',
                    'title': 'Bình giữ nhiệt',
                    'description': 'Bình inox 500 ml',
                    'marketplaceId': 'shopee',
                    'categoryId': 'home',
                    'priceVnd': 159000,
                    'voucherCode': null,
                    'expiresAt': '2026-12-20T16:59:00Z',
                    'expired': false,
                  },
                ],
                'opened' => <Map<String, dynamic>>[
                  {
                    'id': 'flash-lamp',
                    'kind': 'deal',
                    'title': 'Đèn bàn chống cận Flash',
                    'description': 'Mở theo lịch 10:00 local',
                    'marketplaceId': 'shopee',
                    'categoryId': 'home',
                    'priceVnd': 199000,
                    'voucherCode': null,
                    'startsAt': '2026-12-08T03:00:00Z',
                    'expiresAt': '2026-12-08T10:00:00Z',
                    'expired': false,
                  },
                ],
                'updated' => <Map<String, dynamic>>[
                  {
                    'id': 'flash-lamp',
                    'kind': 'deal',
                    'title': 'Đèn bàn chống cận Flash Pro',
                    'description': 'Đã cập nhật giá khung giờ vàng',
                    'marketplaceId': 'shopee',
                    'categoryId': 'home',
                    'priceVnd': 149000,
                    'voucherCode': null,
                    'startsAt': '2026-12-08T03:00:00Z',
                    'expiresAt': '2026-12-08T10:00:00Z',
                    'expired': false,
                  },
                ],
                _ => <Map<String, dynamic>>[],
              };
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'marketplaces': [
                      {'id': 'shopee', 'name': 'Shopee'},
                    ],
                    'categories': [
                      {'id': 'home', 'name': 'Nhà cửa'},
                    ],
                    'offers': offers,
                  },
                ),
              );
              return;
            }

            if (options.path == '/offers/flash-lamp') {
              if (stage == 'scheduled' || stage == 'hidden') {
                handler.reject(
                  DioException.badResponse(
                    statusCode: 404,
                    requestOptions: options,
                    response: Response<Map<String, dynamic>>(
                      requestOptions: options,
                      statusCode: 404,
                      data: {'message': 'Offer not found.'},
                    ),
                  ),
                );
                return;
              }
              final updated = stage == 'updated';
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'id': 'flash-lamp',
                    'kind': 'deal',
                    'title': updated
                        ? 'Đèn bàn chống cận Flash Pro'
                        : 'Đèn bàn chống cận Flash',
                    'description': updated
                        ? 'Đã cập nhật giá khung giờ vàng'
                        : 'Mở theo lịch 10:00 local',
                    'marketplaceId': 'shopee',
                    'marketplaceName': 'Shopee',
                    'categoryId': 'home',
                    'categoryName': 'Nhà cửa',
                    'priceVnd': updated ? 149000 : 199000,
                    'voucherCode': null,
                    'startsAt': '2026-12-08T03:00:00Z',
                    'expiresAt': '2026-12-08T10:00:00Z',
                    'expired': false,
                    'terms': 'Áp dụng khung giờ săn sale local.',
                    'imageAsset': null,
                    'videoAsset': null,
                    'hasAffiliateLink': true,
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

      FlutterSecureStorage.setMockInitialValues(const {});
      final session = AuthSession(api);
      addTearDown(session.dispose);
      await session.restore();

      await tester.pumpWidget(
        MaterialApp(
          onGenerateRoute: (settings) {
            if (settings.name == '/offers/flash-lamp') {
              return MaterialPageRoute<void>(
                settings: settings,
                builder: (_) => OfferDetailsScreen(
                  api: api,
                  offerId: 'flash-lamp',
                  session: session,
                ),
              );
            }
            return null;
          },
          home: HomeScreen(session: session, api: api),
        ),
      );
      await tester.pumpAndSettle();

      // 1) While scheduled in the future: not on Home, and direct link shows not found
      expect(find.text('Đèn bàn chống cận Flash'), findsNothing);
      final navigator = tester.state<NavigatorState>(find.byType(Navigator));
      navigator.pushNamed('/offers/flash-lamp');
      await tester.pumpAndSettle();
      expect(find.text('Không tìm thấy ưu đãi này.'), findsOneWidget);

      // 2) Local time reaches scheduled start -> refresh detail screen shows deal & local expiry time
      stage = 'opened';
      await tester.tap(find.byTooltip('Làm mới chi tiết ưu đãi'));
      await tester.pumpAndSettle();
      expect(find.text('Đèn bàn chống cận Flash'), findsOneWidget);
      expect(find.text('199.000 ₫'), findsOneWidget);
      expect(find.textContaining('Còn hạn ·'), findsOneWidget);
      expect(find.text('Mua tích điểm'), findsOneWidget);

      // 3) Editor updates title & price -> refresh detail screen and Home screen show updated deal
      stage = 'updated';
      await tester.tap(find.byTooltip('Làm mới chi tiết ưu đãi'));
      await tester.pumpAndSettle();
      expect(find.text('Đèn bàn chống cận Flash Pro'), findsOneWidget);
      expect(find.text('149.000 ₫'), findsOneWidget);

      navigator.pop();
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byTooltip('Làm mới ưu đãi'));
      await tester.tap(find.byTooltip('Làm mới ưu đãi'));
      await tester.pumpAndSettle();
      expect(find.text('Đèn bàn chống cận Flash Pro'), findsOneWidget);
      expect(find.textContaining('149.000 ₫'), findsOneWidget);

      // 4) Deal is hidden (manually or by scheduled hideAt) -> refresh removes from Home and 404s detail link
      stage = 'hidden';
      await tester.ensureVisible(find.byTooltip('Làm mới ưu đãi'));
      await tester.tap(find.byTooltip('Làm mới ưu đãi'));
      await tester.pumpAndSettle();
      expect(find.text('Đèn bàn chống cận Flash Pro'), findsNothing);

      navigator.pushNamed('/offers/flash-lamp');
      await tester.pumpAndSettle();
      expect(find.text('Không tìm thấy ưu đãi này.'), findsOneWidget);
    },
  );
}
