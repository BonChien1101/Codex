import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Khách đăng nhập và tiếp tục xem cùng ưu đãi', (tester) async {
    await tester.pumpWidget(const NotiApp());
    await tester.pumpAndSettle();

    expect(find.text('Đang duyệt với tư cách khách'), findsOneWidget);
    await tester.ensureVisible(find.text('Bình giữ nhiệt'));
    await tester.tap(find.text('Bình giữ nhiệt'));
    await tester.pumpAndSettle();
    expect(find.text('Chi tiết ưu đãi'), findsOneWidget);

    await tester.ensureVisible(find.text('Đăng nhập thử'));
    await tester.tap(find.text('Đăng nhập thử'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Tài khoản A'));
    await tester.pumpAndSettle();

    expect(find.text('Chi tiết ưu đãi'), findsOneWidget);
    expect(find.text('Bình giữ nhiệt'), findsOneWidget);
    expect(find.text('Tài khoản A'), findsOneWidget);
    expect(find.text('Đã lưu: Đèn bàn'), findsOneWidget);

    await tester.ensureVisible(find.text('Đăng xuất'));
    await tester.tap(find.text('Đăng xuất'));
    await tester.pumpAndSettle();
    expect(find.text('Đang duyệt với tư cách khách'), findsOneWidget);
    expect(find.text('Đã lưu: Đèn bàn'), findsNothing);
  });

  testWidgets('Hủy và thử lại trên màn hiện tại, rồi khôi phục phiên B', (
    tester,
  ) async {
    Future<void> tap(String label) async {
      await tester.ensureVisible(find.text(label));
      await tester.tap(find.text(label));
      await tester.pumpAndSettle();
    }

    Future<void> reopenApp() async {
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pumpAndSettle();
      await tester.pumpWidget(const NotiApp());
      await tester.pumpAndSettle();
    }

    await reopenApp();
    await tap('Bình giữ nhiệt');
    await tap('Đăng nhập thử');
    await tap('Hủy');
    expect(find.text('Chi tiết ưu đãi'), findsOneWidget);
    expect(find.text('Đang duyệt với tư cách khách'), findsOneWidget);

    await tap('Đăng nhập thử');
    await tap('Mô phỏng lỗi');
    expect(
      find.text('Đăng nhập thất bại. Hãy chọn lại tài khoản.'),
      findsOneWidget,
    );
    await tap('Tài khoản B');
    expect(find.text('Chi tiết ưu đãi'), findsOneWidget);
    expect(find.text('Đã lưu: Tai nghe'), findsOneWidget);
    expect(find.text('Đã lưu: Đèn bàn'), findsNothing);

    await reopenApp();
    expect(find.text('Deal'), findsOneWidget);
    expect(find.text('Tài khoản B'), findsOneWidget);
    expect(find.text('Đã lưu: Tai nghe'), findsOneWidget);
    expect(find.text('Đã lưu: Đèn bàn'), findsNothing);

    await tap('Đăng xuất');
    await reopenApp();
    expect(find.text('Đang duyệt với tư cách khách'), findsOneWidget);
    expect(find.text('Tài khoản B'), findsNothing);
    expect(find.text('Đã lưu: Tai nghe'), findsNothing);
  });
}
