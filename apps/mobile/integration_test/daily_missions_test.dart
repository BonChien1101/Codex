import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'Nhiệm vụ hằng ngày ghi nhận lượt xem deal và đơn mock đủ chuẩn, chống cộng trùng sự kiện lặp',
    (tester) async {
      Future<void> tap(String label) async {
        final target = find.text(label);
        await tester.ensureVisible(target);
        await tester.tap(target);
        await tester.pumpAndSettle();
      }

      Future<void> tapFirst(String label) async {
        final target = find.text(label).first;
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

      // Open Daily Missions as guest, then sign in as Account A.
      await tap('Nhiệm vụ hằng ngày');
      expect(
        find.text(
          'Đăng nhập để tham gia nhiệm vụ hằng ngày và nhận điểm thưởng.',
        ),
        findsOneWidget,
      );
      await tap('Đăng nhập thử');
      await tap('Tài khoản A');

      expect(
        find.text('Nhiệm vụ hằng ngày Noti · Thể lệ v1'),
        findsOneWidget,
      );
      expect(find.text('Khám phá 2 deal còn hạn'), findsOneWidget);
      expect(find.text('Đơn mua đủ chuẩn trong ngày'), findsOneWidget);

      // Join both daily missions for today.
      await tapFirst('Tham gia nhiệm vụ');
      await tapFirst('Tham gia nhiệm vụ');
      expect(find.text('Tiến độ: 0/2 · Chưa đủ điều kiện'), findsOneWidget);
      expect(find.text('Tiến độ: 0/1 · Chưa đủ điều kiện'), findsOneWidget);

      // Return to Home and test deal-view progress: insufficient -> duplicate -> expired deal -> completed -> extra.
      await back();
      await tap('Bình giữ nhiệt');
      expect(
        find.text(
          'Tiến độ nhiệm vụ: Khám phá 2 deal còn hạn · 1/2 (chưa đủ điều kiện nhận thưởng).',
        ),
        findsOneWidget,
      );
      await back();

      // Viewing the same deal again does NOT increase progress.
      await tap('Bình giữ nhiệt');
      expect(
        find.text(
          'Sự kiện lặp: Deal này đã được ghi nhận (1/2), không cộng thêm tiến độ.',
        ),
        findsOneWidget,
      );
      await back();

      // Viewing an expired deal does NOT increase progress.
      await tap('Đã hết hạn');
      await tap('Túi tote canvas');
      expect(
        find.text(
          'Deal đã hết hạn nên không tính vào tiến độ nhiệm vụ (1/2).',
        ),
        findsOneWidget,
      );
      await back();

      // Viewing a 2nd distinct active deal completes 2/2 and awards +20 points.
      await tap('Còn hạn');
      await tap('Tai nghe Bluetooth');
      expect(
        find.text(
          'Nhiệm vụ hoàn thành: Khám phá 2 deal còn hạn · Tiến độ 2/2 · +20 điểm khả dụng.',
        ),
        findsOneWidget,
      );
      await back();

      // Viewing a 3rd active deal does NOT award extra points.
      await tap('Kem chống nắng SPF 50');
      expect(
        find.text(
          'Nhiệm vụ Khám phá 2 deal còn hạn đã hoàn thành (2/2), không cộng thêm điểm thưởng.',
        ),
        findsOneWidget,
      );
      await tap('Xem nhiệm vụ');
      expect(
        find.text('Tiến độ: 2/2 · Đã hoàn thành (+20 điểm)'),
        findsOneWidget,
      );
      expect(
        find.text('Đã ghi nhận: Bình giữ nhiệt, Tai nghe Bluetooth'),
        findsOneWidget,
      );

      // Now test qualifying mock order mission (requires >= 100 approved points):
      // 1) Lazada order (80 approved points) is insufficient -> remains 0/1.
      await tap('Tạo đơn mua mẫu');
      await tester.enterText(
        find.byType(TextField),
        'https://www.lazada.vn/products/noti-tai-nghe-i2002.html',
      );
      await tap('Xem trước');
      await tap('Xác nhận');
      final lazadaClickId = tester
          .widget<SelectableText>(find.byType(SelectableText))
          .data!
          .split(' ')
          .last;
      final lazadaOrderNumber = 'MOCK-MATCHED-$lazadaClickId';
      await tap('Mô phỏng đơn khớp');
      await tap('Mở Ví điểm');
      await tap('Lazada · Chờ duyệt\n$lazadaOrderNumber');
      await tap('Mô phỏng duyệt điểm');
      expect(find.text('100 điểm khả dụng'), findsOneWidget);

      await tap('Nhiệm vụ hằng ngày');
      expect(find.text('Tiến độ: 0/1 · Chưa đủ điều kiện'), findsOneWidget);

      // 2) Shopee order (120 approved points >= 100) completes 1/1 and awards +35 points!
      await tap('Tạo đơn mua mẫu');
      await tester.enterText(
        find.byType(TextField),
        'https://shopee.vn/product/1001/2001',
      );
      await tap('Xem trước');
      await tap('Xác nhận');
      final shopeeClickId = tester
          .widget<SelectableText>(find.byType(SelectableText))
          .data!
          .split(' ')
          .last;
      final shopeeOrderNumber = 'MOCK-MATCHED-$shopeeClickId';
      await tap('Mô phỏng đơn khớp');
      await tap('Mở Ví điểm');
      await tap('Shopee · Chờ duyệt\n$shopeeOrderNumber');
      await tap('Mô phỏng duyệt điểm');

      // 20 (deal mission) + 80 (Lazada) + 120 (Shopee) + 35 (order mission) = 255 available points.
      expect(find.text('255 điểm khả dụng'), findsOneWidget);
      expect(find.text('+35 điểm khả dụng'), findsOneWidget);
      expect(
        find.textContaining('Đơn mua đủ chuẩn trong ngày (1/1, thể lệ v1)'),
        findsOneWidget,
      );
      expect(
        find.textContaining('Khám phá 2 deal còn hạn (2/2, thể lệ v1)'),
        findsOneWidget,
      );

      await tap('Nhiệm vụ hằng ngày');
      expect(
        find.text('Tiến độ: 1/1 · Đã hoàn thành (+35 điểm)'),
        findsOneWidget,
      );
      expect(find.text('Số dư khả dụng: 255 điểm'), findsOneWidget);
    },
  );
}

