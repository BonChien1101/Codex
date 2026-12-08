import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'Khách hỏi deal và cách sử dụng qua Mock AI Provider, mở nguồn/thẻ deal và đi tới màn phù hợp',
    (tester) async {
      Future<void> tap(Finder target) async {
        await tester.ensureVisible(target);
        await tester.tap(target);
        await tester.pumpAndSettle();
      }

      Future<void> waitFor(Finder target) async {
        final deadline = DateTime.now().add(const Duration(seconds: 12));
        while (target.evaluate().isEmpty && DateTime.now().isBefore(deadline)) {
          await tester.pump(const Duration(milliseconds: 100));
        }
        expect(target, findsWidgets);
      }

      Future<void> askQuestion(String question) async {
        final input = find.byKey(const Key('assistant-question-input'));
        await tap(input);
        await tester.enterText(input, question);
        await tester.pumpAndSettle();
        await tap(find.byTooltip('Gửi câu hỏi'));
      }

      await tester.pumpWidget(const NotiApp());
      await tester.pumpAndSettle();
      await waitFor(find.text('Đang duyệt với tư cách khách'));

      await tap(find.text('Trợ lý & Trợ giúp'));
      await waitFor(find.text('Trợ lý mua sắm · Mock AI local'));

      // 1. Deterministic replay check across the built-in question set (including missing data)
      await tap(find.byKey(const Key('assistant-replay-button')));
      await waitFor(
        find.textContaining('Đã chạy lại 6 câu hỏi mẫu: Kết quả xác định'),
      );

      // 2. Deal lookup as guest -> open deal card -> back -> re-ask deterministically
      await tap(
        find.byKey(const Key('assistant-preset-preset-active-deal')),
      );
      await waitFor(find.byKey(const Key('assistant-deal-thermos')));
      expect(find.byKey(const Key('assistant-deal-home-20k')), findsOneWidget);

      await tap(find.byKey(const Key('assistant-deal-thermos')));
      await waitFor(find.text('Chi tiết ưu đãi'));
      expect(find.text('159.000 ₫'), findsOneWidget);

      await tester.pageBack();
      await tester.pumpAndSettle();

      await tap(find.text('Hỏi lại').first);
      await waitFor(find.byKey(const Key('assistant-turn-1')));

      // 3. Usage question -> open guide source -> jump to target screen (/purchase)
      await askQuestion(
        'Làm sao dán link mua hàng tích điểm và khi nào điểm được duyệt?',
      );
      await waitFor(
        find.byKey(const Key('assistant-source-guide-earn-points')),
      );

      await tap(find.byKey(const Key('assistant-source-guide-earn-points')));
      await waitFor(find.text('Chi tiết hướng dẫn'));
      expect(find.text('Các bước thực hiện'), findsOneWidget);

      await tap(find.text('Mở Dán link tích điểm'));
      await waitFor(find.text('Xem trước'));

      await tester.pageBack();
      await tester.pumpAndSettle();
      await tester.pageBack();
      await tester.pumpAndSettle();

      // 4. Missing data query -> deterministic insufficient_data notice + navigate to So sánh giá
      await askQuestion(
        'Có deal tủ lạnh Side by Side Inverter nào còn hạn không?',
      );
      await waitFor(find.text('Thiếu dữ liệu khớp trực tiếp'));

      await tap(find.byKey(const Key('assistant-action-open-price-comparison')));
      await waitFor(find.text('Chọn quy cách để xem giá'));
    },
  );
}

