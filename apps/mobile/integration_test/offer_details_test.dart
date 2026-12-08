import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:noti_mobile/main.dart';
import 'package:video_player/video_player.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Mở deal từ Trang chủ và tải ảnh, video local', (tester) async {
    await tester.pumpWidget(const NotiApp());
    await tester.pumpAndSettle();
    expect(find.text('Deal mẫu đã ẩn'), findsNothing);

    await _tap(tester, 'Bình giữ nhiệt');
    expect(find.text('Chi tiết ưu đãi'), findsOneWidget);
    expect(find.text('159.000 ₫'), findsOneWidget);
    expect(find.textContaining('Còn hạn ·'), findsOneWidget);
    expect(find.text('Điều kiện sử dụng'), findsOneWidget);
    expect(find.textContaining('gian hàng Shopee tham gia'), findsOneWidget);
    final image = tester.widget<Image>(find.byType(Image));
    expect((image.image as AssetImage).assetName, 'assets/offers/thermos.jpg');
    expect(find.text('Không thể tải ảnh ưu đãi.'), findsNothing);

    await _tap(tester, 'Xem video');
    expect(find.byType(VideoPlayer), findsOneWidget);
    expect(find.byTooltip('Phát video'), findsOneWidget);
    await _tap(tester, 'Đóng');
    expect(find.byType(VideoPlayer), findsNothing);
  });

  testWidgets('Mở voucher từ liên kết và sao chép đúng mã hiển thị', (
    tester,
  ) async {
    String? copiedCode;
    final messenger = tester.binding.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
      if (call.method == 'Clipboard.setData') {
        copiedCode = call.arguments['text'] as String;
      }
      return null;
    });
    addTearDown(
      () => messenger.setMockMethodCallHandler(SystemChannels.platform, null),
    );

    await _openLink(tester, 'home-20k');
    expect(find.text('Giảm 20.000 ₫ đồ gia dụng'), findsOneWidget);
    expect(find.text('NOTI20K'), findsOneWidget);
    expect(find.textContaining('mỗi tài khoản dùng một lần'), findsOneWidget);
    await _tap(tester, 'Sao chép mã');
    expect(copiedCode, 'NOTI20K');
    expect(find.text('Đã sao chép mã NOTI20K.'), findsOneWidget);
  });

  testWidgets('Liên kết cũ hiển thị voucher hết hạn và ẩn mã', (tester) async {
    await _openLink(tester, 'beauty-10k');
    expect(find.text('Giảm 10.000 ₫ mỹ phẩm'), findsOneWidget);
    expect(find.textContaining('Đã hết hạn ·'), findsOneWidget);
    expect(find.text('NOTI10K'), findsNothing);
    expect(find.text('Sao chép mã'), findsNothing);
  });

  for (final id in ['hidden-deal', 'missing-offer']) {
    testWidgets('Liên kết $id hiển thị ưu đãi không tìm thấy', (tester) async {
      await _openLink(tester, id);
      expect(find.text('Không tìm thấy ưu đãi này.'), findsOneWidget);
      expect(find.text('Deal mẫu đã ẩn'), findsNothing);
    });
  }
}

Future<void> _openLink(WidgetTester tester, String id) async {
  final dispatcher = tester.binding.platformDispatcher;
  dispatcher.defaultRouteNameTestValue = '/offers/$id';
  addTearDown(dispatcher.clearDefaultRouteNameTestValue);
  await tester.pumpWidget(const NotiApp());
  await tester.pumpAndSettle();
}

Future<void> _tap(WidgetTester tester, String label) async {
  final target = find.text(label);
  await tester.ensureVisible(target);
  await tester.tap(target);
  await tester.pumpAndSettle();
}
