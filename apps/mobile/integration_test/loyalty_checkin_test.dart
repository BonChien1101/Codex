import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Điểm danh theo hạng thành viên và đối chiếu bút toán trong Ví điểm', (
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

    await tester.pumpWidget(const NotiApp());
    await tester.pumpAndSettle();

    // Guest opens Check-in & Membership, signs in as Account A (Bronze tier: +10 points).
    await tap('Điểm danh & hạng');
    expect(
      find.text('Đăng nhập để xem hạng thành viên và điểm danh nhận điểm.'),
      findsOneWidget,
    );
    await tap('Đăng nhập thử');
    await tap('Tài khoản A');

    expect(find.text('Hạng Đồng'), findsOneWidget);
    expect(find.text('Hạng Đồng · Đang áp dụng'), findsOneWidget);
    expect(find.textContaining('Múi giờ: Asia/Ho_Chi_Minh'), findsOneWidget);
    expect(find.text('Ngày 1 · +10 điểm'), findsOneWidget);

    await tap('Điểm danh hôm nay');
    expect(find.text('Đã nhận hôm nay'), findsOneWidget);
    expect(find.text('Tiến độ kỳ này: 1/7 ngày'), findsOneWidget);

    await tap('Mở Ví điểm');
    expect(find.text('10 điểm khả dụng'), findsOneWidget);
    expect(find.text('+10 điểm khả dụng'), findsOneWidget);
    expect(
      find.textContaining('10 điểm mốc ngày, hạng Đồng, thể lệ v1'),
      findsOneWidget,
    );
    await back();
    await back();
    await tap('Đăng xuất');

    // Account B earns +120 approved points -> reaches Silver tier (+5 check-in bonus -> +15 total).
    await tap('Đăng nhập thử');
    await tap('Tài khoản B');
    await tap('Dán link');
    await tester.enterText(
      find.byType(TextField),
      'https://shopee.vn/product/1001/2001',
    );
    await tap('Xem trước');
    await tap('Xác nhận');
    final clickLabel = tester
        .widget<SelectableText>(find.byType(SelectableText))
        .data!;
    final clickId = clickLabel.split(' ').last;
    final orderNumber = 'MOCK-MATCHED-$clickId';
    await tap('Mô phỏng đơn khớp');
    await tap('Mở Ví điểm');
    await tap('Shopee · Chờ duyệt\n$orderNumber');
    await tap('Mô phỏng duyệt điểm');

    await tap('Điểm danh & hạng');
    expect(find.text('Hạng Bạc'), findsOneWidget);
    expect(find.text('Hạng Bạc · Đang áp dụng'), findsOneWidget);
    expect(
      find.text('Điểm xét hạng: 120 điểm · Khả dụng: 120 điểm'),
      findsOneWidget,
    );
    expect(find.text('Ngày 1 · +15 điểm'), findsOneWidget);

    await tap('Điểm danh hôm nay');
    expect(find.text('Đã nhận hôm nay'), findsOneWidget);
    expect(
      find.text('Điểm xét hạng: 135 điểm · Khả dụng: 135 điểm'),
      findsOneWidget,
    );

    await back();
    expect(find.text('135 điểm khả dụng'), findsOneWidget);
    expect(find.text('+15 điểm khả dụng'), findsOneWidget);
    expect(
      find.textContaining('10 điểm mốc ngày + 5 điểm hạng Bạc, thể lệ v1'),
      findsOneWidget,
    );
  });
}

