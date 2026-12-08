import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:noti_mobile/main.dart';
import 'package:noti_mobile/share_inbox.dart';

void main() {
  test('Trích link web từ nội dung chia sẻ và giữ nguyên truy vấn', () {
    const url = 'https://shopee.vn/product/1001/2001?ref=a%2Fb&source=share';
    expect(sharedWebUrl(url), url);
    expect(sharedWebUrl('  $url\n'), url);
    expect(sharedWebUrl('Link deal ($url)'), url);
    expect(sharedWebUrl('Xem ưu đãi: "$url"'), url);
  });

  test('Nhận ra nội dung chia sẻ thiếu link web hợp lệ', () {
    expect(sharedWebUrl('Chỉ có tiêu đề'), isNull);
    expect(sharedWebUrl('ftp://example.com/deal'), isNull);
    expect(sharedWebUrl('https:///thiếu-tên-miền'), isNull);
  });

  testWidgets('Nhận nội dung chia sẻ lúc mở app và khi app đang chạy', (
    tester,
  ) async {
    const channel = MethodChannel('noti/share_inbox');
    final messenger = tester.binding.defaultBinaryMessenger;
    final pending = ['Chỉ có tiêu đề'];
    messenger.setMockMethodCallHandler(channel, (call) async {
      expect(call.method, 'takeSharedTexts');
      final result = pending.toList();
      pending.clear();
      return result;
    });

    await tester.pumpWidget(const NotiApp());
    await tester.pumpAndSettle();
    expect(pending, isEmpty);
    expect(
      find.text('Nội dung chia sẻ không có link web hợp lệ.'),
      findsOneWidget,
    );

    Future<void> goBack() async {
      await tester.pageBack();
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));
    }

    await goBack();
    expect(find.text('Noti'), findsOneWidget);

    pending.add('Nội dung mới');
    final signal = const StandardMethodCodec().encodeMethodCall(
      const MethodCall('shareAvailable'),
    );
    await messenger.handlePlatformMessage(channel.name, signal, (_) {});
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(pending, isEmpty);
    expect(
      find.text('Nội dung chia sẻ không có link web hợp lệ.'),
      findsOneWidget,
    );

    await goBack();
    pending.add('Nội dung khi mở lại app');
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(pending, isEmpty);
    expect(
      find.text('Nội dung chia sẻ không có link web hợp lệ.'),
      findsOneWidget,
    );
  });
}
