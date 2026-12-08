import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'Trợ lý xem trước đề xuất nhắc giờ sale, hủy/hết hạn/sai quyền không lưu, xác nhận & phát lại dùng chung Đồng hồ săn sale không trùng',
    (tester) async {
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
        await tester.pump(const Duration(milliseconds: 100));
        await tester.tap(target);
        await tester.pump(const Duration(milliseconds: 400));
      }

      Future<void> askQuestion(String question) async {
        final input = find.byKey(const Key('assistant-question-input'));
        await tap(input);
        await tester.enterText(input, question);
        await tester.pump(const Duration(milliseconds: 200));
        await tap(find.byTooltip('Gửi câu hỏi'));
      }

      await tester.pumpWidget(const NotiApp());
      await waitFor(find.text('Đang duyệt với tư cách khách'));

      await tap(find.text('Trợ lý & Trợ giúp'));
      await waitFor(find.text('Trợ lý mua sắm · Mock AI local'));

      // Sign in as Tài khoản A inside AssistantScreen
      await tap(find.text('Đăng nhập thử').first);
      await tap(find.text('Tài khoản A'));
      await waitFor(find.text('Tài khoản A'));

      // Clean any pre-existing pending reminders on Tài khoản A via Đồng hồ săn sale
      await tester.pageBack();
      await tester.pump(const Duration(milliseconds: 400));
      await tap(find.text('Đồng hồ săn sale'));
      await waitFor(find.text('Mốc sale mẫu · 12:00 giờ Việt Nam'));
      while (find.byTooltip('Hủy lịch nhắc').evaluate().isNotEmpty) {
        await tap(find.byTooltip('Hủy lịch nhắc').first);
      }
      await waitFor(find.text('Chưa có lịch nhắc sắp tới.'));
      await tester.pageBack();
      await tester.pump(const Duration(milliseconds: 400));

      await tap(find.text('Trợ lý & Trợ giúp'));
      await waitFor(find.text('Trợ lý mua sắm · Mock AI local'));

      // 1. Preview proposal #1 -> verify Đồng hồ săn sale still has 0 reminders -> cancel -> still 0 reminders
      await tap(
        find.byKey(
          const Key('assistant-action-preset-action-preset-thermos-noon'),
        ),
      );
      await waitFor(find.text('Chờ xác nhận · Chưa lưu thay đổi'));

      await tap(find.text('Hủy đề xuất').first);
      await waitFor(find.text('Đã hủy đề xuất · Không lưu thay đổi'));

      // 2. Preview proposal #2 -> expire confirmation session -> attempt confirm after expiry rejected -> 0 reminders
      await askQuestion('Đặt lịch nhắc giờ sale Tai nghe Bluetooth lúc 20:00');
      await waitFor(find.text('Chờ xác nhận · Chưa lưu thay đổi'));

      await tap(find.text('Mô phỏng hết phiên xác nhận').first);
      await waitFor(find.text('Hết phiên xác nhận · Không lưu thay đổi'));

      await tap(find.text('Thử gửi xác nhận sau khi hết hạn').first);
      await waitFor(
        find.text('Phiên xác nhận đã hết hạn. Không có lịch nhắc nào được lưu.'),
      );

      // 3. Preview proposal #3 ('sau 30 giây') as Tài khoản A -> test permission re-check on Guest & Tài khoản B
      await askQuestion('Nhắc giờ sale Bình giữ nhiệt sau 30 giây');
      await waitFor(find.text('Chờ xác nhận · Chưa lưu thay đổi'));

      await tap(find.text('Đăng xuất').first);
      await waitFor(find.text('Đăng nhập thử'));

      await tap(find.text('Xác nhận đặt lịch nhắc').first);
      await waitFor(
        find.text(
          'Hãy đăng nhập tài khoản thành viên trước khi xác nhận đặt lịch nhắc.',
        ),
      );

      await tap(find.text('Đăng nhập thử').first);
      await tap(find.text('Tài khoản B'));
      await waitFor(find.text('Tài khoản B'));

      await tap(find.text('Xác nhận đặt lịch nhắc').first);
      await waitFor(
        find.text('Phiên xác nhận này thuộc tài khoản khác, không thể thực thi.'),
      );

      // Verify Tài khoản B has 0 reminders in Đồng hồ săn sale
      await tap(find.text('Mở Đồng hồ săn sale').first);
      await waitFor(find.text('Chưa có lịch nhắc sắp tới.'));
      await tester.pageBack();
      await tester.pump(const Duration(milliseconds: 400));

      // 4. Switch back to Tài khoản A -> confirm succeeds -> replay confirm does not duplicate -> triggers in Đồng hồ săn sale
      await tap(find.text('Đăng xuất').first);
      await waitFor(find.text('Đăng nhập thử'));
      await tap(find.text('Đăng nhập thử').first);
      await tap(find.text('Tài khoản A'));
      await waitFor(find.text('Tài khoản A'));

      // Check Đồng hồ săn sale BEFORE confirming -> still 0 reminders after cancel, expiry, and unauthorized attempts!
      await tap(find.text('Mở Đồng hồ săn sale').first);
      await waitFor(find.text('Chưa có lịch nhắc sắp tới.'));
      await tester.pageBack();
      await tester.pump(const Duration(milliseconds: 400));

      await tap(find.text('Xác nhận đặt lịch nhắc').first);
      await waitFor(find.text('Đã xác nhận · Đã lưu lịch nhắc'));
      await waitFor(
        find.text('Kết quả thực thi: Đã lưu lịch nhắc giờ sale thành công.'),
      );

      await tap(find.text('Gửi lại xác nhận').first);
      await waitFor(
        find.text(
          'Phát lại xác nhận: Giữ nguyên lịch nhắc đã lưu, không tạo lịch trùng.',
        ),
      );

      await tap(find.text('Mở Đồng hồ săn sale').first);
      await waitFor(find.widgetWithText(ListTile, 'Bình giữ nhiệt'));
      expect(find.widgetWithText(ListTile, 'Bình giữ nhiệt'), findsOneWidget);
      expect(find.widgetWithText(ListTile, 'Tai nghe Bluetooth'), findsNothing);

      // Advance mock clock +1 minute -> triggers real reminder notification and opens offer details
      await tap(find.text('+1 phút'));
      await waitFor(find.text('Thông báo lịch nhắc'));
      expect(find.widgetWithText(ListTile, 'Bình giữ nhiệt'), findsOneWidget);

      final openDealAction = find.text('Mở deal');
      await tap(
        openDealAction.evaluate().isEmpty
            ? find.widgetWithText(ListTile, 'Bình giữ nhiệt')
            : openDealAction,
      );
      await waitFor(find.text('Chi tiết ưu đãi'));
      await waitFor(find.text('Bình giữ nhiệt'));
      expect(find.text('159.000 ₫'), findsOneWidget);
    },
  );
}

