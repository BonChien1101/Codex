import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/home_catalog.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Theo dõi danh mục, nhận tin phù hợp và mở đúng deal', (
    tester,
  ) async {
    const checkDenied = bool.fromEnvironment(
      'CHECK_DENIED_NOTIFICATION_PERMISSION',
    );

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

    Future<void> tapText(String label) => tap(find.text(label));

    Future<void> back() async {
      await tester.pageBack();
      await tester.pumpAndSettle();
    }

    Future<void> follow(String category, bool value) async {
      final tile = find.widgetWithText(CheckboxListTile, category);
      if (tester.widget<CheckboxListTile>(tile).value != value) await tap(tile);
    }

    Future<void> publish(
      String deal, {
      required bool priority,
      required bool delivered,
      bool replay = false,
    }) async {
      await tapText('Mô phỏng thông báo');
      await tap(find.byType(DropdownButton<HomeOffer>));
      await tap(find.widgetWithText(DropdownMenuItem<HomeOffer>, deal));
      if (priority) {
        await tap(find.widgetWithText(CheckboxListTile, 'Deal nổi bật'));
      }
      await tapText('Phát sự kiện mới');
      await waitFor(
        find.text(
          delivered
              ? 'Đã gửi thông báo mẫu vào hộp thông báo.'
              : 'Sự kiện đã phát. Tài khoản này không khớp cài đặt nhận tin.',
        ),
      );
      if (replay) {
        await tapText('Phát lại sự kiện');
        await waitFor(find.text('Sự kiện đã xử lý. Hộp thông báo giữ nguyên.'));
      }
      await tapText('Đóng');
      await tester.pumpAndSettle();
    }

    await tester.pumpWidget(const NotiApp());
    await tester.pumpAndSettle();
    await tapText('Đăng nhập thử');
    await tapText('Tài khoản A');
    await tapText('Hộp thông báo');
    await tap(find.byTooltip('Cài đặt thông báo'));
    final toggle = find.widgetWithText(SwitchListTile, 'Thông báo Deal Feed');
    await waitFor(toggle);
    if (!tester.widget<SwitchListTile>(toggle).value) await tap(toggle);
    if (checkDenied) {
      await waitFor(find.text('Quyền thông báo đang bị chặn.'));
      expect(find.textContaining('Thông báo → Cho phép'), findsOneWidget);
    }
    await follow('Nhà cửa', true);
    await follow('Công nghệ', false);
    await follow('Làm đẹp', false);
    await follow('Thời trang', true);
    await tapText('Chỉ deal nổi bật');
    await tapText('Lưu cài đặt');
    await waitFor(find.text('Đã lưu cài đặt thông báo.'));
    await back();

    await tap(find.byTooltip('Cài đặt thông báo'));
    await waitFor(toggle);
    expect(tester.widget<SwitchListTile>(toggle).value, true);
    expect(
      tester
          .widget<ChoiceChip>(
            find.widgetWithText(ChoiceChip, 'Chỉ deal nổi bật'),
          )
          .selected,
      true,
    );
    expect(
      tester
          .widget<CheckboxListTile>(
            find.widgetWithText(CheckboxListTile, 'Nhà cửa'),
          )
          .value,
      true,
    );
    await back();

    final thermos = find.widgetWithText(ListTile, 'Bình giữ nhiệt');
    final earbuds = find.widgetWithText(ListTile, 'Tai nghe Bluetooth');
    final tote = find.widgetWithText(ListTile, 'Túi tote canvas');
    final thermosBefore = thermos.evaluate().length;
    final earbudsBefore = earbuds.evaluate().length;
    final toteBefore = tote.evaluate().length;
    await publish('Tai nghe Bluetooth', priority: true, delivered: false);
    await publish('Bình giữ nhiệt', priority: false, delivered: false);
    expect(earbuds.evaluate().length, earbudsBefore);
    expect(thermos.evaluate().length, thermosBefore);

    await publish(
      'Bình giữ nhiệt',
      priority: true,
      delivered: true,
      replay: true,
    );
    expect(thermos.evaluate().length, thermosBefore + 1);
    await tap(thermos.first);
    await waitFor(find.text('Bình giữ nhiệt'));
    expect(find.text('Chi tiết ưu đãi'), findsOneWidget);
    expect(find.textContaining('Còn hạn ·'), findsOneWidget);
    await back();
    await waitFor(thermos);
    expect(
      tester.widget<ListTile>(thermos.first).subtitle,
      isA<Text>().having((text) => text.data, 'data', contains('Đã đọc')),
    );

    await publish('Túi tote canvas (tin cũ)', priority: true, delivered: true);
    expect(tote.evaluate().length, toteBefore + 1);
    await tap(tote.first);
    await waitFor(find.text('Túi tote canvas'));
    expect(find.textContaining('Đã hết hạn ·'), findsOneWidget);
    expect(find.text('Mua tích điểm'), findsNothing);
  });
}
