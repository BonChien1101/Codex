import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/home_screen.dart';

void main() {
  testWidgets('Tải, lỗi, thử lại và tải lại danh sách ưu đãi rỗng', (
    tester,
  ) async {
    final api = Dio();
    addTearDown(api.close);
    final requests = <(RequestOptions, RequestInterceptorHandler)>[];
    api.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) => requests.add((options, handler)),
      ),
    );

    void respondWithEmptyCatalog() {
      final (options, handler) = requests.last;
      handler.resolve(
        Response<Map<String, dynamic>>(
          requestOptions: options,
          statusCode: 200,
          data: {'marketplaces': [], 'categories': [], 'offers': []},
        ),
      );
    }

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: HomeOffers(api: api, onOfferTap: (_) {}),
        ),
      ),
    );
    expect(find.text('Đang tải ưu đãi…'), findsOneWidget);

    await tester.pump(Duration.zero);
    final (firstRequest, firstHandler) = requests.single;
    expect(firstRequest.path, '/home');
    firstHandler.reject(
      DioException.badResponse(
        statusCode: 503,
        requestOptions: firstRequest,
        response: Response(requestOptions: firstRequest, statusCode: 503),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Không thể tải ưu đãi.'), findsOneWidget);

    await tester.tap(find.text('Thử lại'));
    await tester.pump();
    await tester.pump(Duration.zero);
    expect(find.text('Đang tải ưu đãi…'), findsOneWidget);
    expect(requests, hasLength(2));

    respondWithEmptyCatalog();
    await tester.pumpAndSettle();
    expect(find.text('Chưa có deal hoặc voucher.'), findsOneWidget);

    await tester.tap(find.text('Tải lại'));
    await tester.pump();
    await tester.pump(Duration.zero);
    expect(requests, hasLength(3));
    expect(find.text('Đang tải ưu đãi…'), findsOneWidget);

    respondWithEmptyCatalog();
    await tester.pumpAndSettle();
    expect(find.text('Chưa có deal hoặc voucher.'), findsOneWidget);
  });
}
