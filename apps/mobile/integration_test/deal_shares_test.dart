import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart'
    show Scaffold, ScaffoldMessenger, SelectableText, Text, TextField, ValueKey;
import 'package:noti_mobile/main.dart';
import 'package:uuid/uuid.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'Chia sẻ deal có thưởng và Bảng vàng kiểm chứng tách lượt mở link khỏi đơn đủ điều kiện, bật/tắt chiến dịch, đơn tính một lần và xếp hạng khớp kết quả đối soát',
    (tester) async {
      final api = Dio(
        BaseOptions(
          baseUrl: const String.fromEnvironment(
            'API_BASE_URL',
            defaultValue: 'http://127.0.0.1:3000',
          ),
        ),
      );
      addTearDown(api.close);

      Future<Options> signInApi(String credential) async {
        final response = await api.post<Map<String, dynamic>>(
          '/auth/session',
          data: {'credential': credential},
        );
        return Options(
          headers: {'Authorization': 'Bearer ${response.data!['token']}'},
        );
      }

      final memberAApi = await signInApi('demo-a');
      final memberCApi = await signInApi('demo-c');
      final supportApi = await signInApi('demo-support');

      addTearDown(() async {
        await api.post<void>(
          '/loyalty/mock-clock',
          data: {'at': null},
          options: supportApi,
        );
        await api.post<void>(
          '/loyalty/deal-shares/mock-campaign',
          data: {'reset': true},
          options: supportApi,
        );
      });

      await api.post<void>(
        '/loyalty/deal-shares/mock-campaign',
        data: {'reset': true},
        options: supportApi,
      );
      await api.post<void>(
        '/loyalty/mock-clock',
        data: {'at': '2026-12-06T08:00:00Z'},
        options: supportApi,
      );

      final walletAStart = await api.get<Map<String, dynamic>>(
        '/account/points-wallet',
        options: memberAApi,
      );
      final initialAvailableA =
          walletAStart.data!['balances']['available'] as int;

      Future<void> waitFor(Finder finder) async {
        for (
          var attempt = 0;
          attempt < 80 && finder.evaluate().isEmpty;
          attempt++
        ) {
          await tester.pump(const Duration(milliseconds: 100));
        }
        expect(
          finder,
          findsWidgets,
          reason: tester
              .widgetList<Text>(find.byType(Text))
              .map((text) => text.data)
              .join('\n'),
        );
      }

      Future<void> clearBanners() async {
        final scaffolds = find.byType(Scaffold);
        if (scaffolds.evaluate().isNotEmpty) {
          ScaffoldMessenger.maybeOf(
            tester.element(scaffolds.first),
          )?.clearSnackBars();
          await tester.pumpAndSettle();
        }
      }

      Future<void> tap(Finder finder) async {
        await waitFor(finder);
        await clearBanners();
        final target = finder.first;
        await tester.ensureVisible(target);
        await tester.pumpAndSettle();
        await tester.tap(target);
        await tester.pumpAndSettle();
      }

      Future<void> fill(Finder finder, String value) async {
        await waitFor(finder);
        await clearBanners();
        final target = finder.first;
        await tester.ensureVisible(target);
        await tester.pumpAndSettle();
        await tester.tap(target);
        await tester.pumpAndSettle();
        await tester.enterText(target, value);
        await tester.pumpAndSettle();
        expect(tester.widget<TextField>(target).controller!.text, value);
      }

      Future<void> back() async {
        await tester.pageBack();
        await tester.pumpAndSettle();
      }

      Future<void> backToHome() async {
        for (
          var i = 0;
          i < 15 && find.text('Deal Feed').evaluate().isEmpty;
          i++
        ) {
          await back();
        }
      }

      await tester.pumpWidget(const NotiApp());
      await tester.pumpAndSettle();

      // 1. Từ Trang chủ (khách) -> Mở chi tiết Bình giữ nhiệt -> Chia sẻ nhận thưởng -> Đăng nhập Tài khoản A
      await tap(find.text('Bình giữ nhiệt'));
      await tap(find.text('Chia sẻ nhận thưởng'));
      await waitFor(
        find.textContaining('Đăng nhập để tạo hoặc mở liên kết chia sẻ deal'),
      );
      await tap(find.text('Đăng nhập thử'));
      await tap(find.text('Tài khoản A'));

      await waitFor(find.text('Bảng vàng chia sẻ deal Đợt 1 · Thể lệ v1'));
      expect(find.text('Trạng thái chiến dịch: Đang bật'), findsOneWidget);

      // 2. Kiểm tra dữ liệu mẫu chiến dịch Đang tắt (Chiến dịch chia sẻ Flash Sale mẫu)
      await tap(
        find.byKey(
          const ValueKey('deal-share-campaign-bang-vang-dot-mau-tat'),
        ),
      );
      await waitFor(find.text('Trạng thái chiến dịch: Đang tắt'));
      await tap(find.byKey(const ValueKey('deal-share-create-button')));
      await waitFor(
        find.textContaining('Chiến dịch chia sẻ deal này hiện đang tắt'),
      );

      await fill(
        find.byKey(const ValueKey('deal-share-open-input')),
        'SHARE-TAT-MAU',
      );
      await tap(find.byKey(const ValueKey('deal-share-open-button')));
      await waitFor(
        find.textContaining('hiện đang tắt nên không ghi nhận lượt mở'),
      );

      // 3. Quay về chiến dịch Đang bật -> Tài khoản A tạo link chia sẻ Bình giữ nhiệt & kiểm tra tự mở link
      await tap(
        find.byKey(const ValueKey('deal-share-campaign-bang-vang-dot-1')),
      );
      await waitFor(find.text('Trạng thái chiến dịch: Đang bật'));
      final codeA =
          'DEALA-${const Uuid().v4().substring(0, 5).toUpperCase()}';
      await fill(
        find.byKey(const ValueKey('deal-share-create-code-input')),
        codeA,
      );
      await tap(find.byKey(const ValueKey('deal-share-create-button')));
      await waitFor(find.text('Mã chia sẻ: $codeA'));

      await fill(
        find.byKey(const ValueKey('deal-share-open-input')),
        'http://127.0.0.1:8080/#/share/$codeA',
      );
      await tap(find.byKey(const ValueKey('deal-share-open-button')));
      await waitFor(
        find.text('Không tính thưởng khi bạn tự mở liên kết chia sẻ của chính mình.'),
      );

      // 4. Đăng nhập Tài khoản B -> Tạo link chia sẻ Tai nghe Bluetooth (Lazada 80 điểm < 100 điểm)
      await backToHome();
      await tap(find.text('Đăng xuất'));
      await tap(find.text('Đăng nhập thử'));
      await tap(find.text('Tài khoản B'));
      await tap(find.text('Chia sẻ deal & Bảng vàng'));
      await waitFor(find.text('Bảng vàng chia sẻ deal Đợt 1 · Thể lệ v1'));

      final codeB =
          'DEALB-${const Uuid().v4().substring(0, 5).toUpperCase()}';
      await tap(find.byKey(const ValueKey('deal-share-offer-earbuds')));
      await fill(
        find.byKey(const ValueKey('deal-share-create-code-input')),
        codeB,
      );
      await tap(find.byKey(const ValueKey('deal-share-create-button')));
      await waitFor(find.text('Mã chia sẻ: $codeB'));

      // Tài khoản C mở link của B 2 lần và đặt đơn Lazada 80 điểm (< 100 điểm -> chưa đủ điều kiện)
      final openC1 = await api.post<Map<String, dynamic>>(
        '/loyalty/deal-shares/open',
        data: {'codeOrUrl': 'http://127.0.0.1:8080/#/share/$codeB'},
        options: memberCApi,
      );
      await api.post<Map<String, dynamic>>(
        '/loyalty/deal-shares/open',
        data: {'codeOrUrl': codeB},
        options: memberCApi,
      );
      final openCId = (openC1.data!['open'] as Map<String, dynamic>)['id'] as String;
      final previewC = await api.post<Map<String, dynamic>>(
        '/affiliate/preview',
        data: {'offerId': 'earbuds'},
      );
      final clickC = await api.post<Map<String, dynamic>>(
        '/affiliate/clicks',
        data: {
          'offerId': 'earbuds',
          'requestId': previewC.data!['requestId'],
          'expectedProductUrl': previewC.data!['productUrl'],
          'shareOpenId': openCId,
        },
        options: memberCApi,
      );
      final orderC = await api.post<Map<String, dynamic>>(
        '/affiliate/clicks/${clickC.data!['id']}/mock-orders',
        data: {'scenario': 'matched'},
        options: memberCApi,
      );
      final walletC = await api.get<Map<String, dynamic>>(
        '/account/points-wallet',
        options: memberCApi,
      );
      final lineC = (walletC.data!['orders'] as List<dynamic>)
          .cast<Map<String, dynamic>>()
          .firstWhere((o) => o['orderNumber'] == orderC.data!['orderNumber']);
      await api.post<void>(
        '/affiliate/orders/${lineC['id']}/mock-settlement',
        data: {'scenario': 'approved'},
        options: memberCApi,
      );

      // 5. Kiểm tra tạm tắt chiến dịch bằng vai trò support rồi bật lại
      await api.post<void>(
        '/loyalty/deal-shares/mock-campaign',
        data: {'campaignKey': 'bang-vang-dot-1', 'enabled': false},
        options: supportApi,
      );
      await fill(
        find.byKey(const ValueKey('deal-share-open-input')),
        'http://127.0.0.1:8080/#/share/$codeA',
      );
      await tap(find.byKey(const ValueKey('deal-share-open-button')));
      await waitFor(
        find.textContaining('hiện đang tắt nên không ghi nhận lượt mở'),
      );

      await api.post<void>(
        '/loyalty/deal-shares/mock-campaign',
        data: {'campaignKey': 'bang-vang-dot-1', 'enabled': true},
        options: supportApi,
      );

      // 6. Tài khoản B mở link của Tài khoản A -> kiểm tra lượt mở tách khỏi đơn đủ điều kiện (1 mở, 0 đơn)
      await fill(
        find.byKey(const ValueKey('deal-share-open-input')),
        'http://127.0.0.1:8080/#/share/$codeA',
      );
      await tap(find.byKey(const ValueKey('deal-share-open-button')));
      await waitFor(
        find.textContaining('Người chia sẻ: Tài khoản A · Mã $codeA'),
      );

      // Trước khi B mua đơn, cả A và B đều 0 đơn đủ điều kiện dù B có 2 lượt mở và A có 1 lượt mở
      expect(
        find.text('Đơn đủ điều kiện: 0 · Điểm thưởng: +0 điểm khả dụng'),
        findsWidgets,
      );

      // 7. Tài khoản B bấm Mua deal qua link chia sẻ -> Mô phỏng đơn khớp hai dòng -> Duyệt cả 2 dòng (chỉ tính 1 đơn!)
      await tap(find.text('Mua deal qua link chia sẻ'));
      await waitFor(find.text('Đang mua qua liên kết chia sẻ deal'));
      await tap(find.text('Xác nhận'));
      final clickId = tester
          .widget<SelectableText>(find.byType(SelectableText))
          .data!
          .split(' ')
          .last;
      final multiOrderNumber = 'MOCK-MATCHED-MULTI-LINE-$clickId';
      await tap(find.text('Mô phỏng đơn khớp hai dòng'));
      await tap(find.text('Mở Ví điểm'));

      // Duyệt dòng 1 (Bình giữ nhiệt · 120 điểm)
      await tap(find.text('Bình giữ nhiệt'));
      await tap(find.text('Mô phỏng duyệt điểm'));
      await waitFor(
        find.text('Shopee · Đã duyệt điểm\n$multiOrderNumber'),
      );
      // Duyệt tiếp dòng 2 (Phụ kiện mẫu · 30 điểm) cùng mã đơn -> vẫn chỉ tính 1 đơn!
      await tap(find.text('Phụ kiện mẫu'));
      await tap(find.text('Mô phỏng duyệt điểm'));

      // 8. Chuyển về Tài khoản A để kiểm tra Bảng vàng (Hạng #1 · 1 đơn đủ điều kiện · +40 điểm) và Ví điểm
      await backToHome();
      await tap(find.text('Đăng xuất'));
      await tap(find.text('Đăng nhập thử'));
      await tap(find.text('Tài khoản A'));
      await tap(find.text('Chia sẻ deal & Bảng vàng'));

      await waitFor(find.text('Hạng #1 · Tài khoản A (Bạn)'));
      expect(
        find.text('Đơn đủ điều kiện: 1 · Điểm thưởng: +40 điểm khả dụng'),
        findsOneWidget,
      );
      expect(find.text('Hạng #2 · Tài khoản B'), findsOneWidget);

      await tap(find.text('Mở Ví điểm'));
      final expectedAvailableA = initialAvailableA + 40;
      await waitFor(find.text('$expectedAvailableA điểm khả dụng'));
      expect(find.textContaining('Chia sẻ deal CSDL-'), findsOneWidget);

      await tap(find.textContaining('Chia sẻ deal CSDL-'));
      await waitFor(find.text('Hạng #1 · Tài khoản A (Bạn)'));
    },
  );
}

