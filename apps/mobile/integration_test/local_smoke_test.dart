import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Flutter đọc dữ liệu PostgreSQL và nhận kết quả worker Redis', (
    tester,
  ) async {
    await tester.pumpWidget(const NotiApp());
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('Kiểm tra kết nối'), 250);
    await tester.tap(find.text('Kiểm tra kết nối'));
    await tester.pumpAndSettle(
      const Duration(milliseconds: 100),
      EnginePhase.sendSemanticsUpdate,
      const Duration(seconds: 40),
    );

    expect(find.text('Dữ liệu mẫu Noti'), findsOneWidget);
    expect(find.text('Tác vụ Redis đã hoàn tất'), findsOneWidget);
  });
}
