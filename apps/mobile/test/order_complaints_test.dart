import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/auth_session.dart';
import 'package:noti_mobile/complaints_screen.dart';

void main() {
  testWidgets('Làm mới hồ sơ hiển thị thêm mốc Đang kiểm tra', (tester) async {
    FlutterSecureStorage.setMockInitialValues({'noti.sessionToken': 'demo'});
    final api = Dio();
    final session = AuthSession(api);
    addTearDown(api.close);
    addTearDown(session.dispose);
    var readCount = 0;
    api.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          expect(options.headers['Authorization'], 'Bearer demo');
          if (options.path == '/auth/session') {
            handler.resolve(
              Response<Map<String, dynamic>>(
                requestOptions: options,
                statusCode: 200,
                data: {
                  'account': {
                    'displayName': 'Tài khoản A',
                    'savedItem': 'Đèn bàn',
                    'themeMode': 'system',
                  },
                },
              ),
            );
            return;
          }
          expect(options.path, '/order-complaints/case-id');
          readCount++;
          handler.resolve(
            Response<Map<String, dynamic>>(
              requestOptions: options,
              statusCode: 200,
              data: {
                'code': 'KN-1',
                'marketplaceName': 'Shopee',
                'orderNumber': 'DEMO-01',
                'orderedOn': '2026-11-20',
                'matched': false,
                'history': [
                  {'status': 'submitted', 'at': '2026-11-25T00:00:00Z'},
                  if (readCount > 1)
                    {'status': 'under_review', 'at': '2026-11-25T01:00:00Z'},
                ],
                'evidence': [],
              },
            ),
          );
        },
      ),
    );

    await tester.runAsync(session.restore);
    expect(session.status, SessionStatus.ready);
    expect(session.account, isNotNull);
    await tester.pumpWidget(
      MaterialApp(
        home: ComplaintsScreen(api: api, session: session, caseId: 'case-id'),
      ),
    );
    await tester.pump(Duration.zero);
    await tester.pumpAndSettle();
    expect(readCount, 1);
    expect(find.text('Mã hồ sơ KN-1'), findsOneWidget);
    expect(find.text('Đã gửi'), findsOneWidget);
    expect(find.text('Đang kiểm tra'), findsNothing);

    await tester.tap(find.byTooltip('Làm mới khiếu nại'));
    await tester.pump(Duration.zero);
    await tester.pumpAndSettle();
    expect(readCount, 2);
    expect(find.text('Đã gửi'), findsOneWidget);
    expect(find.text('Đang kiểm tra'), findsOneWidget);
  });
}
