import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Trang chủ đọc seed qua API và lọc ưu đãi bằng lối tắt', (
    tester,
  ) async {
    Future<void> tap(String label) async {
      final target = find.text(label);
      await tester.ensureVisible(target);
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    await tester.pumpWidget(const NotiApp());
    await tester.pumpAndSettle();

    expect(find.text('Lối tắt'), findsOneWidget);
    expect(find.text('Deal'), findsOneWidget);
    expect(find.text('Voucher'), findsOneWidget);
    expect(find.text('Bình giữ nhiệt'), findsOneWidget);
    expect(find.text('Tai nghe Bluetooth'), findsOneWidget);
    expect(find.text('Giảm 20.000 ₫ đồ gia dụng'), findsOneWidget);
    expect(find.text('Túi tote canvas'), findsNothing);

    await tap('Shopee');
    expect(find.text('Bình giữ nhiệt'), findsOneWidget);
    expect(find.text('Tai nghe Bluetooth'), findsNothing);

    await tap('Công nghệ');
    expect(find.text('Không có ưu đãi phù hợp.'), findsOneWidget);
    await tap('Bỏ bộ lọc');
    expect(find.text('Tai nghe Bluetooth'), findsOneWidget);

    await tap('Đã hết hạn');
    expect(find.text('Bình giữ nhiệt'), findsNothing);
    expect(find.text('Túi tote canvas'), findsOneWidget);
    expect(find.text('Giảm 10.000 ₫ mỹ phẩm'), findsOneWidget);

    await tap('Túi tote canvas');
    expect(find.text('Chi tiết ưu đãi'), findsOneWidget);
    expect(find.text('89.000 ₫'), findsOneWidget);
    expect(find.textContaining('Đã hết hạn ·'), findsOneWidget);
  });
}
