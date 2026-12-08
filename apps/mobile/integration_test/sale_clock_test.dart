import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Đặt lịch nhắc, mở lại app, tiến đồng hồ và mở đúng deal', (
    tester,
  ) async {
    Future<void> waitFor(Finder target) async {
      final deadline = DateTime.now().add(const Duration(seconds: 12));
      while (target.evaluate().isEmpty && DateTime.now().isBefore(deadline)) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      expect(target, findsOneWidget);
    }

    Future<void> tap(Finder target) async {
      await waitFor(target);
      await tester.ensureVisible(target);
      await tester.tap(target);
      await tester.pump(const Duration(milliseconds: 400));
    }

    Future<void> tapText(String label) => tap(find.text(label));

    const thermos = 'Bình giữ nhiệt';
    const earbuds = 'Tai nghe Bluetooth';
    const history = 'Thông báo lịch nhắc';
    Finder tile(String title) => find.widgetWithText(ListTile, title);
    String timeOnTile(String title) =>
        (tester.widget<ListTile>(tile(title)).subtitle! as Text).data!
            .split('\n')
            .first;

    Future<void> addReminder(String title) async {
      await tapText('Thêm lịch nhắc');
      await tap(find.byType(DropdownButton<String>));
      await tap(find.widgetWithText(DropdownMenuItem<String>, title).last);
      await tapText('Sau 30 giây');
      await tapText('Lưu lịch nhắc');
      await waitFor(tile(title));
    }

    await tester.pumpWidget(const NotiApp());
    await tapText('Đồng hồ săn sale');
    await waitFor(find.text('Mốc sale mẫu · 12:00 giờ Việt Nam'));
    await addReminder(earbuds);
    await tap(
      find.descendant(
        of: tile(earbuds),
        matching: find.byTooltip('Hủy lịch nhắc'),
      ),
    );
    await waitFor(find.text('Chưa có lịch nhắc sắp tới.'));
    await addReminder(thermos);
    final firstTime = timeOnTile(thermos);

    await tapText('+10 giây');
    expect(find.text(history), findsNothing);
    await tap(find.byTooltip('Sửa lịch nhắc'));
    await tapText('Sau 30 giây');
    await tapText('Lưu lịch nhắc');
    await waitFor(tile(thermos));
    final editedTime = timeOnTile(thermos);
    expect(editedTime, isNot(firstTime));

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pumpWidget(const NotiApp());
    await tapText('Đồng hồ săn sale');
    await waitFor(tile(thermos));
    expect(timeOnTile(thermos), editedTime);
    expect(tile(earbuds), findsNothing);
    expect(find.text(history), findsNothing);

    await tapText('+1 phút');
    await waitFor(find.text(history));
    expect(timeOnTile(thermos), editedTime);
    expect(tile(earbuds), findsNothing);

    final alert = find.text('Mở deal');
    await tap(alert.evaluate().isEmpty ? tile(thermos) : alert);
    await waitFor(find.text('Chi tiết ưu đãi'));
    await waitFor(find.text(thermos));
    await waitFor(find.text('Bình inox 500 ml'));
  });
}
