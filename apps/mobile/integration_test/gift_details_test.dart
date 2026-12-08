import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Đổi thẻ điện thoại và theo dõi giao quà vật lý', (tester) async {
    const phone = 'Thẻ điện thoại mẫu 20.000 ₫';
    const physical = 'Túi vải Noti mẫu';

    Future<void> tap(Finder target) async {
      await tester.ensureVisible(target);
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    Future<void> back() async {
      await tester.pageBack();
      await tester.pumpAndSettle();
    }

    Finder inGiftCard(String title, String label) => find.descendant(
      of: find.ancestor(of: find.text(title), matching: find.byType(Card)),
      matching: find.text(label),
    );

    await tester.pumpWidget(const NotiApp());
    await tester.pumpAndSettle();
    await tap(find.text('Đăng nhập thử'));
    await tap(find.text('Tài khoản A'));
    await tap(find.text('Bình giữ nhiệt'));
    await tap(find.text('Mua tích điểm'));
    await tap(find.text('Xác nhận'));
    await tap(find.text('Mô phỏng đơn khớp'));
    await tap(find.text('Mở Ví điểm'));
    await tap(find.textContaining('Shopee · Chờ duyệt'));
    await tap(find.text('Mô phỏng duyệt điểm'));
    await tap(find.text('Đổi quà'));

    await tap(inGiftCard(phone, 'Đổi thẻ điện thoại'));
    await tap(find.text('Xác nhận đổi'));
    await tap(inGiftCard(phone, 'Xem chi tiết'));
    expect(find.textContaining('*100*<mã thẻ>#'), findsOneWidget);
    expect(
      tester.widget<SelectableText>(find.byType(SelectableText)).data,
      startsWith('MOCK-PHONE-'),
    );
    await back();

    await tap(inGiftCard(physical, 'Đổi quà vật lý'));
    await tap(find.text('Xác nhận đổi'));
    await tap(inGiftCard(physical, 'Xem chi tiết'));
    expect(
      find.text('12 Đường Mẫu, Phường Demo, TP. Hồ Chí Minh'),
      findsOneWidget,
    );
    expect(find.text('Hiện tại: Chuẩn bị hàng'), findsOneWidget);
    await tap(find.text('Mô phỏng đang giao'));
    expect(find.text('Hiện tại: Đang giao'), findsOneWidget);
    await tap(find.text('Mô phỏng đã giao'));
    expect(find.text('Hiện tại: Đã giao'), findsOneWidget);
    await back();
    expect(find.text('10 điểm khả dụng'), findsOneWidget);
    await tap(find.text('Quà của tôi'));
    await tap(inGiftCard(physical, 'Xem chi tiết'));
    expect(find.text('Hiện tại: Đã giao'), findsOneWidget);

    await back();
    await back();
    await back();
    await back();
    await back();
    await tap(find.text('Đăng xuất'));
    await tap(find.text('Đăng nhập thử'));
    await tap(find.text('Tài khoản B'));
    await tap(find.text('Đổi quà'));
    await tap(find.text('Quà của tôi'));
    expect(find.text('Bạn chưa đổi quà nào.'), findsOneWidget);
    expect(find.text(phone), findsNothing);
    expect(find.text(physical), findsNothing);
  });
}
