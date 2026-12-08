import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'Nhân sự vận hành cập nhật thông tin và tồn quà: cửa hàng local trừ hàng đang giữ khỏi tồn có thể đổi, đơn đổi đã tạo giữ Điểm chốt và Điều kiện chốt',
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

      final operatorToken = await signInToken('demo-operator');
      final customerToken = await signInToken('demo-a');
      final editorToken = await signInToken('demo-editor');
      final supportToken = await signInToken('demo-support');

      final operatorOptions = Options(
        headers: {'Authorization': 'Bearer $operatorToken'},
      );

      for (final token in [customerToken, editorToken, supportToken]) {
        final forbidden = await rawApi.get<Map<String, dynamic>>(
          '/admin/rewards/items',
          options: Options(
            headers: {'Authorization': 'Bearer $token'},
            validateStatus: (_) => true,
          ),
        );
        expect(forbidden.statusCode, 403);
      }

      addTearDown(() async {
        await rawApi.post<Map<String, dynamic>>(
          '/admin/rewards/mock-reset',
          data: {'reset': true, 'clearRedemptions': true},
          options: operatorOptions,
        );
      });

      final suffix = DateTime.now().millisecondsSinceEpoch % 1000000;
      final rewardId = 'e2e-voucher-$suffix';
      final initialTitle = 'Voucher E2E Đợt 1 $suffix';
      const initialTerms = 'Áp dụng đơn từ 99.000 ₫ (Đợt 1).';
      final updatedTitle = 'Voucher E2E Đợt 2 $suffix';
      const updatedTerms = 'Áp dụng đơn từ 249.000 ₫ (Đợt 2).';

      await rawApi.post<Map<String, dynamic>>(
        '/admin/rewards/items',
        data: {
          'id': rewardId,
          'kind': 'voucher',
          'title': initialTitle,
          'terms': initialTerms,
          'pointsCost': 55,
          'totalStock': 1,
          'expiresAt': '2027-08-01T17:00:00+07:00',
          'note': 'Khởi tạo quà E2E 1 suất giá 55 điểm.',
        },
        options: operatorOptions,
      );

      Future<void> tap(Finder target) async {
        await tester.ensureVisible(target);
        await tester.tap(target);
        await tester.pumpAndSettle();
      }

      Future<void> back() async {
        await tester.pageBack();
        await tester.pumpAndSettle();
      }

      Finder cardWith(String label) =>
          find.ancestor(of: find.text(label), matching: find.byType(Card));

      Finder inside(Finder parent, String label) =>
          find.descendant(of: parent, matching: find.text(label));

      await tester.pumpWidget(const NotiApp());
      await tester.pumpAndSettle();
      await tap(find.text('Đăng nhập thử'));
      await tap(find.text('Tài khoản A'));

      // Earn 120 approved points
      await tap(find.text('Bình giữ nhiệt'));
      await tap(find.text('Mua tích điểm'));
      await tap(find.text('Xác nhận'));
      await tap(find.text('Mô phỏng đơn khớp'));
      await tap(find.text('Mở Ví điểm'));
      await tap(find.textContaining('Shopee · Chờ duyệt'));
      await tap(find.text('Mô phỏng duyệt điểm'));
      expect(find.text('120 điểm khả dụng'), findsOneWidget);

      // Open store and create a deferred redemption -> holds the 1 unit at 55 points & initialTerms
      await tap(find.text('Đổi quà'));
      final initialCard = cardWith(initialTitle);
      expect(inside(initialCard, '55 điểm · Còn 1 suất'), findsOneWidget);
      expect(inside(initialCard, initialTerms), findsOneWidget);

      await tap(inside(initialCard, 'Đổi voucher'));
      await tap(find.text('Mô phỏng xử lý chậm'));
      await tap(find.text('Xác nhận đổi'));

      expect(find.text('Quà của tôi'), findsOneWidget);
      final heldGiftCard = cardWith(initialTitle);
      expect(inside(heldGiftCard, 'Điểm chốt: 55 điểm'), findsOneWidget);
      expect(inside(heldGiftCard, 'Điều kiện chốt: $initialTerms'), findsOneWidget);
      expect(find.textContaining('Đang xử lý.'), findsOneWidget);

      // Store now shows 0 redeemable units while 1 unit is held
      await back();
      expect(inside(cardWith(initialTitle), '55 điểm · Còn 0 suất'), findsOneWidget);
      expect(inside(cardWith(initialTitle), 'Quà đã hết hàng.'), findsOneWidget);

      // Operator updates title, pointsCost (55 -> 90), terms, and totalStock (1 -> 3)
      await rawApi.put<Map<String, dynamic>>(
        '/admin/rewards/items/$rewardId',
        data: {
          'title': updatedTitle,
          'pointsCost': 90,
          'terms': updatedTerms,
          'totalStock': 3,
          'note': 'Cập nhật đợt 2: 90 điểm, điều kiện 249k và tổng tồn 3 suất.',
        },
        options: operatorOptions,
      );

      // Refresh store -> reflects updated title, 90 points, updatedTerms, and 3 - 1 = 2 redeemable units
      await tap(find.byTooltip('Làm mới'));
      final updatedCard = cardWith(updatedTitle);
      expect(inside(updatedCard, '90 điểm · Còn 2 suất'), findsOneWidget);
      expect(inside(updatedCard, updatedTerms), findsOneWidget);

      // Existing redemption order in "Quà của tôi" preserves locked 55 points & initialTerms, and settles -55
      await tap(find.text('Quà của tôi'));
      final existingGift = cardWith(initialTitle);
      expect(inside(existingGift, 'Điểm chốt: 55 điểm'), findsOneWidget);
      expect(inside(existingGift, 'Điều kiện chốt: $initialTerms'), findsOneWidget);

      await tap(inside(existingGift, 'Mô phỏng cấp quà'));
      expect(inside(cardWith(initialTitle), 'Điểm chốt: 55 điểm'), findsOneWidget);
      expect(
        inside(cardWith(initialTitle), 'Điều kiện chốt: $initialTerms'),
        findsOneWidget,
      );
      expect(
        tester.widget<SelectableText>(find.byType(SelectableText)).data,
        startsWith('MOCK-'),
      );

      // Back to Points Wallet: 120 - 55 = 65 available points (deducted -55, not -90)
      await back();
      expect(find.text('65 điểm khả dụng'), findsOneWidget);
      await back();
      await tap(find.byTooltip('Làm mới Ví điểm'));
      expect(find.text('65 điểm khả dụng'), findsOneWidget);
      expect(find.text('-55 điểm khả dụng'), findsOneWidget);

      // Verify immutable audit log
      final historyRes = await rawApi.get<Map<String, dynamic>>(
        '/admin/rewards/history',
        queryParameters: {'rewardId': rewardId},
        options: operatorOptions,
      );
      final logs = (historyRes.data!['logs'] as List<dynamic>)
          .cast<Map<String, dynamic>>();
      expect(
        logs.map((entry) => entry['action']).toList(),
        equals(['updated', 'created']),
      );
      expect(logs.first['actorName'], 'Vận hành mẫu');
      expect(logs.first['actorRole'], 'operator');
      expect(logs.first['reservedStock'], 1);
      expect(logs.first['newTotalStock'], 3);
      expect(logs.first['newAvailableStock'], 2);
    },
  );
}

