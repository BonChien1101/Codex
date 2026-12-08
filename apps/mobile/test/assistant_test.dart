import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/assistant_api.dart';
import 'package:noti_mobile/assistant_screen.dart';
import 'package:noti_mobile/auth_session.dart';
import 'package:noti_mobile/sale_reminders.dart';

void main() {
  testWidgets(
    'Khách tải lại khi lỗi, hỏi deal nhận thẻ ưu đãi mở được và kiểm chứng thiếu dữ liệu',
    (tester) async {
      final fake = _FakeAssistantDio();
      addTearDown(fake.dio.close);
      final pushedRoutes = <String>[];

      await tester.pumpWidget(
        MaterialApp(
          home: AssistantScreen(api: AssistantApi(fake.dio)),
          onGenerateRoute: (settings) {
            final name = settings.name ?? '';
            pushedRoutes.add(name);
            if (name.startsWith('/assistant/guides/')) {
              final id = name.split('/').last;
              return MaterialPageRoute<void>(
                settings: settings,
                builder: (_) =>
                    AssistantGuideScreen(api: AssistantApi(fake.dio), guideId: id),
              );
            }
            return MaterialPageRoute<void>(
              settings: settings,
              builder: (_) => Scaffold(
                appBar: AppBar(title: Text('Đích: $name')),
                body: Text('Đã mở $name'),
              ),
            );
          },
        ),
      );

      await tester.pump(Duration.zero);
      expect(fake.requests.single.options.path, '/assistant/overview');
      fake.requests.last.fail(503);
      await tester.pumpAndSettle();
      expect(find.text('Không thể tải Trợ lý mua sắm.'), findsOneWidget);

      await _tap(tester, find.text('Thử lại'));
      expect(fake.requests, hasLength(2));
      fake.requests.last.respondOverview();
      await tester.pumpAndSettle();

      expect(find.text('Trợ lý mua sắm · Mock AI local'), findsOneWidget);
      expect(
        find.text(
          'Có deal bình giữ nhiệt hoặc mã giảm giá Shopee nào còn hạn không?',
        ),
        findsOneWidget,
      );

      // Tap preset deal question -> test retry on error first, then succeed
      await _tap(
        tester,
        find.text(
          'Có deal bình giữ nhiệt hoặc mã giảm giá Shopee nào còn hạn không?',
        ),
      );
      expect(fake.requests.last.options.path, '/assistant/ask');
      fake.requests.last.fail(500);
      await tester.pumpAndSettle();
      expect(find.text('Không thể gửi câu hỏi. Hãy thử lại.'), findsOneWidget);

      await _tap(tester, find.text('Thử lại'));
      expect(fake.requests.last.options.path, '/assistant/ask');
      fake.requests.last.respondDealAnswer();
      await tester.pumpAndSettle();

      expect(
        find.textContaining('Tìm thấy 1 ưu đãi còn hạn khớp yêu cầu'),
        findsOneWidget,
      );
      expect(find.text('Bình giữ nhiệt'), findsOneWidget);

      // Tap deal card -> navigates to /offers/thermos
      await _tap(tester, find.byKey(const Key('assistant-deal-thermos')));
      await tester.pumpAndSettle();
      expect(find.text('Đã mở /offers/thermos'), findsOneWidget);
      expect(pushedRoutes.last, '/offers/thermos');
      await tester.pageBack();
      await tester.pumpAndSettle();

      // Ask usage question -> opens guide source and navigates to target screen
      final input = find.byKey(const Key('assistant-question-input'));
      await tester.enterText(input, 'Làm sao dán link tích điểm?');
      await _tap(tester, find.byTooltip('Gửi câu hỏi'));
      expect(fake.requests.last.options.path, '/assistant/ask');
      fake.requests.last.respondUsageAnswer();
      await tester.pumpAndSettle();

      await _tap(
        tester,
        find.byKey(const Key('assistant-source-guide-earn-points')),
      );
      await tester.pump(Duration.zero);
      expect(fake.requests.last.options.path, '/assistant/guides/earn-points');
      fake.requests.last.respondGuideDetail();
      await tester.pumpAndSettle();

      expect(find.text('Dán link sàn và mua hàng tích điểm'), findsWidgets);
      expect(
        find.textContaining('1. Sao chép liên kết sản phẩm'),
        findsOneWidget,
      );
      await _tap(tester, find.text('Mở Dán link tích điểm'));
      await tester.pumpAndSettle();
      expect(find.text('Đã mở /purchase'), findsOneWidget);
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tester.pageBack();
      await tester.pumpAndSettle();

      // Missing data question + replay verification
      await tester.enterText(input, 'Có deal tủ lạnh Side by Side không?');
      await _tap(tester, find.byTooltip('Gửi câu hỏi'));
      fake.requests.last.respondInsufficientDataAnswer();
      await tester.pumpAndSettle();
      expect(find.text('Thiếu dữ liệu khớp trực tiếp'), findsOneWidget);

      await _tap(tester, find.byKey(const Key('assistant-replay-button')));
      expect(fake.requests.last.options.path, '/assistant/replay');
      fake.requests.last.respondReplay();
      await tester.pumpAndSettle();
      expect(
        find.textContaining('Đã chạy lại 6 câu hỏi mẫu: Kết quả xác định'),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'Xem trước đề xuất nhắc giờ sale, hủy/hết hạn/sai quyền không lưu thay đổi, xác nhận & phát lại không tạo lịch trùng',
    (tester) async {
      FlutterSecureStorage.setMockInitialValues({});
      final fake = _FakeAssistantDio();
      addTearDown(fake.dio.close);

      final session = AuthSession(fake.dio);
      addTearDown(session.dispose);
      await session.restore();

      final now = DateTime.utc(2026, 12, 9, 3);
      final reminders = SaleReminders(
        clock: () => now,
        onDelivered: (_) {},
        session: session,
      );
      addTearDown(reminders.dispose);
      await reminders.check();

      final pushedRoutes = <String>[];
      await tester.pumpWidget(
        MaterialApp(
          home: AssistantScreen(
            api: AssistantApi(fake.dio),
            session: session,
            reminders: reminders,
          ),
          onGenerateRoute: (settings) {
            final name = settings.name ?? '';
            pushedRoutes.add(name);
            return MaterialPageRoute<void>(
              settings: settings,
              builder: (_) => Scaffold(
                appBar: AppBar(title: Text('Đích: $name')),
                body: Text('Đã mở $name'),
              ),
            );
          },
        ),
      );

      await tester.pump(Duration.zero);
      fake.requests.last.respondOverviewWithActions();
      await tester.pumpAndSettle();

      // 1. Previewing proposal #1 as guest does NOT save any reminder; cancelling leaves 0 reminders
      await _tap(
        tester,
        find.byKey(
          const Key('assistant-action-preset-action-preset-thermos-noon'),
        ),
      );
      expect(fake.requests.last.options.path, '/assistant/ask');
      fake.requests.last.respondActionProposal(proposalId: 'prop-cancel-1');
      await tester.pumpAndSettle();

      expect(find.text('Chờ xác nhận · Chưa lưu thay đổi'), findsOneWidget);
      expect(reminders.items, isEmpty);

      // Guest attempting confirm before signing in does not send confirm or save reminder
      await _tap(
        tester,
        find.byKey(const Key('assistant-proposal-confirm-prop-cancel-1')),
      );
      await tester.pumpAndSettle();
      expect(
        find.textContaining('Hãy đăng nhập tài khoản thành viên'),
        findsOneWidget,
      );
      expect(reminders.items, isEmpty);

      await _tap(
        tester,
        find.byKey(const Key('assistant-proposal-cancel-prop-cancel-1')),
      );
      expect(
        fake.requests.last.options.path,
        '/assistant/actions/prop-cancel-1/cancel',
      );
      fake.requests.last.respondCancelledProposal(proposalId: 'prop-cancel-1');
      await tester.pumpAndSettle();
      expect(
        find.text('Đã hủy đề xuất · Không lưu thay đổi'),
        findsOneWidget,
      );
      expect(reminders.items, isEmpty);

      // 2. Sign in on AssistantScreen, preview proposal #2, expire session -> 0 reminders saved
      await _tap(tester, find.text('Đăng nhập thử'));
      await tester.pumpAndSettle();
      await _tap(tester, find.text('Tài khoản A'));
      fake.requests.last.respondSignIn('demo-a', 'Tài khoản A');
      await tester.pumpAndSettle();

      final input = find.byKey(const Key('assistant-question-input'));
      await tester.enterText(input, 'Nhắc tôi săn sale Bình giữ nhiệt lúc 12:00');
      await _tap(tester, find.byTooltip('Gửi câu hỏi'));
      fake.requests.last.respondActionProposal(proposalId: 'prop-expire-2');
      await tester.pumpAndSettle();
      expect(reminders.items, isEmpty);

      // Server rejects confirm with 409 expired -> card marks expired and saves 0 reminders
      await _tap(
        tester,
        find.byKey(const Key('assistant-proposal-confirm-prop-expire-2')),
      );
      expect(
        fake.requests.last.options.path,
        '/assistant/actions/prop-expire-2/confirm',
      );
      fake.requests.last.failWithMessage(
        409,
        'Phiên xác nhận đã hết hạn. Không có lịch nhắc nào được lưu.',
      );
      await tester.pumpAndSettle();
      expect(
        find.text('Hết phiên xác nhận · Không lưu thay đổi'),
        findsOneWidget,
      );
      expect(
        find.text('Phiên xác nhận đã hết hạn. Không có lịch nhắc nào được lưu.'),
        findsOneWidget,
      );
      expect(reminders.items, isEmpty);

      // 3. Preview proposal #3: permission failure (403) saves 0 reminders; valid confirm saves 1 reminder & replay does not duplicate
      await tester.enterText(
        input,
        'Nhắc giờ sale Bình giữ nhiệt sau 30 giây',
      );
      await _tap(tester, find.byTooltip('Gửi câu hỏi'));
      fake.requests.last.respondActionProposal(proposalId: 'prop-confirm-3');
      await tester.pumpAndSettle();

      await _tap(
        tester,
        find.byKey(const Key('assistant-proposal-confirm-prop-confirm-3')),
      );
      fake.requests.last.failWithMessage(
        403,
        'Phiên xác nhận này thuộc tài khoản khác, không thể thực thi.',
      );
      await tester.pumpAndSettle();
      expect(
        find.text('Phiên xác nhận này thuộc tài khoản khác, không thể thực thi.'),
        findsOneWidget,
      );
      expect(reminders.items, isEmpty);

      // Now confirm succeeds -> updates SaleReminders with real reminder ID
      await _tap(
        tester,
        find.byKey(const Key('assistant-proposal-confirm-prop-confirm-3')),
      );
      fake.requests.last.respondConfirmedProposal(
        proposalId: 'prop-confirm-3',
        reminderId: 'rem-confirmed-1',
        replayed: false,
      );
      await tester.pumpAndSettle();

      expect(find.text('Đã xác nhận · Đã lưu lịch nhắc'), findsOneWidget);
      expect(find.textContaining('rem-confirmed-1'), findsOneWidget);
      expect(reminders.items, hasLength(1));
      expect(reminders.items.single.id, 'rem-confirmed-1');
      expect(reminders.items.single.offerId, 'thermos');

      // Replay confirmation -> replayed=true, still only 1 reminder in SaleReminders
      await _tap(
        tester,
        find.byKey(const Key('assistant-proposal-replay-prop-confirm-3')),
      );
      expect(
        fake.requests.last.options.path,
        '/assistant/actions/prop-confirm-3/confirm',
      );
      fake.requests.last.respondConfirmedProposal(
        proposalId: 'prop-confirm-3',
        reminderId: 'rem-confirmed-1',
        replayed: true,
      );
      await tester.pumpAndSettle();

      expect(
        find.textContaining('Phát lại xác nhận: Giữ nguyên lịch nhắc đã lưu'),
        findsOneWidget,
      );
      expect(reminders.items, hasLength(1));

      // Navigate directly to Đồng hồ săn sale
      await _tap(
        tester,
        find.byKey(const Key('assistant-open-sale-clock-prop-confirm-3')),
      );
      await tester.pumpAndSettle();
      expect(pushedRoutes.last, '/sale-clock');
    },
  );
}

Future<void> _tap(WidgetTester tester, Finder target) async {
  await tester.ensureVisible(target);
  await tester.tap(target);
  await tester.pump();
  await tester.pump(Duration.zero);
}

class _FakeAssistantDio {
  final dio = Dio();
  final requests = <_PendingRequest>[];

  _FakeAssistantDio() {
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) =>
            requests.add(_PendingRequest(options, handler)),
      ),
    );
  }
}

