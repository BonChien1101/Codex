import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'Biên tập viên lên lịch mở, cập nhật và ẩn deal theo giờ local, đồng bộ trên Trang chủ, Deal Feed và liên kết chi tiết',
    (tester) async {
      const baseUrl = String.fromEnvironment(
        'API_BASE_URL',
        defaultValue: 'http://127.0.0.1:3000',
      );
      final rawApi = Dio(BaseOptions(baseUrl: baseUrl));
      addTearDown(() => rawApi.close(force: true));

      Future<String> signInToken(String credential) async {
        final res = await rawApi.post<Map<String, dynamic>>(
          '/auth/session',
          data: {'credential': credential},
        );
        return res.data!['token'] as String;
      }

      final editorToken = await signInToken('demo-editor');
      final customerToken = await signInToken('demo-a');
      final editorOptions = Options(
        headers: {'Authorization': 'Bearer $editorToken'},
      );
      final customerOptions = Options(
        headers: {'Authorization': 'Bearer $customerToken'},
        validateStatus: (_) => true,
      );

      // Verify customer is rejected from editorial endpoint
      final forbiddenCheck = await rawApi.get<Map<String, dynamic>>(
        '/admin/deals/offers',
        options: customerOptions,
      );
      expect(forbiddenCheck.statusCode, 403);

      addTearDown(() async {
        await rawApi.post<Map<String, dynamic>>(
          '/admin/deals/mock-reset',
          data: {'reset': true},
          options: editorOptions,
        );
      });

      final suffix = DateTime.now().millisecondsSinceEpoch % 1000000;
      final dealId = 'e2e-deal-$suffix';
      final initialTitle = 'Máy hút bụi cầm tay E2E $suffix';
      final updatedTitle = 'Máy hút bụi cầm tay E2E Pro $suffix';

      // Set local clock to 09:30+07:00 and schedule deal for 10:00..11:30+07:00
      await rawApi.post<Map<String, dynamic>>(
        '/admin/deals/mock-clock',
        data: {'at': '2026-12-08T09:30:00+07:00'},
        options: editorOptions,
      );
      await rawApi.post<Map<String, dynamic>>(
        '/admin/deals/offers',
        data: {
          'id': dealId,
          'kind': 'deal',
          'title': initialTitle,
          'description': 'Bản thử nghiệm lên lịch mở và tự ẩn theo giờ local',
          'marketplaceId': 'shopee',
          'categoryId': 'home',
          'priceVnd': 239000,
          'affiliateUrl': 'https://shopee.vn/product/1001/9831',
          'terms': 'Áp dụng khung 10:00 - 11:30 giờ địa phương.',
          'startsAt': '2026-12-08T10:00:00+07:00',
          'hideAt': '2026-12-08T11:30:00+07:00',
          'expiresAt': '2026-12-08T16:00:00+07:00',
          'sortOrder': -10,
          'note': 'Lên lịch kiểm thử E2E mở 10:00 và ẩn 11:30 local.',
        },
        options: editorOptions,
      );

      Future<void> tap(Finder target) async {
        await tester.ensureVisible(target);
        await tester.tap(target);
        await tester.pumpAndSettle();
      }

      // 1) At 09:30+07:00: Not on Home, not on Deal Feed, and 404 on direct detail route
      await tester.pumpWidget(const NotiApp());
      await tester.pumpAndSettle();
      expect(find.text(initialTitle), findsNothing);

      await tap(find.text('Deal Feed'));
      expect(find.text(initialTitle), findsNothing);

      final navigator = tester.state<NavigatorState>(find.byType(Navigator));
      navigator.pushNamed('/offers/$dealId');
      await tester.pumpAndSettle();
      expect(find.text('Không tìm thấy ưu đãi này.'), findsOneWidget);

      // 2) Advance local clock to 10:00+07:00 -> Deal opens on detail link and Deal Feed
      await rawApi.post<Map<String, dynamic>>(
        '/admin/deals/mock-clock',
        data: {'at': '2026-12-08T10:00:00+07:00'},
        options: editorOptions,
      );
      await tap(find.byTooltip('Làm mới chi tiết ưu đãi'));
      expect(find.text(initialTitle), findsOneWidget);
      expect(find.text('239.000 ₫'), findsOneWidget);
      expect(find.textContaining('Còn hạn ·'), findsOneWidget);
      expect(find.text('Mua tích điểm'), findsOneWidget);

      await tester.pageBack();
      await tester.pumpAndSettle();
      await tap(find.byTooltip('Làm mới'));
      expect(find.text(initialTitle), findsOneWidget);

      // 3) Editor updates title and price -> Feed & detail screen reflect the update
      await rawApi.put<Map<String, dynamic>>(
        '/admin/deals/offers/$dealId',
        data: {
          'title': updatedTitle,
          'priceVnd': 199000,
          'note': 'Giảm thêm giá ưu đãi trong khung giờ mở.',
        },
        options: editorOptions,
      );
      await tap(find.byTooltip('Làm mới'));
      expect(find.text(updatedTitle), findsOneWidget);
      await tap(find.text(updatedTitle));
      expect(find.text('199.000 ₫'), findsOneWidget);

      // 4) Advance local clock to 11:30+07:00 (scheduled hideAt) -> Hidden on detail link, Feed, and Home
      await rawApi.post<Map<String, dynamic>>(
        '/admin/deals/mock-clock',
        data: {'at': '2026-12-08T11:30:00+07:00'},
        options: editorOptions,
      );
      await tap(find.byTooltip('Làm mới chi tiết ưu đãi'));
      expect(find.text('Không tìm thấy ưu đãi này.'), findsOneWidget);

      await tester.pageBack();
      await tester.pumpAndSettle();
      await tap(find.byTooltip('Làm mới'));
      expect(find.text(updatedTitle), findsNothing);

      await tester.pageBack();
      await tester.pumpAndSettle();
      await tap(find.byTooltip('Làm mới ưu đãi'));
      expect(find.text(updatedTitle), findsNothing);

      // 5) Audit trail recorded both operations with actor 'Biên tập viên mẫu'
      final historyRes = await rawApi.get<Map<String, dynamic>>(
        '/admin/deals/history',
        queryParameters: {'offerId': dealId},
        options: editorOptions,
      );
      final logs = (historyRes.data!['logs'] as List<dynamic>)
          .cast<Map<String, dynamic>>();
      expect(
        logs.map((item) => item['action']).toList(),
        equals(['updated', 'scheduled']),
      );
      expect(logs.first['actorName'], 'Biên tập viên mẫu');
    },
  );
}

