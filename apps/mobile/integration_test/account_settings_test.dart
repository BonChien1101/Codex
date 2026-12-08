import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Hồ sơ, giao diện và yêu cầu xóa được lưu riêng theo tài khoản', (
    tester,
  ) async {
    const editedName = 'Người mua A';
    const settings = 'Cài đặt tài khoản';
    const requestDeletion = 'Yêu cầu xóa tài khoản';
    const pending = 'Đã gửi yêu cầu xóa tài khoản. Đang chờ xử lý.';
    final nameField = find.byType(TextFormField);
    final themeField = find.byType(DropdownButtonFormField<ThemeMode>);

    Future<void> tap(Finder finder) async {
      await tester.ensureVisible(finder);
      await tester.tap(finder);
      await tester.pumpAndSettle();
    }

    Future<void> tapText(String label) => tap(find.text(label));

    Future<void> signOut() async {
      await tapText('Đăng xuất');
      final guest = find.text('Đang duyệt với tư cách khách');
      for (
        var attempt = 0;
        attempt < 60 && guest.evaluate().isEmpty;
        attempt++
      ) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      expect(guest, findsOneWidget);
    }

    Future<void> reopenApp() async {
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pumpAndSettle();
      await tester.pumpWidget(const NotiApp());
      await tester.pumpAndSettle();
    }

    Future<void> saveTheme(ThemeMode mode, String label, {String? name}) async {
      await tap(themeField);
      await tap(find.text(label).hitTestable().last);
      final dropdown = find.byType(DropdownButton<ThemeMode>);
      expect(tester.widget<DropdownButton<ThemeMode>>(dropdown).value, mode);

      if (name != null) {
        await tap(nameField);
        await tester.enterText(nameField, name);
        await tester.pumpAndSettle();
        expect(find.text(name), findsOneWidget);
      }
      await tap(find.widgetWithText(FilledButton, 'Lưu thay đổi'));
      expect(find.text('Nhập tên hiển thị từ 1 đến 80 ký tự.'), findsNothing);
      expect(find.text('Không thể lưu thay đổi. Hãy thử lại.'), findsNothing);
      expect(find.text('Đã lưu thay đổi.'), findsOneWidget);
    }

    Brightness brightness() =>
        Theme.of(tester.element(find.byType(AppBar))).brightness;

    tester.binding.platformDispatcher.platformBrightnessTestValue =
        Brightness.dark;
    addTearDown(
      tester.binding.platformDispatcher.clearPlatformBrightnessTestValue,
    );

    await reopenApp();
    expect(find.text(settings), findsNothing);
    await tapText('Đăng nhập thử');
    await tapText('Tài khoản A');
    await tapText(settings);
    expect(brightness(), Brightness.dark);

    await saveTheme(ThemeMode.light, 'Sáng', name: '  $editedName  ');
    expect(brightness(), Brightness.light);
    expect(find.text(editedName), findsOneWidget);
    await saveTheme(ThemeMode.system, 'Theo máy');
    expect(brightness(), Brightness.dark);

    tester.binding.platformDispatcher.platformBrightnessTestValue =
        Brightness.light;
    await tester.pumpAndSettle();
    expect(brightness(), Brightness.light);
    await saveTheme(ThemeMode.dark, 'Tối');
    expect(brightness(), Brightness.dark);

    await reopenApp();
    expect(find.text(editedName), findsOneWidget);
    expect(brightness(), Brightness.dark);
    await tapText(settings);
    expect(find.text(editedName), findsOneWidget);

    await tapText(requestDeletion);
    await tapText('Hủy');
    expect(find.text(pending), findsNothing);
    await tapText(requestDeletion);
    await tapText('Tài khoản B');
    expect(
      find.text('Xác thực lại thất bại. Hãy chọn tài khoản đang đăng nhập.'),
      findsOneWidget,
    );
    expect(find.text(pending), findsNothing);
    await tapText('Tài khoản A');
    expect(find.text(pending), findsOneWidget);
    expect(find.text(requestDeletion), findsNothing);

    await reopenApp();
    await tapText(settings);
    expect(find.text(pending), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    await signOut();

    await tapText('Đăng nhập thử');
    await tapText('Tài khoản B');
    expect(brightness(), Brightness.light);
    expect(find.text(editedName), findsNothing);
    await tapText(settings);
    expect(find.text('Tài khoản B'), findsOneWidget);
    expect(find.text(pending), findsNothing);
    expect(find.text(requestDeletion), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    await signOut();
  });
}
