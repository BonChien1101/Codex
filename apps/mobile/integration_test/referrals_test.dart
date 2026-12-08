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
    'Giới thiệu bạn bè kiểm chứng tạo/nhập Mã giới thiệu, tự giới thiệu, quá hạn, đơn không đạt điều kiện và cộng Phần thưởng giới thiệu đúng bên một lần',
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
      final memberBApi = await signInApi('demo-b');
      final memberCApi = await signInApi('demo-c');
      final supportApi = await signInApi('demo-support');

      addTearDown(() async {
        await api.post<void>(
          '/loyalty/mock-clock',
          data: {'at': null},
          options: supportApi,
        );
        await api.post<void>(
          '/loyalty/referrals/mock-rule',
          data: {'reset': true},
          options: supportApi,
        );
      });

      await api.post<void>(
        '/loyalty/referrals/mock-rule',
        data: {'reset': true},
        options: supportApi,
      );
      await api.post<void>(
        '/loyalty/mock-clock',
        data: {'at': '2026-12-05T08:00:00Z'},
        options: supportApi,
      );

      final walletAStart = await api.get<Map<String, dynamic>>(
        '/account/points-wallet',
        options: memberAApi,
      );
      final initialAvailableA =
          walletAStart.data!['balances']['available'] as int;

      final walletBStart = await api.get<Map<String, dynamic>>(
        '/account/points-wallet',
        options: memberBApi,
      );
      final initialAvailableB =
          walletBStart.data!['balances']['available'] as int;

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
          i < 15 &&
              find.text('Đăng xuất').evaluate().isEmpty &&
              find.text('Đang duyệt với tư cách khách').evaluate().isEmpty;
          i++
        ) {
          await back();
        }
      }

      await tester.pumpWidget(const NotiApp());
      await tester.pumpAndSettle();

      // 1. Mở Giới thiệu bạn bè từ Trang chủ (khách) -> Đăng nhập Tài khoản A -> Tạo mã giới thiệu
      await tap(find.text('Giới thiệu bạn bè'));
      await waitFor(
        find.text(
          'Đăng nhập để tạo hoặc nhập mã giới thiệu và nhận điểm thưởng.',
        ),
      );
      await tap(find.text('Đăng nhập thử'));
      await tap(find.text('Tài khoản A'));

      await waitFor(find.text('Giới thiệu bạn bè Noti · Thể lệ v1'));
      final customCodeA =
          'MOIA-${const Uuid().v4().substring(0, 5).toUpperCase()}';
      await fill(
        find.byKey(const ValueKey('referral-create-code-input')),
        customCodeA,
      );
      await tap(find.text('Tạo mã giới thiệu'));
      await waitFor(find.text('Mã của bạn: $customCodeA'));

      // 2. Trên giao diện Tài khoản A: kiểm tra ca TỰ GIỚI THIỆU và ca MÃ QUÁ HẠN (NOTI-HET-HAN)
      final applyInputA = find.byKey(const ValueKey('referral-apply-code-input'));
      await fill(applyInputA, customCodeA);
      await tap(find.text('Áp dụng mã giới thiệu'));
      await waitFor(
        find.text('Không thể nhập mã giới thiệu của chính bạn.'),
      );

      await fill(applyInputA, 'NOTI-HET-HAN');
      await tap(find.text('Áp dụng mã giới thiệu'));
      await waitFor(find.text('Mã giới thiệu này đã hết hạn áp dụng.'));

      // 3. Chuyển sang Tài khoản B -> Nhập mã hợp lệ của Tài khoản A (khóa thể lệ v1: +50 cho A, +30 cho B)
      await back();
      await tap(find.text('Đăng xuất'));
      await tap(find.text('Đăng nhập thử'));
      await tap(find.text('Tài khoản B'));
      await tap(find.text('Giới thiệu bạn bè'));
      await waitFor(find.text('Giới thiệu bạn bè Noti · Thể lệ v1'));

      final applyInputB = find.byKey(const ValueKey('referral-apply-code-input'));
      await fill(applyInputB, customCodeA);
      await tap(find.text('Áp dụng mã giới thiệu'));
      await waitFor(
        find.text('Người giới thiệu: Tài khoản A · Thể lệ v1 (đã khóa)'),
      );
      expect(find.text('Tiến độ: 0/1 · Đang chờ đơn hợp lệ'), findsOneWidget);

      // 4. Phát hành thể lệ v2 (completionHours = 1 giờ, chỉ thưởng người giới thiệu +65 điểm)
      //    Tài khoản C nhập mã của A dưới v2 rồi để quá hạn!
      await api.post<void>(
        '/loyalty/referrals/mock-rule',
        data: {
          'title': 'Giới thiệu bạn bè v2',
          'timeZone': 'Asia/Ho_Chi_Minh',
          'targetOrders': 1,
          'minOrderPoints': 80,
          'completionHours': 1,
          'inviterRewardPoints': 65,
          'inviteeRewardPoints': 0,
        },
        options: supportApi,
      );
      await api.post<void>(
        '/loyalty/referrals/apply',
        data: {'code': customCodeA},
        options: memberCApi,
      );
      // Dời đồng hồ sang 09:30Z -> Lượt của C (hạn 09:00Z) quá hạn, nhưng lượt của B (v1, hạn 7 ngày) vẫn còn hiệu lực!
      await api.post<void>(
        '/loyalty/mock-clock',
        data: {'at': '2026-12-05T09:30:00Z'},
        options: supportApi,
      );

      // 5. Trên giao diện Tài khoản B:
      // 5a) Tạo đơn Lazada (80 điểm < 100 điểm của thể lệ v1 đã khóa) -> Đơn KHÔNG đạt điều kiện!
      await tap(find.text('Tạo đơn mua mẫu'));
      await fill(
        find.byType(TextField),
        'https://www.lazada.vn/products/noti-tai-nghe-i2002.html',
      );
      await tap(find.text('Xem trước'));
      await tap(find.text('Xác nhận'));
      final lazadaClickId = tester
          .widget<SelectableText>(find.byType(SelectableText))
          .data!
          .split(' ')
          .last;
      final lazadaOrderNumber = 'MOCK-MATCHED-$lazadaClickId';
      await tap(find.text('Mô phỏng đơn khớp'));
      await tap(find.text('Mở Ví điểm'));
      await tap(find.text('Lazada · Chờ duyệt\n$lazadaOrderNumber'));
      await tap(find.text('Mô phỏng duyệt điểm'));

      await tap(find.text('Giới thiệu bạn bè'));
      await waitFor(find.text('Tiến độ: 0/1 · Đang chờ đơn hợp lệ'));
      expect(find.textContaining('80/100 điểm duyệt'), findsOneWidget);

      // 5b) Tạo đơn Shopee (120 điểm >= 100 điểm) -> Hoàn thành Lượt giới thiệu v1!
      await tap(find.text('Tạo đơn mua mẫu'));
      await fill(
        find.byType(TextField),
        'https://shopee.vn/product/1001/2001',
      );
      await tap(find.text('Xem trước'));
      await tap(find.text('Xác nhận'));
      final shopeeClickId = tester
          .widget<SelectableText>(find.byType(SelectableText))
          .data!
          .split(' ')
          .last;
      final shopeeOrderNumber = 'MOCK-MATCHED-$shopeeClickId';
      await tap(find.text('Mô phỏng đơn khớp'));
      await tap(find.text('Mở Ví điểm'));
      await tap(find.text('Shopee · Chờ duyệt\n$shopeeOrderNumber'));
      await tap(find.text('Mô phỏng duyệt điểm'));

      // Tài khoản B nhận: 80 (Lazada) + 120 (Shopee) + 30 (Phần thưởng giới thiệu v1) = +230 điểm
      final expectedTotalB = initialAvailableB + 80 + 120 + 30;
      await waitFor(find.text('$expectedTotalB điểm khả dụng'));
      expect(find.text('+30 điểm khả dụng'), findsWidgets);
      expect(
        find.textContaining('Nhập mã $customCodeA'),
        findsOneWidget,
      );

      // Chạm bút toán giới thiệu trong Ví điểm -> mở lại màn Giới thiệu bạn bè
      await tap(find.textContaining('Nhập mã $customCodeA'));
      await waitFor(
        find.text('Tiến độ: 1/1 · Đã nhận thưởng (+30 điểm khả dụng)'),
      );

      // 6. Chuyển về Tài khoản A để kiểm tra:
      // - Lượt của B: Đã nhận thưởng (+50 điểm khả dụng)
      // - Lượt của C: Đã hết hạn (0 điểm)
      // - Ví điểm của A tăng đúng +50 điểm khả dụng một lần duy nhất!
      await backToHome();
      await tap(find.text('Đăng xuất'));
      await tap(find.text('Đăng nhập thử'));
      await tap(find.text('Tài khoản A'));
      await tap(find.text('Giới thiệu bạn bè'));

      await waitFor(
        find.text('Tiến độ: 1/1 · Đã nhận thưởng (+50 điểm khả dụng)'),
      );
      await waitFor(find.text('Tiến độ: 0/1 · Đã hết hạn'));
      expect(
        find.text('Điểm thưởng đã nhận từ giới thiệu: +50 điểm khả dụng'),
        findsOneWidget,
      );

      await tap(find.text('Mở Ví điểm'));
      final expectedTotalA = initialAvailableA + 50;
      await waitFor(find.text('$expectedTotalA điểm khả dụng'));
      expect(
        find.textContaining('Người giới thiệu ($customCodeA)'),
        findsOneWidget,
      );
    },
  );
}