class _PendingRequest {
  const _PendingRequest(this.options, this._handler);

  final RequestOptions options;
  final RequestInterceptorHandler _handler;

  void fail(int statusCode) => _handler.reject(
    DioException.badResponse(
      statusCode: statusCode,
      requestOptions: options,
      response: Response(requestOptions: options, statusCode: statusCode),
    ),
  );

  void respondOverview() => _handler.resolve(
    Response<Map<String, dynamic>>(
      requestOptions: options,
      statusCode: 200,
      data: {
        'provider': {
          'name': 'MockAiProvider',
          'model': 'noti-mock-qa-v1',
          'deterministic': true,
          'requiresAccount': false,
          'requiresApiKey': false,
        },
        'presetQuestions': [
          {
            'id': 'preset-active-deal',
            'categoryLabel': 'Hỏi deal còn hạn',
            'question':
                'Có deal bình giữ nhiệt hoặc mã giảm giá Shopee nào còn hạn không?',
            'description': 'Tra cứu ưu đãi Shopee.',
          },
        ],
        'guides': [
          {
            'id': 'earn-points',
            'title': 'Dán link sàn và mua hàng tích điểm',
            'category': 'Mua hàng & Tích điểm',
            'summary': 'Dán link hợp lệ để tạo lượt nhấp.',
            'route': '/assistant/guides/earn-points',
            'primaryAction': {
              'id': 'open-purchase',
              'label': 'Mở Dán link tích điểm',
              'description': 'Dán link sản phẩm.',
              'route': '/purchase',
            },
            'secondaryAction': {
              'id': 'open-wallet',
              'label': 'Mở Ví điểm',
              'description': 'Xem Ví điểm.',
              'route': '/points-wallet',
            },
          },
        ],
      },
    ),
  );

