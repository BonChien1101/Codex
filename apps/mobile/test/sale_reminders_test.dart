import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:noti_mobile/auth_session.dart';
import 'package:noti_mobile/sale_reminders.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  test('Chỉ nhắc một lần tại mốc đã sửa và bỏ qua lịch đã hủy', () async {
    final start = DateTime.utc(2026, 12, 2, 10);
    var now = start;
    final delivered = <SaleReminder>[];
    final reminders = SaleReminders(
      clock: () => now,
      onDelivered: delivered.add,
    );
    addTearDown(reminders.dispose);
    await reminders.check();

    final original = start.add(const Duration(minutes: 1));
    final edited = start.add(const Duration(minutes: 2));
    await reminders.save(
      offerId: 'thermos',
      title: 'Bình giữ nhiệt',
      at: original,
    );
    final id = reminders.items.single.id;
    await reminders.save(offerId: 'earbuds', title: 'Tai nghe', at: original);
    await reminders.cancel(
      reminders.items.singleWhere((item) => item.id != id).id,
    );
    await reminders.save(
      id: id,
      offerId: 'thermos',
      title: 'Bình giữ nhiệt',
      at: edited,
    );

    now = original;
    await reminders.check();
    expect(delivered, isEmpty);
    now = edited.subtract(const Duration(milliseconds: 1));
    await reminders.check();
    expect(delivered, isEmpty);
    now = edited;
    await reminders.check();
    await reminders.check();
    expect(delivered.single.offerId, 'thermos');
    expect(delivered.single.at, edited);
    expect(reminders.items.single.delivered, isTrue);
  });

  test(
    'Khôi phục cùng thời điểm khi mở lại với đồng hồ ở múi giờ khác',
    () async {
      final at = DateTime.parse('2026-12-02T20:00:00+07:00');
      var now = DateTime.parse('2026-12-02T19:59:00+07:00');
      final delivered = <SaleReminder>[];
      final original = SaleReminders(
        clock: () => now,
        onDelivered: delivered.add,
      );
      await original.check();
      await original.save(offerId: 'thermos', title: 'Bình giữ nhiệt', at: at);
      original.dispose();

      now = DateTime.parse('2026-12-02T07:59:59-05:00');
      final restored = SaleReminders(
        clock: () => now,
        onDelivered: delivered.add,
      );
      await restored.check();
      expect(
        restored.items.single.at.toIso8601String(),
        '2026-12-02T13:00:00.000Z',
      );
      expect(delivered, isEmpty);
      restored.dispose();

      now = DateTime.parse('2026-12-02T08:02:00-05:00');
      final reopened = SaleReminders(
        clock: () => now,
        onDelivered: delivered.add,
      );
      await reopened.check();
      expect(delivered.single.at, at);
      reopened.dispose();

      final reopenedAgain = SaleReminders(
        clock: () => now,
        onDelivered: delivered.add,
      );
      addTearDown(reopenedAgain.dispose);
      await reopenedAgain.check();
      expect(reopenedAgain.items.single.delivered, isTrue);
      expect(delivered, hasLength(1));
    },
  );

  test(
    'Đồng bộ lịch đã xác nhận không tạo lịch trùng khi phát lại và cách ly theo tài khoản',
    () async {
      final now = DateTime.utc(2026, 12, 9, 3);
      final triggerAt = DateTime.utc(2026, 12, 9, 5);
      final api = Dio(BaseOptions(baseUrl: 'http://127.0.0.1:3000'));
      addTearDown(api.close);

      api.interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) {
            if (options.path == '/auth/session' && options.method == 'POST') {
              final cred = (options.data as Map)['credential'] as String;
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 201,
                  data: {
                    'token': 'token-$cred',
                    'account': {
                      'id': 'acc-$cred',
                      'role': 'customer',
                      'displayName': cred == 'demo-a'
                          ? 'Tài khoản A'
                          : 'Tài khoản B',
                      'savedItem': 'Đèn bàn',
                      'themeMode': 'system',
                      'deletionRequestedAt': null,
                    },
                  },
                ),
              );
              return;
            }
            if (options.path == '/auth/session' && options.method == 'DELETE') {
              handler.resolve(
                Response<void>(requestOptions: options, statusCode: 204),
              );
              return;
            }
            if (options.path == '/account/sale-reminders' &&
                options.method == 'POST') {
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'replayed': false,
                    'reminder': {
                      'id': 'rem-thermos-1',
                      'offerId': 'thermos',
                      'offerTitle': 'Bình giữ nhiệt',
                      'marketplaceId': 'shopee',
                      'marketplaceName': 'Shopee',
                      'triggerAt': triggerAt.toIso8601String(),
                      'timeZone': 'Asia/Ho_Chi_Minh',
                      'source': 'ui',
                      'state': 'scheduled',
                      'createdAt': now.toIso8601String(),
                      'updatedAt': now.toIso8601String(),
                    },
                  },
                ),
              );
              return;
            }
            handler.reject(DioException(requestOptions: options));
          },
        ),
      );

      final session = AuthSession(api);
      addTearDown(session.dispose);
      await session.restore();
      await session.signIn('demo-a');

      final reminders = SaleReminders(
        clock: () => now,
        onDelivered: (_) {},
        session: session,
      );
      addTearDown(reminders.dispose);
      await reminders.check();

      final saved = await reminders.scheduleThroughUiFlow(
        api: api,
        session: session,
        offerId: 'thermos',
        title: 'Bình giữ nhiệt',
        at: triggerAt,
      );
      expect(saved.id, 'rem-thermos-1');
      expect(reminders.items, hasLength(1));

      // Replaying upsertScheduled with same ID or same active slot does not duplicate
      await reminders.upsertScheduled(
        SaleReminder(
          id: 'rem-thermos-1',
          offerId: 'thermos',
          title: 'Bình giữ nhiệt',
          at: triggerAt,
        ),
      );
      await reminders.upsertScheduled(
        SaleReminder(
          id: 'rem-thermos-dup',
          offerId: 'thermos',
          title: 'Bình giữ nhiệt',
          at: triggerAt,
        ),
      );
      expect(reminders.items, hasLength(1));
      expect(reminders.items.single.id, 'rem-thermos-1');

      // Switching to Account B isolates reminders
      await session.signOut();
      await session.signIn('demo-b');
      await reminders.check();
      expect(reminders.items, isEmpty);

      // Switching back to Account A restores Account A's reminder
      await session.signOut();
      await session.signIn('demo-a');
      await reminders.check();
      expect(reminders.items, hasLength(1));
      expect(reminders.items.single.id, 'rem-thermos-1');
    },
  );
}
