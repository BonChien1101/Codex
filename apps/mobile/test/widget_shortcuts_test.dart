import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/affiliate_purchase_screen.dart';
import 'package:noti_mobile/auth_session.dart';
import 'package:noti_mobile/main.dart';
import 'package:noti_mobile/widget_marketplace_screen.dart';

Future<void> openWidgetUrl(WidgetTester tester, String url) async {
  await tester.binding.defaultBinaryMessenger.handlePlatformMessage(
    SystemChannels.navigation.name,
    const JSONMethodCodec().encodeMethodCall(
      MethodCall('pushRouteInformation', {'location': url}),
    ),
    (_) {},
  );
  await tester.pumpAndSettle();
}

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets(
    'Android reads cold and warm widget links after building the navigator',
    (tester) async {
      const channel = MethodChannel('noti/widget_shortcuts');
      final messenger = tester.binding.defaultBinaryMessenger;
      String? pending = 'noti://widget/create-link';
      messenger.setMockMethodCallHandler(channel, (call) async {
        expect(call.method, 'takeWidgetUrl');
        final current = pending;
        pending = null;
        return current;
      });
      addTearDown(() => messenger.setMockMethodCallHandler(channel, null));

      await tester.pumpWidget(const NotiApp());
      await tester.pumpAndSettle();
      expect(find.text('Tạo lượt mua giả lập'), findsOneWidget);

      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.text('Noti'), findsOneWidget);

      pending = 'noti://widget/marketplace';
      await messenger.handlePlatformMessage(
        channel.name,
        const StandardMethodCodec().encodeMethodCall(
          const MethodCall('widgetUrlAvailable'),
        ),
        (_) {},
      );
      await tester.pumpAndSettle();
      expect(find.text('Đăng nhập để mở Shopee mô phỏng.'), findsOneWidget);
    },
  );

  testWidgets(
    'iOS cold widget links open over Home and reject untrusted cold URLs',
    (tester) async {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      try {
        tester.platformDispatcher.defaultRouteNameTestValue =
            'noti://widget/create-link';
        addTearDown(tester.platformDispatcher.clearDefaultRouteNameTestValue);

        await tester.pumpWidget(const NotiApp());
        await tester.pumpAndSettle();
        expect(find.text('Tạo lượt mua giả lập'), findsOneWidget);

        await tester.pageBack();
        await tester.pumpAndSettle();
        expect(find.text('Noti'), findsOneWidget);

        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pumpAndSettle();

        tester.platformDispatcher.defaultRouteNameTestValue =
            'noti://widget/marketplace?target=https://example.com';
        await tester.pumpWidget(const NotiApp());
        await tester.pumpAndSettle();
        expect(find.text('Noti'), findsOneWidget);
        expect(find.text('Mở sàn mẫu'), findsNothing);

        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pumpAndSettle();

        tester.platformDispatcher.defaultRouteNameTestValue =
            'noti://widget/marketplace';
        await tester.pumpWidget(const NotiApp());
        await tester.pumpAndSettle();
        expect(find.text('Đăng nhập để mở Shopee mô phỏng.'), findsOneWidget);
      } finally {
        debugDefaultTargetPlatformOverride = null;
      }
    },
  );

  testWidgets(
    'widget marketplace survives canceling sign-in and rejects other URLs',
    (tester) async {
      await tester.pumpWidget(const NotiApp());
      await tester.pumpAndSettle();

      await openWidgetUrl(tester, 'noti://other/create-link');
      await openWidgetUrl(
        tester,
        'noti://widget/marketplace?target=https://example.com',
      );
      expect(find.text('Noti'), findsOneWidget);

      await openWidgetUrl(tester, 'noti://widget/marketplace');
      expect(find.text('Đăng nhập để mở Shopee mô phỏng.'), findsOneWidget);
      expect(find.text('Mở Shopee mô phỏng'), findsNothing);

      await tester.tap(find.text('Đăng nhập thử'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Hủy'));
      await tester.pumpAndSettle();
      expect(find.text('Đăng nhập để mở Shopee mô phỏng.'), findsOneWidget);

      await openWidgetUrl(tester, 'noti://widget/create-link');
      expect(find.text('Tạo lượt mua giả lập'), findsOneWidget);
    },
  );

  testWidgets('sign-in resumes the requested marketplace once and allows retry', (
    tester,
  ) async {
    final destination = Uri.parse(
      'http://127.0.0.1:3000/affiliate/mock-marketplace',
    );
    final launches = <String>[];
    var shouldSucceed = false;
    final messenger = tester.binding.defaultBinaryMessenger;
    const launcher = MethodChannel('plugins.flutter.io/url_launcher');
    messenger.setMockMethodCallHandler(launcher, (call) async {
      expect(call.method, 'launch');
      launches.add(call.arguments['url'] as String);
      return shouldSucceed;
    });
    addTearDown(() => messenger.setMockMethodCallHandler(launcher, null));

    final api = Dio(BaseOptions(baseUrl: destination.origin));
    api.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          expect(options.path, '/auth/session');
          expect(options.data, {'credential': 'demo-a'});
          handler.resolve(
            Response(
              requestOptions: options,
              data: {
                'token': 'demo-token',
                'account': {
                  'displayName': 'Tài khoản A',
                  'savedItem': 'Đèn bàn',
                  'themeMode': 'system',
                },
              },
            ),
          );
        },
      ),
    );
    final session = AuthSession(api);
    addTearDown(session.dispose);
    addTearDown(api.close);
    await session.restore();

    await tester.pumpWidget(
      MaterialApp(
        home: WidgetMarketplaceScreen(
          session: session,
          destination: destination,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(launches, isEmpty);

    await tester.tap(find.text('Đăng nhập thử'));
    await tester.pumpAndSettle();
    expect(launches, isEmpty);
    await tester.tap(find.text('Tài khoản A'));
    await tester.pumpAndSettle();
    expect(find.text('Mở Shopee mô phỏng'), findsOneWidget);
    expect(find.text('Không thể mở sàn mẫu. Hãy thử lại.'), findsOneWidget);
    expect(launches, [destination.toString()]);

    shouldSucceed = true;
    await tester.tap(find.text('Mở Shopee mô phỏng'));
    await tester.pumpAndSettle();
    expect(find.text('Không thể mở sàn mẫu. Hãy thử lại.'), findsNothing);
    expect(launches, [destination.toString(), destination.toString()]);
  });

  testWidgets(
    'restoring an existing session opens the mock marketplace without prompting sign-in',
    (tester) async {
      FlutterSecureStorage.setMockInitialValues({
        'noti.sessionToken': 'saved-token',
      });
      final destination = Uri.parse(
        'http://127.0.0.1:3000/affiliate/mock-marketplace',
      );
      final launches = <String>[];
      final messenger = tester.binding.defaultBinaryMessenger;
      const launcher = MethodChannel('plugins.flutter.io/url_launcher');
      messenger.setMockMethodCallHandler(launcher, (call) async {
        launches.add(call.arguments['url'] as String);
        return true;
      });
      addTearDown(() => messenger.setMockMethodCallHandler(launcher, null));

      final api = Dio(BaseOptions(baseUrl: destination.origin));
      api.interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) {
            expect(options.path, '/auth/session');
            expect(options.headers['Authorization'], 'Bearer saved-token');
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
          },
        ),
      );
      final session = AuthSession(api);
      addTearDown(session.dispose);
      addTearDown(api.close);

      await tester.pumpWidget(
        MaterialApp(
          home: WidgetMarketplaceScreen(
            session: session,
            destination: destination,
          ),
        ),
      );
      await tester.pump();
      expect(find.text('Đang khôi phục phiên…'), findsOneWidget);
      expect(find.text('Đăng nhập để mở Shopee mô phỏng.'), findsNothing);
      expect(launches, isEmpty);

      await tester.runAsync(session.restore);
      await tester.pumpAndSettle();
      expect(find.text('Mở Shopee mô phỏng'), findsOneWidget);
      expect(launches, [destination.toString()]);
    },
  );

  testWidgets(
    'create-link shortcut preserves pasted URL and preview across sign-in',
    (tester) async {
      const productUrl = 'https://shopee.vn/product/1001/2001';
      const requestId = '11111111-1111-4111-8111-111111111111';
      const clickId = '22222222-2222-4222-8222-222222222222';
      final api = Dio(BaseOptions(baseUrl: 'http://127.0.0.1:3000'));
      api.interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) {
            if (options.path == '/affiliate/preview') {
              expect(options.data, {'url': productUrl});
              handler.resolve(
                Response(
                  requestOptions: options,
                  data: {
                    'marketplaceName': 'Shopee',
                    'productUrl': productUrl,
                    'offerTitle': null,
                    'requestId': requestId,
                  },
                ),
              );
              return;
            }
            if (options.path == '/auth/session') {
              expect(options.data, {'credential': 'demo-a'});
              handler.resolve(
                Response(
                  requestOptions: options,
                  data: {
                    'token': 'demo-token',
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
            if (options.path == '/affiliate/clicks') {
              expect(options.headers['Authorization'], 'Bearer demo-token');
              expect(options.data, {
                'url': productUrl,
                'requestId': requestId,
                'expectedProductUrl': productUrl,
              });
              handler.resolve(
                Response(
                  requestOptions: options,
                  data: {
                    'id': clickId,
                    'marketplaceName': 'Shopee',
                    'mockPath': '/affiliate/mock/$clickId',
                    'webPath': '/affiliate/web/$clickId',
                  },
                ),
              );
              return;
            }
            handler.reject(
              DioException(
                requestOptions: options,
                error: 'Unexpected request: ${options.path}',
              ),
            );
          },
        ),
      );
      final session = AuthSession(api);
      addTearDown(session.dispose);
      addTearDown(api.close);
      await session.restore();

      await tester.pumpWidget(
        MaterialApp(
          home: AffiliatePurchaseScreen(api: api, session: session),
        ),
      );
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField), productUrl);
      await tester.tap(find.text('Xem trước'));
      await tester.pumpAndSettle();

      expect(find.text('Sàn Shopee'), findsOneWidget);
      expect(find.text('Đăng nhập để xác nhận lượt nhấp.'), findsOneWidget);

      await tester.tap(find.text('Đăng nhập thử'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Tài khoản A'));
      await tester.pumpAndSettle();

      expect(find.text('Sàn Shopee'), findsOneWidget);
      expect(
        tester.widget<TextField>(find.byType(TextField)).controller?.text,
        productUrl,
      );
      expect(find.text('Xác nhận'), findsOneWidget);

      await tester.tap(find.text('Xác nhận'));
      await tester.pumpAndSettle();
      expect(find.text('Đã tạo lượt nhấp'), findsOneWidget);
      expect(find.text('Mã lượt nhấp $clickId'), findsOneWidget);
    },
  );
}
