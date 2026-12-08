import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/auth_session.dart';
import 'package:noti_mobile/daily_missions_screen.dart';
import 'package:noti_mobile/home_catalog.dart';
import 'package:noti_mobile/notification_inbox_screen.dart';
import 'package:noti_mobile/notifications_api.dart';

void main() {
  testWidgets(
    'Nhiệm vụ hằng ngày giữ nguyên phiên bản thể lệ v1 cho lượt đã bắt đầu và áp dụng thể lệ v2 cho lượt mới',
    (tester) async {
      FlutterSecureStorage.setMockInitialValues({
        'noti.sessionToken': 'demo-token-a',
      });
      final api = Dio(BaseOptions(baseUrl: 'http://127.0.0.1:3000'));
      final session = AuthSession(api);
      addTearDown(api.close);
      addTearDown(session.dispose);

      api.interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) {
            if (options.path == '/auth/session') {
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'account': {
                      'displayName': 'Tài khoản A',
                      'savedItem': 'Tai nghe',
                      'themeMode': 'system',
                    },
                  },
                ),
              );
              return;
            }
            if (options.path == '/loyalty/missions' && options.method == 'GET') {
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'campaign': {
                      'key': 'daily-missions',
                      'ruleId': '0195f000-0000-7000-8000-000000000092',
                      'ruleVersion': 2,
                      'title': 'Nhiệm vụ hằng ngày Khung Sale Đợt 2',
                      'timeZone': 'Asia/Ho_Chi_Minh',
                      'today': '2026-12-09',
                      'periodKey': '2026-W50',
                      'expired': false,
                    },
                    'availablePoints': 120,
                    'missions': [
                      {
                        'missionKey': 'deal-explorer',
                        'participationId': '0195f000-0000-7000-8000-000000000701',
                        'missionDate': '2026-12-09',
                        'title': 'Khám phá 2 deal còn hạn',
                        'description':
                            'Mở xem chi tiết 2 deal khác nhau còn hiệu lực trong ngày chiến dịch.',
                        'eventKind': 'deal_view',
                        'targetCount': 2,
                        'minOrderPoints': 0,
                        'rewardPoints': 20,
                        'progressCount': 1,
                        'remainingCount': 1,
                        'state': 'in_progress',
                        'ruleVersion': 1,
                        'ruleLocked': true,
                        'recordedEvents': ['Bình giữ nhiệt'],
                        'verificationHint': 'Đã ghi nhận 1/2 mục tiêu.',
                      },
                      {
                        'missionKey': 'qualifying-order',
                        'participationId': null,
                        'missionDate': '2026-12-09',
                        'title': 'Đơn mua từ 150 điểm (Đợt 2)',
                        'description':
                            'Có 1 đơn mua khớp lượt nhấp được sàn đối soát duyệt từ 150 điểm trở lên.',
                        'eventKind': 'qualifying_order',
                        'targetCount': 1,
                        'minOrderPoints': 150,
                        'rewardPoints': 60,
                        'progressCount': 0,
                        'remainingCount': 1,
                        'state': 'not_started',
                        'ruleVersion': 2,
                        'ruleLocked': false,
                        'recordedEvents': <String>[],
                        'verificationHint':
                            'Bấm Tham gia nhiệm vụ trước khi thực hiện để khóa thể lệ và ghi nhận tiến độ.',
                      },
                    ],
                    'history': const <Map<String, dynamic>>[],
                  },
                ),
              );
              return;
            }
            handler.reject(
              DioException.badResponse(
                statusCode: 404,
                requestOptions: options,
                response: Response(requestOptions: options, statusCode: 404),
              ),
            );
          },
        ),
      );

      await tester.runAsync(session.restore);
      await tester.pumpWidget(
        MaterialApp(
          home: DailyMissionsScreen(api: api, session: session),
        ),
      );
      await tester.pumpAndSettle();

      expect(
        find.text('Nhiệm vụ hằng ngày Khung Sale Đợt 2 · Thể lệ v2'),
        findsOneWidget,
      );
      expect(
        find.text('+20 điểm khả dụng · Giữ thể lệ v1 đã bắt đầu'),
        findsOneWidget,
      );
      expect(
        find.text('+60 điểm khả dụng · Thể lệ v2'),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'Hộp thông báo phản ánh cấu hình gửi thông báo quản trị (phiên bản cấu hình push, tiền tố tiêu đề và lý do chặn từ Mock Push Provider)',
    (tester) async {
      FlutterSecureStorage.setMockInitialValues({
        'noti.sessionToken': 'demo-token-a',
      });
      final api = Dio(BaseOptions(baseUrl: 'http://127.0.0.1:3000'));
      final session = AuthSession(api);
      final notificationsApi = NotificationsApi(api, session);
      addTearDown(api.close);
      addTearDown(session.dispose);

      var suppressionReason = 'dispatch_disabled';

      api.interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) {
            if (options.path == '/auth/session') {
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'account': {
                      'displayName': 'Tài khoản A',
                      'savedItem': 'Tai nghe',
                      'themeMode': 'system',
                    },
                  },
                ),
              );
              return;
            }
            if (options.path == '/home') {
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'marketplaces': [
                      {'id': 'shopee', 'name': 'Shopee'},
                    ],
                    'categories': [
                      {'id': 'home', 'name': 'Nhà cửa'},
                    ],
                    'offers': [
                      {
                        'id': 'thermos',
                        'kind': 'deal',
                        'title': 'Bình giữ nhiệt',
                        'description': 'Bình inox 500 ml',
                        'marketplaceId': 'shopee',
                        'marketplaceName': 'Shopee',
                        'categoryId': 'home',
                        'categoryName': 'Nhà cửa',
                        'priceVnd': 159000,
                        'voucherCode': null,
                        'expiresAt': '2027-06-01T10:00:00Z',
                        'expired': false,
                      },
                    ],
                  },
                ),
              );
              return;
            }
            if (options.path == '/account/notifications' &&
                options.method == 'GET') {
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'notifications': [
                      {
                        'id': '0195f000-0000-4000-8000-000000000811',
                        'dealId': 'thermos',
                        'title': '[Canh sale] Bình giữ nhiệt',
                        'categoryName': 'Nhà cửa',
                        'priority': true,
                        'configVersion': 2,
                        'occurredAt': '2026-12-09T03:00:00Z',
                        'readAt': null,
                      },
                    ],
                  },
                ),
              );
              return;
            }
            if (options.path == '/account/notifications/mock-events' &&
                options.method == 'POST') {
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'outcome': 'published',
                    'delivery': null,
                    'suppressionReason': suppressionReason,
                  },
                ),
              );
              return;
            }
            handler.reject(
              DioException.badResponse(
                statusCode: 404,
                requestOptions: options,
                response: Response(requestOptions: options, statusCode: 404),
              ),
            );
          },
        ),
      );

      await tester.runAsync(session.restore);
      await tester.pumpWidget(
        MaterialApp(
          home: NotificationInboxScreen(api: notificationsApi, catalogApi: api),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('[Canh sale] Bình giữ nhiệt'), findsOneWidget);
      expect(find.textContaining('Cấu hình push v2'), findsOneWidget);

      await tester.tap(find.text('Mô phỏng thông báo'));
      await tester.pumpAndSettle();
      await tester.tap(find.byType(DropdownButton<HomeOffer>));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(DropdownMenuItem<HomeOffer>, 'Bình giữ nhiệt'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Phát sự kiện mới'));
      await tester.pumpAndSettle();

      expect(
        find.text('Cấu hình quản trị đang tạm tắt gửi thông báo Deal Feed.'),
        findsOneWidget,
      );

      suppressionReason = 'non_priority_filtered';
      await tester.tap(find.text('Phát sự kiện mới'));
      await tester.pumpAndSettle();
      expect(
        find.text(
          'Cấu hình quản trị hiện chỉ cho phép phát thông báo deal nổi bật.',
        ),
        findsOneWidget,
      );
    },
  );
}

