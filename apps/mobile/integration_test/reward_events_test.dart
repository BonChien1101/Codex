import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart'
    show Scaffold, ScaffoldMessenger, Text;
import 'package:noti_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'Chơi thử Sự kiện có thưởng với Thể lệ mẫu được duyệt, tái lập ca thành công, phát lại, hết lượt, hết kỳ, chặn Túi Thần Tài chờ đối chiếu và đối chiếu Ví điểm không ghi trùng',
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
      final supportApi = await signInApi('demo-support');

      addTearDown(() async {
        await api.post<void>(
          '/loyalty/mock-clock',
          data: {'at': null},
          options: supportApi,
        );
        await api.post<void>(
          '/loyalty/reward-events/mock-event',
          data: {'reset': true},
          options: supportApi,
        );
      });

      await api.post<void>(
        '/loyalty/reward-events/mock-event',
        data: {'reset': true},
        options: supportApi,
      );
      await api.post<void>(
        '/loyalty/mock-clock',
        data: {'at': '2026-12-12T08:00:00Z'},
        options: supportApi,
      );

      final walletBefore = await api.get<Map<String, dynamic>>(
        '/account/points-wallet',
        options: memberAApi,
      );
      final initialAvailableA =
          walletBefore.data!['balances']['available'] as int;
      final initialEventEntriesA = (walletBefore.data!['entries'] as List)
          .cast<Map<String, dynamic>>()
          .where((item) => item['rewardEventPlayId'] != null)
          .length;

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

      await tester.pumpWidget(const NotiApp());
      await tester.pumpAndSettle();

      // 1) Guest opens Reward Events from HomeScreen and signs in as Account A
      await tap(find.text('Sự kiện có thưởng'));
      await waitFor(
        find.text(
          'Đăng nhập để xem thể lệ mẫu, lượt chơi và tham gia sự kiện có thưởng.',
        ),
      );
      await tap(find.text('Đăng nhập thử'));
      await tap(find.text('Tài khoản A'));

      await waitFor(find.text('Thể lệ mẫu được duyệt cho bản thử'));
      await waitFor(
        find.text('Ngày chiến dịch: 12/12/2026 · Múi giờ: Asia/Ho_Chi_Minh'),
      );
      await waitFor(find.textContaining('Lượt khả dụng hôm nay: 2/2 lượt'));

      // 2) Success case (+15 points)
      await tap(find.text('Thưởng 15 điểm khả dụng (+15 điểm)'));
      await tap(find.text('Chơi thử nhận thưởng'));
      await waitFor(
        find.textContaining(
          'Thưởng 15 điểm khả dụng · +15 điểm khả dụng đã ghi vào Ví điểm.',
        ),
      );
      await waitFor(find.textContaining('Lượt khả dụng hôm nay: 1/2 lượt'));

      // 3) Replay case (idempotent: no extra turn consumed, no duplicate ledger entry)
      await tap(find.text('Phát lại lượt vừa chơi'));
      await waitFor(
        find.textContaining('không trừ thêm lượt và không ghi trùng điểm thưởng'),
      );
      await waitFor(find.textContaining('Lượt khả dụng hôm nay: 1/2 lượt'));

      // 4) Second turn with 0-point outcome -> exhausts 2/2 turns
      await tap(find.text('Chúc may mắn lần sau (0 điểm)'));
      await tap(find.text('Chơi thử nhận thưởng'));
      await waitFor(find.textContaining('Chúc may mắn lần sau · 0 điểm thưởng'));
      await waitFor(find.textContaining('Lượt khả dụng hôm nay: 0/2 lượt'));

      // 5) Out-of-turns case
      await tap(find.text('Thử chơi khi hết lượt'));
      await waitFor(
        find.textContaining('Bạn đã dùng hết 2/2 lượt chơi của ngày 2026-12-12'),
      );

      // 6) Period-ended case (seeded ended event)
      await tap(find.text('Lắc hộp quà cuối tuần mẫu (Đã hết kỳ)'));
      await tap(find.text('Thử chơi sự kiện hết kỳ'));
      await waitFor(find.textContaining('đã kết thúc kỳ tham gia'));

      // 7) Túi Thần Tài pending mechanism check
      await tap(find.text('Túi Thần Tài (Chờ đối chiếu)'));
      await waitFor(
        find.text('Chờ đối chiếu cơ chế trước khi dùng thể lệ thật'),
      );
      await tap(find.text('Kiểm tra trạng thái Túi Thần Tài'));
      await waitFor(
        find.textContaining(
          'Túi Thần Tài cần đối chiếu trước khi dùng thể lệ thật',
        ),
      );

      // 8) Points Wallet verification: balance increased by exactly +15 (not duplicated)
      await tap(find.text('Mở Ví điểm'));
      await waitFor(find.text('${initialAvailableA + 15} điểm khả dụng'));
      await waitFor(
        find.textContaining('Sự kiện có thưởng SKCT-'),
      );

      final walletAfter = await api.get<Map<String, dynamic>>(
        '/account/points-wallet',
        options: memberAApi,
      );
      final finalEventEntriesA = (walletAfter.data!['entries'] as List)
          .cast<Map<String, dynamic>>()
          .where((item) => item['rewardEventPlayId'] != null)
          .length;
      expect(finalEventEntriesA, initialEventEntriesA + 1);

      // Tap the reward event ledger entry to navigate back to RewardEventsScreen
      await tap(find.textContaining('Sự kiện có thưởng SKCT-'));
      await waitFor(find.text('Chọn sự kiện & mini-game'));
    },
  );
}

