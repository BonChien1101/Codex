import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'Dán link và vào từ deal để xác nhận lượt nhấp bằng tài khoản thử',
    (tester) async {
      Future<void> tap(String label) async {
        final target = find.text(label);
        await tester.ensureVisible(target);
        await tester.tap(target);
        await tester.pumpAndSettle();
      }

      Future<void> goBack() async {
        await tester.pageBack();
        await tester.pumpAndSettle();
      }

      Future<void> previewLink(String url) async {
        final input = find.byType(TextField);
        await tester.ensureVisible(input);
        await tester.tap(input);
        await tester.pumpAndSettle();
        await tester.enterText(input, url);
        await tester.pumpAndSettle();
        expect(tester.widget<TextField>(input).controller!.text, url);
        await tap('Xem trước');
      }

      String clickId() {
        expect(find.text('Đã tạo lượt nhấp'), findsOneWidget);
        final label = tester
            .widget<SelectableText>(find.byType(SelectableText))
            .data!;
        expect(label, matches(r'^Mã lượt nhấp [\da-f-]{36}$'));
        return label.split(' ').last;
      }

      final api = Dio(
        BaseOptions(
          baseUrl: const String.fromEnvironment(
            'API_BASE_URL',
            defaultValue: 'http://127.0.0.1:3000',
          ),
        ),
      );
      addTearDown(api.close);
      await tester.pumpWidget(const NotiApp());
      await tester.pumpAndSettle();
      await tap('Dán link');

      await previewLink('https://example.com/product/1');
      expect(find.textContaining('Link chưa được hỗ trợ'), findsOneWidget);
      expect(find.text('Xác nhận'), findsNothing);

      const lazada = 'https://www.lazada.vn/products/noti-tai-nghe-i2002.html';
      await previewLink(lazada);
      expect(find.text('Sàn Lazada'), findsOneWidget);
      expect(find.text('Đã tạo lượt nhấp'), findsNothing);
      expect(find.text('Đăng nhập để xác nhận lượt nhấp.'), findsOneWidget);
      await tap('Đăng nhập thử');
      await tap('Tài khoản A');
      expect(find.text('Sàn Lazada'), findsOneWidget);
      expect(find.text('Đã tạo lượt nhấp'), findsNothing);

      await tap('Xác nhận');
      final pastedClick = clickId();
      expect(find.text('Mở trang đích mô phỏng'), findsOneWidget);
      expect(find.text('Mở web dự phòng'), findsOneWidget);
      final mock = await api.get<String>('/affiliate/mock/$pastedClick');
      final fallback = await api.get<String>('/affiliate/web/$pastedClick');
      expect(mock.data, contains('Trang đích mô phỏng'));
      expect(fallback.data, contains('Trang web dự phòng'));
      expect(fallback.data, contains(pastedClick));

      await goBack();
      await tap('Bình giữ nhiệt');
      await tap('Mua tích điểm');
      expect(find.byType(TextField), findsNothing);
      expect(find.text('Bình giữ nhiệt'), findsOneWidget);
      expect(find.text('Sàn Shopee'), findsOneWidget);
      await tap('Xác nhận');
      expect(clickId(), isNot(pastedClick));

      await goBack();
      await goBack();
      await tap('Đăng xuất');
    },
  );
}
