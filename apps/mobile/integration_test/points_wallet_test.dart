import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Ví điểm ghi và đối soát đơn khớp của tài khoản đăng nhập', (
    tester,
  ) async {
    Future<void> tap(String label) async {
      final target = find.text(label);
      await tester.ensureVisible(target);
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    Future<void> back() async {
      await tester.pageBack();
      await tester.pumpAndSettle();
    }

    Future<void> signIn(String account) async {
      await tap('Đăng nhập thử');
      await tap(account);
    }

    Future<String> confirmClick(String url) async {
      await tap('Dán link');
      await tester.enterText(find.byType(TextField), url);
      await tap('Xem trước');
      await tap('Xác nhận');
      final label = tester.widget<SelectableText>(find.byType(SelectableText));
      return label.data!.split(' ').last;
    }

    int balance(String suffix) {
      final pattern = RegExp('^\\d+ điểm $suffix\$');
      final label = find.byWidgetPredicate(
        (widget) => widget is Text && pattern.hasMatch(widget.data ?? ''),
      );
      return int.parse(tester.widget<Text>(label).data!.split(' ').first);
    }

    await tester.pumpWidget(const NotiApp());
    await tester.pumpAndSettle();
    await signIn('Tài khoản A');
    await tap('Ví điểm');
    final pendingA = balance('chờ duyệt');
    final availableA = balance('khả dụng');
    await back();

    final clickA = await confirmClick('https://shopee.vn/product/1001/2001');
    final orderA = 'MOCK-MATCHED-$clickA';
    await tap('Mô phỏng đơn không khớp');
    expect(find.textContaining('Ví điểm giữ nguyên'), findsOneWidget);
    await tap('Mở Ví điểm');
    expect(balance('chờ duyệt'), pendingA);
    expect(balance('khả dụng'), availableA);
    expect(find.textContaining(clickA), findsNothing);
    await back();

    await tap('Mô phỏng đơn khớp');
    expect(find.text('Đã ghi nhận đơn và điểm chờ duyệt.'), findsOneWidget);
    await tap('Mở Ví điểm');
    expect(balance('chờ duyệt'), pendingA + 120);
    expect(balance('khả dụng'), availableA);
    expect(find.textContaining('Shopee · Chờ duyệt\n$orderA'), findsOneWidget);
    expect(find.text(orderA), findsOneWidget);
    expect(find.text('+120 điểm chờ duyệt'), findsWidgets);

    await tap('Shopee · Chờ duyệt\n$orderA');
    await tap('Mô phỏng duyệt điểm');
    expect(balance('chờ duyệt'), pendingA);
    expect(balance('khả dụng'), availableA + 120);
    final approved = find.text('Shopee · Đã duyệt điểm\n$orderA');
    final approvedTile = find.ancestor(
      of: approved,
      matching: find.byType(ExpansionTile),
    );
    expect(
      find.descendant(
        of: approvedTile,
        matching: find.text('+120 điểm khả dụng'),
      ),
      findsOneWidget,
    );
    expect(
      find.descendant(
        of: approvedTile,
        matching: find.text('-120 điểm chờ duyệt'),
      ),
      findsOneWidget,
    );
    expect(
      find.text('$orderA\nSàn xác nhận đơn đủ điều kiện tích điểm.'),
      findsNWidgets(2),
    );
    await back();
    await tap('Mô phỏng đơn khớp');
    expect(find.text('Đơn đã được duyệt điểm.'), findsOneWidget);
    await tap('Mở Ví điểm');
    await tap('Shopee · Đã duyệt điểm\n$orderA');
    await tap('Mô phỏng hoàn dòng này');
    expect(balance('khả dụng'), availableA);
    expect(balance('chờ duyệt'), pendingA);
    expect(find.text('Shopee · Đã hoàn hàng\n$orderA'), findsOneWidget);
    expect(find.text('-120 điểm khả dụng'), findsWidgets);
    expect(
      find.text(
        '$orderA\nSàn xác nhận hoàn dòng đơn. Điểm của dòng này được thu hồi.',
      ),
      findsOneWidget,
    );
    await back();
    await tap('Mô phỏng đơn khớp hai dòng');
    await tap('Mở Ví điểm');
    expect(balance('chờ duyệt'), pendingA + 150);
    expect(
      find.text('Shopee · Chờ duyệt\nMOCK-MATCHED-MULTI-LINE-$clickA'),
      findsNWidgets(2),
    );
    await back();
    await back();
    await tap('Đăng xuất');

    await signIn('Tài khoản B');
    await tap('Ví điểm');
    expect(find.textContaining(orderA), findsNothing);
    final pendingB = balance('chờ duyệt');
    final availableB = balance('khả dụng');
    await back();

    final clickB = await confirmClick(
      'https://www.lazada.vn/products/noti-tai-nghe-i2002.html',
    );
    final orderB = 'MOCK-MATCHED-$clickB';
    await tap('Mô phỏng đơn khớp');
    await tap('Mở Ví điểm');
    expect(balance('chờ duyệt'), pendingB + 80);
    expect(balance('khả dụng'), availableB);
    expect(find.textContaining('Lazada · Chờ duyệt\n$orderB'), findsOneWidget);
    expect(find.textContaining(orderA), findsNothing);

    await tap('Lazada · Chờ duyệt\n$orderB');
    await tap('Mô phỏng từ chối điểm');
    expect(balance('chờ duyệt'), pendingB);
    expect(balance('khả dụng'), availableB);
    final rejectedTile = find.ancestor(
      of: find.text('Lazada · Bị từ chối\n$orderB'),
      matching: find.byType(ExpansionTile),
    );
    expect(
      find.descendant(
        of: rejectedTile,
        matching: find.text('-80 điểm chờ duyệt'),
      ),
      findsOneWidget,
    );
    expect(find.text('$orderB\nSàn xác nhận đơn đã bị hủy.'), findsOneWidget);
    await back();
    await back();
    await tap('Đăng xuất');
  });
}
