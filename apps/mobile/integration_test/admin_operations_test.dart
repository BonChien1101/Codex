import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/home_catalog.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'Nhân sự vận hành xuất bản thể lệ v2 (lượt đã bắt đầu giữ v1, lượt mới áp dụng v2) và xác minh cấu hình thông báo qua Mock Push Provider cùng nhật ký quản trị',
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
          '/admin/operations/overview',
          options: Options(
            headers: {'Authorization': 'Bearer $token'},
            validateStatus: (_) => true,
          ),
        );
        expect(forbidden.statusCode, 403);
      }

      await rawApi.post<Map<String, dynamic>>(
        '/admin/operations/mock-reset',
        data: {'reset': true, 'clearTestArtifacts': true},
        options: operatorOptions,
      );
      await rawApi.post<Map<String, dynamic>>(
        '/admin/operations/mock-clock',
        data: {'at': '2026-12-09T03:30:00Z'},
        options: operatorOptions,
      );

      addTearDown(() async {
        await rawApi.post<Map<String, dynamic>>(
          '/admin/operations/mock-clock',
          data: {'at': null},
          options: operatorOptions,
        );
        await rawApi.post<Map<String, dynamic>>(
          '/admin/operations/mock-reset',
          data: {'reset': true, 'clearTestArtifacts': true},
          options: operatorOptions,
        );
      });

      Future<void> waitFor(Finder target) async {
        final deadline = DateTime.now().add(const Duration(seconds: 15));
        while (target.evaluate().isEmpty && DateTime.now().isBefore(deadline)) {
          await tester.pump(const Duration(milliseconds: 100));
        }
        expect(target, findsWidgets);
      }

      Future<void> tap(Finder target) async {
        await waitFor(target);
        await tester.ensureVisible(target);
        await tester.tap(target);
        await tester.pumpAndSettle();
      }

      Future<void> back() async {
        await tester.pageBack();
        await tester.pumpAndSettle();
      }

      await tester.pumpWidget(const NotiApp());
      await tester.pumpAndSettle();
      await tap(find.text('Đăng nhập thử'));
      await tap(find.text('Tài khoản A'));

      // 1) Tài khoản A mở Nhiệm vụ hằng ngày và bắt đầu lượt tham gia dưới Thể lệ v1 (2 deal -> +20 điểm)
      await tap(find.text('Nhiệm vụ hằng ngày'));
      expect(
        find.text('Nhiệm vụ hằng ngày Noti · Thể lệ v1'),
        findsOneWidget,
      );

      final dealMissionCard = find.byKey(
        const ValueKey('daily-mission-deal-explorer'),
      );
      await tap(
        find.descendant(
          of: dealMissionCard,
          matching: find.text('Tham gia nhiệm vụ'),
        ),
      );
      await tap(
        find.descendant(
          of: dealMissionCard,
          matching: find.text('Mở Deal Feed'),
        ),
      );
      await tap(find.text('Bình giữ nhiệt'));
      await waitFor(find.text('Chi tiết ưu đãi'));
      await back();
      await back();

      expect(
        find.descendant(
          of: dealMissionCard,
          matching: find.text('Tiến độ: 1/2 · Chưa đủ điều kiện'),
        ),
        findsOneWidget,
      );

      // 2) Nhân sự vận hành xuất bản Thể lệ Nhiệm vụ hằng ngày v2 (3 deal -> +45 điểm, đơn >= 150 điểm -> +60 điểm)
      final suffix = DateTime.now().millisecondsSinceEpoch % 100000;
      final v2CampaignTitle = 'Nhiệm vụ hằng ngày E2E v2 #$suffix';
      await rawApi.post<Map<String, dynamic>>(
        '/admin/operations/rules/daily-missions/publish',
        data: {
          'title': v2CampaignTitle,
          'timeZone': 'Asia/Ho_Chi_Minh',
          'missions': [
            {
              'key': 'deal-explorer',
              'title': 'Khám phá 3 deal còn hạn (v2)',
              'description': 'Mở xem 3 deal còn hiệu lực trong ngày.',
              'eventKind': 'deal_view',
              'targetCount': 3,
              'minOrderPoints': 0,
              'rewardPoints': 45,
            },
            {
              'key': 'qualifying-order',
              'title': 'Đơn mua đủ chuẩn từ 150 điểm (v2)',
              'description': 'Có 1 đơn mua được đối soát duyệt từ 150 điểm.',
              'eventKind': 'qualifying_order',
              'targetCount': 1,
              'minOrderPoints': 150,
              'rewardPoints': 60,
            },
          ],
          'note': 'Xuất bản thể lệ nhiệm vụ v2 trong bài kiểm thử E2E.',
        },
        options: operatorOptions,
      );

      // Làm mới trên app: lượt đã bắt đầu giữ v1 (+20 điểm, 1/2), nhiệm vụ chưa bắt đầu áp dụng v2 (+60 điểm, >= 150 điểm)
      await tap(find.byTooltip('Làm mới nhiệm vụ'));
      expect(find.text('$v2CampaignTitle · Thể lệ v2'), findsOneWidget);
      expect(
        find.descendant(
          of: dealMissionCard,
          matching: find.text('+20 điểm khả dụng · Giữ thể lệ v1 đã bắt đầu'),
        ),
        findsOneWidget,
      );

      final orderMissionCard = find.byKey(
        const ValueKey('daily-mission-qualifying-order'),
      );
      expect(
        find.descendant(
          of: orderMissionCard,
          matching: find.text('+60 điểm khả dụng · Thể lệ v2'),
        ),
        findsOneWidget,
      );
      expect(
        find.descendant(
          of: orderMissionCard,
          matching: find.text(
            'Ngưỡng đơn đủ chuẩn: tối thiểu 150 điểm đã duyệt.',
          ),
        ),
        findsOneWidget,
      );

      // Lượt mới bắt đầu sau khi xuất bản v2 khóa đúng Thể lệ v2
      await tap(
        find.descendant(
          of: orderMissionCard,
          matching: find.text('Tham gia nhiệm vụ'),
        ),
      );
      expect(
        find.descendant(
          of: orderMissionCard,
          matching: find.text('Tiến độ: 0/1 · Chưa đủ điều kiện'),
        ),
        findsOneWidget,
      );

      // Lượt xem deal thứ 2 giúp Tài khoản A hoàn thành ngay mốc 2/2 của v1 (+20 điểm)
      await tap(
        find.descendant(
          of: dealMissionCard,
          matching: find.text('Mở Deal Feed'),
        ),
      );
      await tap(find.text('Tai nghe Bluetooth'));
      await waitFor(find.text('Chi tiết ưu đãi'));
      await back();
      await back();

      expect(
        find.descendant(
          of: dealMissionCard,
          matching: find.text('Tiến độ: 2/2 · Đã hoàn thành (+20 điểm)'),
        ),
        findsOneWidget,
      );
      expect(find.text('Số dư khả dụng: 20 điểm'), findsOneWidget);

      // 3) Kiểm tra cấu hình gửi thông báo và xác minh qua Mock Push Provider
      await back();
      await tap(find.text('Hộp thông báo'));
      await tap(find.byTooltip('Cài đặt thông báo'));

      final toggle = find.widgetWithText(SwitchListTile, 'Thông báo Deal Feed');
      await waitFor(toggle);
      if (!tester.widget<SwitchListTile>(toggle).value) {
        await tap(toggle);
      }
      await tap(find.text('Tất cả deal'));
      for (final (category, value) in const [
        ('Nhà cửa', true),
        ('Công nghệ', true),
        ('Làm đẹp', false),
        ('Thời trang', false),
      ]) {
        final tile = find.widgetWithText(CheckboxListTile, category);
        if (tester.widget<CheckboxListTile>(tile).value != value) {
          await tap(tile);
        }
      }
      await tap(find.text('Lưu cài đặt'));
      await waitFor(find.text('Đã lưu cài đặt thông báo.'));
      await back();

      final prefix = '[E2E-$suffix]';
      await rawApi.put<Map<String, dynamic>>(
        '/admin/operations/notifications/config',
        data: {
          'dispatchEnabled': true,
          'deliveryPolicy': 'priority_only',
          'allowedCategoryIds': ['home'],
          'titlePrefix': prefix,
          'note': 'Chỉ phát deal nổi bật ngành Nhà cửa với tiền tố E2E.',
        },
        options: operatorOptions,
      );

      // Phát thử tin thường Nhà cửa (bị chặn non_priority_filtered) và tin nổi bật Công nghệ (bị chặn category_filtered)
      final suppressedNonPriority = await rawApi.post<Map<String, dynamic>>(
        '/admin/operations/notifications/verify',
        data: {
          'dealId': 'thermos',
          'priority': false,
          'note': 'Xác minh chặn tin không nổi bật.',
        },
        options: operatorOptions,
      );
      expect(
        suppressedNonPriority.data!['verification']['suppressionReason'],
        'non_priority_filtered',
      );

      final suppressedCategory = await rawApi.post<Map<String, dynamic>>(
        '/admin/operations/notifications/verify',
        data: {
          'dealId': 'earbuds',
          'priority': true,
          'note': 'Xác minh chặn danh mục Công nghệ đang tắt.',
        },
        options: operatorOptions,
      );
      expect(
        suppressedCategory.data!['verification']['suppressionReason'],
        'category_filtered',
      );

      // Phát thử tin nổi bật Nhà cửa -> giao tới Hộp thông báo với tiền tố và Cấu hình push v2
      final deliveredPush = await rawApi.post<Map<String, dynamic>>(
        '/admin/operations/notifications/verify',
        data: {
          'dealId': 'thermos',
          'priority': true,
          'note': 'Xác minh phát thành công tin nổi bật Nhà cửa.',
        },
        options: operatorOptions,
      );
      expect(
        deliveredPush.data!['verification']['suppressionReason'],
        isNull,
      );

      await tap(find.byTooltip('Làm mới thông báo'));
      final expectedTitle = '$prefix Bình giữ nhiệt';
      expect(find.text(expectedTitle), findsOneWidget);
      expect(find.textContaining('Cấu hình push v2'), findsOneWidget);

      // Tắt toàn cục kênh gửi push (v3) và xác minh ngay từ hộp thoại Mô phỏng thông báo trên app
      await rawApi.put<Map<String, dynamic>>(
        '/admin/operations/notifications/config',
        data: {
          'dispatchEnabled': false,
          'deliveryPolicy': 'priority_only',
          'allowedCategoryIds': ['home'],
          'titlePrefix': prefix,
          'note': 'Tạm tắt toàn cục gửi thông báo Deal Feed.',
        },
        options: operatorOptions,
      );

      await tap(find.text('Mô phỏng thông báo'));
      await tap(find.byType(DropdownButton<HomeOffer>));
      await tap(
        find.widgetWithText(DropdownMenuItem<HomeOffer>, 'Bình giữ nhiệt'),
      );
      await tap(find.widgetWithText(CheckboxListTile, 'Deal nổi bật'));
      await tap(find.text('Phát sự kiện mới'));
      await waitFor(
        find.text('Cấu hình quản trị đang tạm tắt gửi thông báo Deal Feed.'),
      );
      await tap(find.text('Đóng'));

      // 4) Kiểm tra nhật ký quản trị lưu đầy đủ cả xuất bản thể lệ lẫn cấu hình & xác minh thông báo
      final historyRes = await rawApi.get<Map<String, dynamic>>(
        '/admin/operations/history',
        options: operatorOptions,
      );
      final logs = (historyRes.data!['logs'] as List<dynamic>)
          .cast<Map<String, dynamic>>();
      expect(
        logs.any(
          (entry) =>
              entry['action'] == 'rule_published' &&
              entry['targetKey'] == 'daily-missions' &&
              entry['newVersion'] == 2,
        ),
        isTrue,
      );
      expect(
        logs.any(
          (entry) =>
              entry['action'] == 'notification_config_updated' &&
              entry['newVersion'] == 3,
        ),
        isTrue,
      );
      expect(
        logs.any((entry) => entry['action'] == 'push_test_dispatched'),
        isTrue,
      );
    },
  );
}

