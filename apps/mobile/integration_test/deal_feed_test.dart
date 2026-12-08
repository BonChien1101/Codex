import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'Duyệt Deal Feed với bộ lọc, phân trang và làm mới trên dữ liệu seed',
    (tester) async {
      Future<void> tap(Finder target) async {
        await tester.ensureVisible(target);
        await tester.tap(target);
        await tester.pumpAndSettle();
      }

      Future<void> tapText(String text) => tap(find.text(text));

      void expectDeals(List<String> titles) {
        final tiles = tester.widgetList<ListTile>(find.byType(ListTile));
        expect(tiles.map((tile) => (tile.title! as Text).data), titles);
      }

      const thermos = 'Bình giữ nhiệt';
      const earbuds = 'Tai nghe Bluetooth';
      const sunscreen = 'Kem chống nắng SPF 50';
      const tote = 'Túi tote canvas';

      await tester.pumpWidget(const NotiApp());
      await tester.pumpAndSettle();
      await tapText('Deal Feed');
      expectDeals([thermos, earbuds]);

      await tapText('Tải thêm');
      expectDeals([thermos, earbuds, sunscreen, tote]);
      expect(find.text('Tải thêm'), findsNothing);

      await tap(find.byTooltip('Làm mới'));
      expectDeals([thermos, earbuds]);
      expect(find.text('Tải thêm'), findsOneWidget);

      await tapText('Shopee');
      expectDeals([thermos, tote]);
      await tapText('Công nghệ');
      expectDeals([]);
      expect(find.text('Không có deal phù hợp.'), findsOneWidget);

      await tapText('Shopee');
      expectDeals([earbuds]);
      await tap(find.byTooltip('Làm mới'));
      expectDeals([earbuds]);
      expect(
        tester
            .widget<FilterChip>(find.widgetWithText(FilterChip, 'Công nghệ'))
            .selected,
        isTrue,
      );
      await tapText('Công nghệ');
      expectDeals([thermos, earbuds]);

      await tapText('Shopee');
      await tapText('Nhà cửa');
      expectDeals([thermos]);
      await tapText('Bỏ bộ lọc');
      expectDeals([thermos, earbuds]);

      await tapText(thermos);
      expect(find.text('Chi tiết ưu đãi'), findsOneWidget);
      expect(find.text('159.000 ₫'), findsOneWidget);
    },
  );

  testWidgets('Tìm tên deal và mã voucher theo sàn trên dữ liệu seed', (
    tester,
  ) async {
    Future<void> tap(Finder target) async {
      await tester.ensureVisible(target);
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    Future<void> search(String value) async {
      final field = find.byType(TextField);
      await tap(field);
      await tester.enterText(field, value);
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(field).controller!.text, value);
      await tap(find.byTooltip('Tìm kiếm'));
    }

    void expectOfferDetails(String id) {
      final heading = find.text('Chi tiết ưu đãi');
      expect(heading, findsOneWidget);
      expect(
        ModalRoute.of(tester.element(heading))?.settings.name,
        '/offers/$id',
      );
    }

    const thermos = 'Bình giữ nhiệt';
    const voucher = 'Giảm 20.000 ₫ đồ gia dụng';
    const empty = 'Không tìm thấy deal hoặc voucher phù hợp.';
    await tester.pumpWidget(const NotiApp());
    await tester.pumpAndSettle();
    await tap(find.text('Deal Feed'));

    await search('  BINH giu nhiet  ');
    expect(find.byType(ListTile), findsOneWidget);
    await tap(find.text(thermos));
    expectOfferDetails('thermos');
    expect(find.text('159.000 ₫'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();

    await search('noti');
    expect(find.text(voucher), findsOneWidget);
    expect(find.text('Giảm 30.000 ₫ thời trang'), findsNothing);
    await tap(find.text('Tải thêm'));
    expect(find.text('Giảm 30.000 ₫ thời trang'), findsOneWidget);
    expect(find.text('Tải thêm'), findsNothing);

    await search('noti20k');
    expect(find.byType(ListTile), findsOneWidget);
    final lazada = find.widgetWithText(FilterChip, 'Lazada');
    await tap(lazada);
    expect(tester.widget<FilterChip>(lazada).selected, isTrue);
    expect(find.text(empty), findsOneWidget);
    await tap(find.widgetWithText(FilterChip, 'Shopee'));
    expect(find.byType(ListTile), findsOneWidget);
    await tap(find.text(voucher));
    expectOfferDetails('home-20k');
    expect(find.text('NOTI20K'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();

    await tap(find.byTooltip('Xóa từ khóa'));
    expect(find.text(thermos), findsOneWidget);
    expect(find.text('Tai nghe Bluetooth'), findsNothing);
    await tap(find.text('Bỏ bộ lọc'));
    await search('deal mau da an');
    expect(find.text(empty), findsOneWidget);
    expect(find.byType(ListTile), findsNothing);
  });
}
