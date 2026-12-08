import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Theo dõi đổi voucher, hoàn điểm và xem mã trong Quà của tôi', (
    tester,
  ) async {
    const title = 'Voucher mẫu 20.000 ₫';

    Future<void> tap(Finder target) async {
      await tester.ensureVisible(target);
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    Future<void> back() async {
      await tester.pageBack();
      await tester.pumpAndSettle();
    }

    Finder cardWith(String label) =>
        find.ancestor(of: find.text(label), matching: find.byType(Card));

    Finder inside(Finder parent, String label) =>
        find.descendant(of: parent, matching: find.text(label));

    await tester.pumpWidget(const NotiApp());
    await tester.pumpAndSettle();
    await tap(find.text('Đăng nhập thử'));
    await tap(find.text('Tài khoản A'));
    await tap(find.text('Đổi quà'));

    final voucher = cardWith(title);
    final redeem = inside(voucher, 'Đổi voucher');
    expect(inside(voucher, '60 điểm · Còn 1 suất'), findsOneWidget);
    expect(
      inside(voucher, 'Dùng một lần cho đơn mẫu từ 99.000 ₫.'),
      findsOneWidget,
    );
    expect(
      find.descendant(of: voucher, matching: find.textContaining('Hạn dùng')),
      findsOneWidget,
    );
    expect(inside(voucher, 'Bạn chưa đủ điểm khả dụng.'), findsOneWidget);
    expect(
      inside(cardWith('Voucher mẫu 50.000 ₫'), 'Quà đã hết hàng.'),
      findsOneWidget,
    );
    expect(
      tester
          .widget<FilledButton>(
            find.ancestor(of: redeem, matching: find.byType(FilledButton)),
          )
          .onPressed,
      isNull,
    );
    await back();

    await tap(find.text('Bình giữ nhiệt'));
    await tap(find.text('Mua tích điểm'));
    await tap(find.text('Xác nhận'));
    await tap(find.text('Mô phỏng đơn khớp'));
    await tap(find.text('Mở Ví điểm'));
    await tap(find.textContaining('Shopee · Chờ duyệt'));
    await tap(find.text('Mô phỏng duyệt điểm'));
    expect(find.text('120 điểm khả dụng'), findsOneWidget);
    await tap(find.text('Đổi quà'));
    await tap(redeem);
    expect(find.text('Xác nhận đổi quà'), findsOneWidget);
    await tap(find.text('Hủy'));
    expect(find.text('120 điểm khả dụng'), findsOneWidget);
    expect(inside(voucher, '60 điểm · Còn 1 suất'), findsOneWidget);

    await tap(redeem);
    await tap(find.text('Mô phỏng xử lý chậm'));
    await tap(find.text('Xác nhận đổi'));
    expect(find.textContaining('Đang xử lý.'), findsOneWidget);
    expect(find.byType(SelectableText), findsNothing);
    await tap(find.text('Mô phỏng chưa rõ kết quả'));
    expect(find.textContaining('Chưa rõ kết quả.'), findsOneWidget);
    await back();
    expect(inside(voucher, '60 điểm · Còn 0 suất'), findsOneWidget);
    expect(find.text('60 điểm khả dụng'), findsOneWidget);
    await back();
    expect(find.text('60 điểm đang giữ'), findsOneWidget);
    await tap(find.text('Đổi quà'));
    await tap(find.text('Quà của tôi'));
    expect(find.textContaining('Chưa rõ kết quả.'), findsOneWidget);
    await tap(find.text('Mô phỏng thất bại cuối'));
    expect(find.text('Đổi quà thất bại. Điểm đã được hoàn.'), findsOneWidget);
    await back();
    expect(inside(voucher, '60 điểm · Còn 1 suất'), findsOneWidget);
    expect(find.text('120 điểm khả dụng'), findsOneWidget);

    await tap(redeem);
    await tap(find.text('Xác nhận đổi'));
    final issuedCode = find.byType(SelectableText);
    for (
      var attempt = 0;
      attempt < 60 && issuedCode.evaluate().isEmpty;
      attempt++
    ) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    expect(
      issuedCode,
      findsOneWidget,
      reason: tester
          .widgetList<Text>(find.byType(Text))
          .map((text) => text.data)
          .join('\n'),
    );
    await tester.pumpAndSettle();
    expect(find.text('Quà của tôi'), findsOneWidget);
    expect(find.text(title), findsNWidgets(2));
    expect(find.textContaining('Hạn dùng'), findsOneWidget);
    final code = tester.widget<SelectableText>(issuedCode).data!;
    expect(code, startsWith('MOCK-'));

    String? copied;
    final messenger = tester.binding.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
      if (call.method == 'Clipboard.setData') {
        copied = call.arguments['text'] as String;
      }
      return null;
    });
    try {
      await tap(find.text('Sao chép mã'));
      expect(copied, code);
      expect(find.text('Đã sao chép mã.'), findsOneWidget);
    } finally {
      messenger.setMockMethodCallHandler(SystemChannels.platform, null);
    }

    await back();
    expect(inside(voucher, 'Quà đã hết hàng.'), findsOneWidget);
    expect(find.text('60 điểm khả dụng'), findsOneWidget);
    expect(find.textContaining('điểm đang giữ'), findsNothing);
    await tap(find.text('Quà của tôi'));
    expect(
      tester.widget<SelectableText>(find.byType(SelectableText)).data,
      code,
    );
    await back();
    await back();
    expect(find.text('60 điểm khả dụng'), findsOneWidget);
    expect(find.text('-60 điểm khả dụng'), findsOneWidget);
    await back();
    await back();
    await back();
    await tap(find.text('Đăng xuất'));
  });
}
