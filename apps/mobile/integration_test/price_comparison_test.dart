import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Khách tìm mặt hàng và so sánh đúng quy cách qua API', (
    tester,
  ) async {
    Future<void> tap(Finder target) async {
      await tester.ensureVisible(target);
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    Future<void> waitFor(Finder target) async {
      final deadline = DateTime.now().add(const Duration(seconds: 10));
      while (target.evaluate().isEmpty && DateTime.now().isBefore(deadline)) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      expect(target, findsOneWidget);
    }

    Future<void> search(String query, String expected) async {
      final field = find.byType(TextField);
      await tap(field);
      await tester.enterText(field, query);
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(field).controller!.text, query);
      await tap(find.byTooltip('Tìm kiếm'));
      await waitFor(find.text(expected));
    }

    await tester.pumpWidget(const NotiApp());
    await tester.pumpAndSettle();
    await tap(find.text('So sánh giá'));
    await waitFor(find.text('Chọn quy cách để xem giá'));

    await search('khong-co-mat-hang', 'Không tìm thấy mặt hàng phù hợp.');
    await search('sua tuoi khong duong', 'Sữa tươi Vinamilk không đường');
    expect(find.text('Gạo ST25'), findsNothing);

    await tap(find.text('1 hộp × 180 ml'));
    await waitFor(find.textContaining('Khoảng quan sát 30 ngày'));
    expect(find.text('Giá siêu thị'), findsOneWidget);
    expect(find.text('Giá giao dịch trên sàn'), findsOneWidget);
    expect(find.text('Giá thấp nhất · 8.000 ₫'), findsOneWidget);
    expect(find.text('Giá phổ biến · 8.500 ₫'), findsOneWidget);
    expect(find.text('Giá thấp nhất · 7.000 ₫'), findsOneWidget);
    expect(find.text('Giá phổ biến · 7.500 ₫'), findsOneWidget);
    expect(find.textContaining('Bách Hóa Xanh'), findsOneWidget);
    expect(find.textContaining('Lazada'), findsNWidgets(2));
    expect(find.text('Dữ liệu cũ'), findsOneWidget);
    expect(find.text('Chưa ghi nhận giá'), findsOneWidget);

    await tester.pageBack();
    await tester.pumpAndSettle();
    await tap(find.text('4 hộp × 180 ml'));
    await waitFor(find.text('Giá thấp nhất · 30.000 ₫'));
    expect(find.text('Giá thấp nhất · 26.000 ₫'), findsOneWidget);
    expect(find.text('Giá thấp nhất · 7.000 ₫'), findsNothing);
    expect(find.text('5.000 ₫'), findsNothing);

    await tester.pageBack();
    await tester.pumpAndSettle();
    await tap(find.text('1 hộp × 1 lít'));
    await waitFor(find.text('Giá thấp nhất · 34.000 ₫'));
    expect(find.text('Chưa có giá trong khoảng quan sát.'), findsOneWidget);
    expect(find.text('27.000 ₫'), findsOneWidget);
    expect(find.text('Dữ liệu cũ'), findsOneWidget);

    await tester.pageBack();
    await tester.pumpAndSettle();
    await search('gao st25', 'Gạo ST25');
    await tap(find.text('1 túi × 2 kg'));
    await waitFor(find.textContaining('Khoảng quan sát 30 ngày'));
    expect(find.text('Chưa có giá trong khoảng quan sát.'), findsNWidgets(2));
  });
}
