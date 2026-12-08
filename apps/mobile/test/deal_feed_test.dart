import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/home_screen.dart';

void main() {
  testWidgets('Deal Feed thử lại trang đầu và trang tiếp theo khi lỗi', (
    tester,
  ) async {
    final api = _DealApi();
    await api.open(tester);

    expect(find.text('Đang tải Deal Feed…'), findsOneWidget);
    expect(api.requests.single.options.path, '/deals');
    api.requests.last.fail();
    await tester.pumpAndSettle();
    expect(find.text('Không thể tải Deal Feed.'), findsOneWidget);

    await _tap(tester, find.text('Thử lại'));
    expect(api.requests.last.options.queryParameters, isEmpty);
    api.requests.last.respond(['Bình giữ nhiệt'], nextCursor: 'thermos');
    await tester.pumpAndSettle();

    await _tap(tester, find.text('Tải thêm'));
    expect(api.requests.last.options.queryParameters, {'cursor': 'thermos'});
    expect(find.text('Đang tải thêm deal…'), findsOneWidget);
    api.requests.last.fail();
    await tester.pumpAndSettle();
    expect(find.text('Không thể tải thêm deal.'), findsOneWidget);
    expect(find.text('Bình giữ nhiệt'), findsOneWidget);

    await _tap(tester, find.text('Thử lại'));
    expect(api.requests.last.options.queryParameters, {'cursor': 'thermos'});
    api.requests.last.respond(['Tai nghe Bluetooth']);
    await tester.pumpAndSettle();
    expect(find.text('Bình giữ nhiệt'), findsOneWidget);
    expect(find.text('Tai nghe Bluetooth'), findsOneWidget);
    expect(find.text('Tải thêm'), findsNothing);
  });

  testWidgets('Bộ lọc mới bỏ qua trang cũ đang tải và giữ khi kéo làm mới', (
    tester,
  ) async {
    final api = _DealApi();
    await api.open(tester);
    api.requests.single.respond(['Bình giữ nhiệt'], nextCursor: 'thermos');
    await tester.pumpAndSettle();

    await _tap(tester, find.text('Tải thêm'));
    final oldPage = api.requests.last;
    await _tap(tester, find.text('Shopee'));
    expect(api.requests.last.options.queryParameters, {
      'marketplace': 'shopee',
    });
    await _tap(tester, find.text('Công nghệ'));
    expect(api.requests.last.options.queryParameters, {
      'marketplace': 'shopee',
      'category': 'tech',
    });
    api.requests.last.respond([]);
    api.requests[2].respond(['Bình giữ nhiệt']);
    oldPage.respond(['Tai nghe Bluetooth']);
    await tester.pumpAndSettle();

    expect(find.text('Không có deal phù hợp.'), findsOneWidget);
    expect(find.byType(ListTile), findsNothing);
    expect(find.text('Tải thêm'), findsNothing);

    final feedScroll = find.byWidgetPredicate(
      (widget) =>
          widget is Scrollable && widget.axisDirection == AxisDirection.down,
    );
    final scrollTop = tester.getTopLeft(feedScroll);
    await tester.dragFrom(
      scrollTop + const Offset(12, 20),
      const Offset(0, 400),
    );
    await tester.pump(const Duration(milliseconds: 16));
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pump(Duration.zero);
    expect(api.requests, hasLength(5));
    expect(api.requests.last.options.queryParameters, {
      'marketplace': 'shopee',
      'category': 'tech',
    });
    api.requests.last.respond([]);
    await tester.pumpAndSettle();
    expect(find.text('Không có deal phù hợp.'), findsOneWidget);
  });

  testWidgets('Tìm kiếm bỏ qua phản hồi cũ và giữ từ khóa khi phân trang', (
    tester,
  ) async {
    final api = _DealApi();
    await api.open(tester);
    api.requests.single.respond(['Bình giữ nhiệt']);
    await tester.pumpAndSettle();

    final searchField = find.byType(TextField);
    await tester.enterText(searchField, 'Bình');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await tester.pump(Duration.zero);
    expect(api.requests.last.options.queryParameters, {'q': 'Bình'});
    final olderSearch = api.requests.last;

    await tester.enterText(searchField, '  tai  ');
    await _tap(tester, find.byTooltip('Tìm kiếm'));
    expect(api.requests.last.options.queryParameters, {'q': 'tai'});
    api.requests.last.respond(['Tai nghe Bluetooth'], nextCursor: 'earbuds');
    olderSearch.respond(['Bình giữ nhiệt']);
    await tester.pumpAndSettle();
    expect(find.text('Tai nghe Bluetooth'), findsOneWidget);
    expect(find.text('Bình giữ nhiệt'), findsNothing);

    await _tap(tester, find.text('Tải thêm'));
    expect(api.requests.last.options.queryParameters, {
      'q': 'tai',
      'cursor': 'earbuds',
    });
    final olderPage = api.requests.last;

    await _tap(tester, find.byTooltip('Xóa từ khóa'));
    expect(api.requests.last.options.queryParameters, isEmpty);
    api.requests.last.respond(['Bình giữ nhiệt']);
    olderPage.respond(['Tai nghe Bluetooth']);
    await tester.pumpAndSettle();
    expect(find.text('Bình giữ nhiệt'), findsOneWidget);
    expect(find.text('Tai nghe Bluetooth'), findsNothing);
  });
}

Future<void> _tap(WidgetTester tester, Finder target) async {
  await tester.ensureVisible(target);
  await tester.tap(target);
  await tester.pump();
  await tester.pump(Duration.zero);
}

class _DealApi {
  final _api = Dio();
  final requests = <_DealRequest>[];

  Future<void> open(WidgetTester tester) async {
    addTearDown(_api.close);
    _api.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) =>
            requests.add(_DealRequest(options, handler)),
      ),
    );
    await tester.pumpWidget(
      MaterialApp(
        home: DealFeedScreen(api: _api, onOfferTap: (_) {}),
      ),
    );
    await tester.pump(Duration.zero);
  }
}

class _DealRequest {
  const _DealRequest(this.options, this._handler);

  final RequestOptions options;
  final RequestInterceptorHandler _handler;

  void fail() => _handler.reject(
    DioException.badResponse(
      statusCode: 503,
      requestOptions: options,
      response: Response(requestOptions: options, statusCode: 503),
    ),
  );

  void respond(List<String> titles, {String? nextCursor}) {
    _handler.resolve(
      Response<Map<String, dynamic>>(
        requestOptions: options,
        statusCode: 200,
        data: {
          'marketplaces': [
            {'id': 'shopee', 'name': 'Shopee'},
          ],
          'categories': [
            {'id': 'tech', 'name': 'Công nghệ'},
          ],
          'offers': [
            for (final title in titles)
              <String, dynamic>{
                'id': title,
                'kind': 'deal',
                'title': title,
                'description': title,
                'marketplaceId': 'shopee',
                'categoryId': 'tech',
                'priceVnd': 10000,
                'expiresAt': '2030-01-01T00:00:00Z',
                'expired': false,
              },
          ],
          'nextCursor': nextCursor,
        },
      ),
    );
  }
}