  void respondDealAnswer() => _handler.resolve(
    Response<Map<String, dynamic>>(
      requestOptions: options,
      statusCode: 200,
      data: {
        'question':
            'Có deal bình giữ nhiệt hoặc mã giảm giá Shopee nào còn hạn không?',
        'normalizedQuestion':
            'co deal binh giu nhiet hoac ma giam gia shopee nao con han khong',
        'intent': 'deal_lookup',
        'status': 'answered',
        'missingDataReason': 'none',
        'answer':
            'Tìm thấy 1 ưu đãi còn hạn khớp yêu cầu: Bình giữ nhiệt trên Shopee (159.000 ₫).',
        'sources': [
          {
            'id': 'thermos',
            'kind': 'offer',
            'title': 'Bình giữ nhiệt',
            'subtitle': 'Shopee · Nhà cửa · Còn hạn',
            'snippet': '159.000 ₫ — Bình inox 500 ml',
            'route': '/offers/thermos',
            'expired': false,
          },
        ],
        'deals': [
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
            'valueLabel': '159.000 ₫',
            'termsSummary': 'Áp dụng cho bình inox 500 ml.',
            'hasTerms': true,
            'expired': false,
            'route': '/offers/thermos',
          },
        ],
        'suggestedActions': [
          {
            'id': 'open-deals',
            'label': 'Mở Deal Feed',
            'description': 'Tìm và lọc deal.',
            'route': '/deals',
          },
        ],
        'provider': {
          'name': 'MockAiProvider',
          'model': 'noti-mock-qa-v1',
          'deterministic': true,
          'requiresAccount': false,
          'requiresApiKey': false,
        },
      },
    ),
  );

  void respondUsageAnswer() => _handler.resolve(
    Response<Map<String, dynamic>>(
      requestOptions: options,
      statusCode: 200,
      data: {
        'question': 'Làm sao dán link tích điểm?',
        'normalizedQuestion': 'lam sao dan link tich diem',
        'intent': 'usage_guide',
        'status': 'answered',
        'missingDataReason': 'none',
        'answer': 'Dán liên kết Shopee, Lazada hoặc TikTok Shop hợp lệ.',
        'sources': [
          {
            'id': 'earn-points',
            'kind': 'guide',
            'title': 'Dán link sàn và mua hàng tích điểm',
            'subtitle': 'Bài hướng dẫn · Mua hàng & Tích điểm',
            'snippet': 'Dán link hợp lệ để tạo lượt nhấp.',
            'route': '/assistant/guides/earn-points',
          },
        ],
        'deals': <Map<String, dynamic>>[],
        'suggestedActions': [
          {
            'id': 'open-purchase',
            'label': 'Mở Dán link tích điểm',
            'description': 'Dán link sản phẩm.',
            'route': '/purchase',
          },
        ],
        'provider': {
          'name': 'MockAiProvider',
          'model': 'noti-mock-qa-v1',
          'deterministic': true,
          'requiresAccount': false,
          'requiresApiKey': false,
        },
      },
    ),
  );

  void respondGuideDetail() => _handler.resolve(
    Response<Map<String, dynamic>>(
      requestOptions: options,
      statusCode: 200,
      data: {
        'id': 'earn-points',
        'title': 'Dán link sàn và mua hàng tích điểm',
        'category': 'Mua hàng & Tích điểm',
        'summary': 'Dán link hợp lệ để tạo lượt nhấp.',
        'steps': [
          'Sao chép liên kết sản phẩm từ Shopee, Lazada hoặc TikTok Shop.',
          'Mở màn Dán link và bấm Xem trước.',
        ],
        'notes': ['Đặt hàng trực tiếp trên sàn.'],
        'primaryAction': {
          'id': 'open-purchase',
          'label': 'Mở Dán link tích điểm',
          'description': 'Dán link sản phẩm.',
          'route': '/purchase',
        },
        'secondaryAction': {
          'id': 'open-wallet',
          'label': 'Mở Ví điểm',
          'description': 'Xem Ví điểm.',
          'route': '/points-wallet',
        },
      },
    ),
  );

  void respondInsufficientDataAnswer() => _handler.resolve(
    Response<Map<String, dynamic>>(
      requestOptions: options,
      statusCode: 200,
      data: {
        'question': 'Có deal tủ lạnh Side by Side không?',
        'normalizedQuestion': 'co deal tu lanh side by side khong',
        'intent': 'deal_lookup',
        'status': 'insufficient_data',
        'missingDataReason': 'no_matching_offers',
        'answer': 'Hiện chưa có dữ liệu ưu đãi khớp yêu cầu.',
        'sources': [
          {
            'id': 'find-deals',
            'kind': 'guide',
            'title': 'Tìm deal, mã giảm giá và bật thông báo săn sale',
            'subtitle': 'Bài hướng dẫn · Ưu đãi & Thông báo',
            'snippet': 'Duyệt Deal Feed theo sàn.',
            'route': '/assistant/guides/find-deals',
          },
        ],
        'deals': <Map<String, dynamic>>[],
        'suggestedActions': [
          {
            'id': 'open-deals',
            'label': 'Mở Deal Feed',
            'description': 'Tìm và lọc deal.',
            'route': '/deals',
          },
        ],
        'provider': {
          'name': 'MockAiProvider',
          'model': 'noti-mock-qa-v1',
          'deterministic': true,
          'requiresAccount': false,
          'requiresApiKey': false,
        },
      },
    ),
  );

  void respondReplay() => _handler.resolve(
    Response<Map<String, dynamic>>(
      requestOptions: options,
      statusCode: 200,
      data: {
        'deterministic': true,
        'totalQuestions': 6,
        'insufficientDataCount': 2,
      },
    ),
  );

  void failWithMessage(int statusCode, String message) => _handler.reject(
    DioException.badResponse(
      statusCode: statusCode,
      requestOptions: options,
      response: Response<Map<String, dynamic>>(
        requestOptions: options,
        statusCode: statusCode,
        data: {'statusCode': statusCode, 'message': message},
      ),
    ),
  );

  void respondSignIn(String cred, String displayName) => _handler.resolve(
    Response<Map<String, dynamic>>(
      requestOptions: options,
      statusCode: 201,
      data: {
        'token': 'token-$cred',
        'account': {
          'id': 'acc-$cred',
          'role': 'customer',
          'displayName': displayName,
          'savedItem': 'Đèn bàn',
          'themeMode': 'system',
          'deletionRequestedAt': null,
        },
      },
    ),
  );

  void respondOverviewWithActions() => _handler.resolve(
    Response<Map<String, dynamic>>(
      requestOptions: options,
      statusCode: 200,
      data: {
        'provider': {
          'name': 'MockAiProvider',
          'model': 'noti-mock-qa-v1',
          'deterministic': true,
          'requiresAccount': false,
          'requiresApiKey': false,
        },
        'presetQuestions': [
          {
            'id': 'preset-active-deal',
            'categoryLabel': 'Hỏi deal còn hạn',
            'question':
                'Có deal bình giữ nhiệt hoặc mã giảm giá Shopee nào còn hạn không?',
            'description': 'Tra cứu ưu đãi Shopee.',
          },
        ],
        'actionPresets': [
          {
            'id': 'action-preset-thermos-noon',
            'categoryLabel': 'Đề xuất nhắc khung 12:00',
            'question': 'Nhắc tôi săn sale Bình giữ nhiệt lúc 12:00',
            'description': 'Xem trước đề xuất nhắc khung sale 12:00.',
          },
        ],
        'guides': const <Map<String, dynamic>>[],
      },
    ),
  );

  Map<String, dynamic> _proposalJson({
    required String proposalId,
    required String status,
    Map<String, dynamic>? reminder,
  }) => {
    'id': proposalId,
    'kind': 'schedule_sale_reminder',
    'status': status,
    'offerId': 'thermos',
    'offerTitle': 'Bình giữ nhiệt',
    'marketplaceId': 'shopee',
    'marketplaceName': 'Shopee',
    'priceVnd': 159000,
    'valueLabel': '159.000 ₫',
    'triggerAt': '2026-12-09T05:00:00.000Z',
    'timeZone': 'Asia/Ho_Chi_Minh',
    'triggerLabel': '09/12/2026 · 12:00:00 (Asia/Ho_Chi_Minh)',
    'reasonLabel': 'Khung 12:00 theo múi giờ Asia/Ho_Chi_Minh',
    'requiresAccount': true,
    'boundToAccount': true,
    'createdAt': '2026-12-09T03:00:00.000Z',
    'expiresAt': '2026-12-09T03:05:00.000Z',
    'confirmedAt': status == 'confirmed' ? '2026-12-09T03:01:00.000Z' : null,
    'cancelledAt': status == 'cancelled' ? '2026-12-09T03:01:00.000Z' : null,
    'reminder': reminder,
  };

  void respondActionProposal({required String proposalId}) => _handler.resolve(
    Response<Map<String, dynamic>>(
      requestOptions: options,
      statusCode: 200,
      data: {
        'question': 'Nhắc tôi săn sale Bình giữ nhiệt lúc 12:00',
        'normalizedQuestion': 'nhac toi san sale binh giu nhiet luc 12 00',
        'intent': 'action_proposal',
        'status': 'action_proposed',
        'missingDataReason': 'none',
        'answer':
            'Đã chuẩn bị bản xem trước nhắc giờ sale cho Bình giữ nhiệt trên Shopee.',
        'sources': const <Map<String, dynamic>>[],
        'deals': const <Map<String, dynamic>>[],
        'suggestedActions': const <Map<String, dynamic>>[],
        'actionProposal': _proposalJson(
          proposalId: proposalId,
          status: 'pending',
        ),
        'provider': {
          'name': 'MockAiProvider',
          'model': 'noti-mock-qa-v1',
          'deterministic': true,
          'requiresAccount': false,
          'requiresApiKey': false,
        },
      },
    ),
  );

  void respondCancelledProposal({required String proposalId}) =>
      _handler.resolve(
        Response<Map<String, dynamic>>(
          requestOptions: options,
          statusCode: 200,
          data: {
            'outcome': 'cancelled',
            'replayed': false,
            'proposal': _proposalJson(
              proposalId: proposalId,
              status: 'cancelled',
            ),
          },
        ),
      );

  void respondConfirmedProposal({
    required String proposalId,
    required String reminderId,
    required bool replayed,
  }) {
    final reminder = {
      'id': reminderId,
      'offerId': 'thermos',
      'offerTitle': 'Bình giữ nhiệt',
      'marketplaceId': 'shopee',
      'marketplaceName': 'Shopee',
      'triggerAt': '2026-12-09T05:00:00.000Z',
      'timeZone': 'Asia/Ho_Chi_Minh',
      'source': 'assistant',
      'state': 'scheduled',
      'createdAt': '2026-12-09T03:01:00.000Z',
      'updatedAt': '2026-12-09T03:01:00.000Z',
    };
    _handler.resolve(
      Response<Map<String, dynamic>>(
        requestOptions: options,
        statusCode: 200,
        data: {
          'outcome': 'confirmed',
          'replayed': replayed,
          'proposal': _proposalJson(
            proposalId: proposalId,
            status: 'confirmed',
            reminder: reminder,
          ),
          'reminder': reminder,
        },
      ),
    );
  }
}

