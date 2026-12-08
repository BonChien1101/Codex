import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/main.dart';
import 'package:uuid/uuid.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'Nhân sự hỗ trợ tra cứu đơn và khiếu nại, đối soát sự kiện mock, phản hồi và duyệt bù điểm đồng bộ sang app chủ hồ sơ với một bút toán duy nhất',
    (tester) async {
      const baseUrl = String.fromEnvironment(
        'API_BASE_URL',
        defaultValue: 'http://127.0.0.1:3000',
      );
      final rawApi = Dio(BaseOptions(baseUrl: baseUrl));
      addTearDown(() => rawApi.close(force: true));

      final rawBytes = await rootBundle.load('assets/offers/thermos.jpg');
      final sampleImage = rawBytes.buffer.asUint8List(
        rawBytes.offsetInBytes,
        rawBytes.lengthInBytes,
      );
      final originalPicker = FilePickerPlatform.instance;
      FilePickerPlatform.instance = _DemoPicker(sampleImage);
      addTearDown(() => FilePickerPlatform.instance = originalPicker);

      Future<String> signInToken(String credential) async {
        final res = await rawApi.post<Map<String, dynamic>>(
          '/auth/session',
          data: {'credential': credential},
        );
        return res.data!['token'] as String;
      }

      final customerToken = await signInToken('demo-a');
      final editorToken = await signInToken('demo-editor');
      final supportToken = await signInToken('demo-support');

      final supportOptions = Options(
        headers: {'Authorization': 'Bearer $supportToken'},
      );
      final customerOptions = Options(
        headers: {'Authorization': 'Bearer $customerToken'},
        validateStatus: (_) => true,
      );
      final editorOptions = Options(
        headers: {'Authorization': 'Bearer $editorToken'},
        validateStatus: (_) => true,
      );

      // 1) Verify both regular customer AND deal editor are rejected (403) on /admin/reconciliation
      for (final unauthorized in [customerOptions, editorOptions]) {
        final ordersCheck = await rawApi.get<Map<String, dynamic>>(
          '/admin/reconciliation/orders',
          options: unauthorized,
        );
        expect(ordersCheck.statusCode, 403);
        final complaintsCheck = await rawApi.get<Map<String, dynamic>>(
          '/admin/reconciliation/complaints',
          options: unauthorized,
        );
        expect(complaintsCheck.statusCode, 403);
      }

      addTearDown(() async {
        await rawApi.post<Map<String, dynamic>>(
          '/admin/reconciliation/mock-reset',
          data: {'reset': true},
          options: supportOptions,
        );
      });

      Future<void> waitFor(Finder finder) async {
        for (
          var attempt = 0;
          attempt < 60 && finder.evaluate().isEmpty;
          attempt++
        ) {
          await tester.pump(const Duration(milliseconds: 100));
        }
        expect(
          finder,
          findsOneWidget,
          reason: tester
              .widgetList<Text>(find.byType(Text))
              .map((t) => t.data)
              .join('\n'),
        );
      }

      Future<void> tap(Finder target) async {
        await waitFor(target);
        await tester.ensureVisible(target);
        await tester.tap(target);
        await tester.pumpAndSettle();
      }

      Future<void> back() async {
        await tester.pageBack();
        await tester.pumpAndSettle();
      }

      int readBalance(String suffix) {
        final pattern = RegExp('^\\d+ điểm $suffix\$');
        final label = find.byWidgetPredicate(
          (widget) => widget is Text && pattern.hasMatch(widget.data ?? ''),
        );
        return int.parse(tester.widget<Text>(label).data!.split(' ').first);
      }

      // 2) Sign in as Tài khoản A in Flutter app and capture baseline balances
      await tester.pumpWidget(const NotiApp());
      await tester.pumpAndSettle();
      await tap(find.text('Đăng nhập thử'));
      await tap(find.text('Tài khoản A'));
      await tap(find.text('Ví điểm'));
      final initialPending = readBalance('chờ duyệt');
      final initialAvailable = readBalance('khả dụng');
      await back();

      // 3) Tài khoản A creates a matched Shopee order in app -> pending +120
      await tap(find.text('Dán link'));
      await tester.enterText(
        find.byType(TextField),
        'https://shopee.vn/product/1001/2001',
      );
      await tap(find.text('Xem trước'));
      await tap(find.text('Xác nhận'));
      final clickId = tester
          .widget<SelectableText>(find.byType(SelectableText))
          .data!
          .split(' ')
          .last;
      final matchedOrderNumber = 'MOCK-MATCHED-$clickId';
      await tap(find.text('Mô phỏng đơn khớp'));
      await tap(find.text('Mở Ví điểm'));
      expect(readBalance('chờ duyệt'), initialPending + 120);
      expect(readBalance('khả dụng'), initialAvailable);
      expect(
        find.text('Shopee · Chờ duyệt\n$matchedOrderNumber'),
        findsOneWidget,
      );

      // 4) Support searches the order on /admin/reconciliation, reads mock partner feed, and reconciles (with replay!)
      final searchOrders = await rawApi.get<Map<String, dynamic>>(
        '/admin/reconciliation/orders',
        queryParameters: {'q': matchedOrderNumber},
        options: supportOptions,
      );
      final orderLines = (searchOrders.data!['orders'] as List<dynamic>)
          .cast<Map<String, dynamic>>();
      expect(orderLines.length, 1);
      final orderLineId = orderLines.first['id'] as String;

      final orderDetail = await rawApi.get<Map<String, dynamic>>(
        '/admin/reconciliation/orders/$orderLineId',
        options: supportOptions,
      );
      final suggestedEvents =
          ((orderDetail.data!['mockFeed'] as Map<String, dynamic>)['suggestedEvents']
                  as List<dynamic>)
              .cast<Map<String, dynamic>>();
      final approveMockEvent = suggestedEvents.firstWhere(
        (e) => e['status'] == 'approved',
      );

      for (var attempt = 0; attempt < 2; attempt++) {
        final reconcileRes = await rawApi.post<Map<String, dynamic>>(
          '/admin/reconciliation/orders/$orderLineId/events',
          data: {
            'eventId': approveMockEvent['eventId'],
            'version': approveMockEvent['version'],
            'status': 'approved',
            'note': 'Đối soát duyệt đơn E2E từ trang quản trị hỗ trợ.',
          },
          options: supportOptions,
        );
        expect(reconcileRes.data!['replayed'], attempt > 0);
      }

      // Refresh Ví điểm in Tài khoản A's app -> +120 available, 0 new pending, single credit
      await tap(find.byTooltip('Làm mới Ví điểm'));
      expect(readBalance('chờ duyệt'), initialPending);
      expect(readBalance('khả dụng'), initialAvailable + 120);
      expect(
        find.text('Shopee · Đã duyệt điểm\n$matchedOrderNumber'),
        findsOneWidget,
      );

      // 5) Open an unmatched Shopee order complaint for Tài khoản A, process via Admin, and verify in app
      final policies = await rawApi.get<Map<String, dynamic>>(
        '/order-complaints/policies',
        options: Options(headers: {'Authorization': 'Bearer $customerToken'}),
      );
      final orderedOn = DateTime.parse('${policies.data!['today']}T00:00:00Z')
          .subtract(const Duration(days: 5))
          .toIso8601String()
          .substring(0, 10);
      final unmatchedOrderNumber =
          'SHOP-E2E-${const Uuid().v4().substring(0, 8).toUpperCase()}';

      final createdCaseRes = await rawApi.post<Map<String, dynamic>>(
        '/order-complaints',
        data: FormData.fromMap({
          'marketplaceId': 'shopee',
          'orderNumber': unmatchedOrderNumber,
          'orderedOn': orderedOn,
          'requestId': const Uuid().v4(),
          'fileName': 'Don-chua-khop.jpg',
          'evidence': MultipartFile.fromBytes(
            sampleImage,
            filename: 'sample.jpg',
          ),
        }),
        options: Options(headers: {'Authorization': 'Bearer $customerToken'}),
      );
      final caseData = createdCaseRes.data!;
      final caseId = caseData['id'] as String;
      final caseCode = caseData['code'] as String;

      // Support searches complaint by caseCode and requests supplemental evidence with note
      final foundComplaints = await rawApi.get<Map<String, dynamic>>(
        '/admin/reconciliation/complaints',
        queryParameters: {'q': caseCode},
        options: supportOptions,
      );
      expect((foundComplaints.data!['complaints'] as List<dynamic>).length, 1);

      const evidencePrompt =
          'Vui lòng chụp bổ sung mã đơn Shopee và trạng thái giao hàng thành công.';
      final respondReqId = const Uuid().v4();
      for (var attempt = 0; attempt < 2; attempt++) {
        final resp = await rawApi.post<Map<String, dynamic>>(
          '/admin/reconciliation/complaints/$caseId/respond',
          data: {
            'requestId': respondReqId,
            'action': 'evidence_requested',
            'note': evidencePrompt,
          },
          options: supportOptions,
        );
        expect(resp.data!['replayed'], attempt > 0);
      }

      // Member opens Khiếu nại in Flutter app -> sees staff response note & submits supplemental evidence
      await tap(find.text('Khiếu nại'));
      await tap(find.text('$caseCode · Shopee'));
      expect(find.text('Chưa khớp đơn'), findsOneWidget);
      expect(find.text('Cần bổ sung minh chứng'), findsOneWidget);
      expect(
        find.textContaining('Phản hồi hỗ trợ (Hỗ trợ mẫu): $evidencePrompt'),
        findsOneWidget,
      );

      await tap(find.text('Chọn minh chứng bổ sung'));
      await tap(find.text('Gửi minh chứng bổ sung'));
      await waitFor(find.text('Đã bổ sung minh chứng'));

      // Support approves complaint (+135 points) and replays the adjustment task twice -> strictly 1 ledger entry!
      const approvalNote =
          'Đã đối chiếu ảnh bổ sung hợp lệ, duyệt bù 135 điểm khả dụng.';
      final decideReqId = const Uuid().v4();
      String? adjustmentEntryId;
      for (var attempt = 0; attempt < 3; attempt++) {
        final dec = await rawApi.post<Map<String, dynamic>>(
          '/admin/reconciliation/complaints/$caseId/decide',
          data: {
            'requestId': decideReqId,
            'outcome': 'approved',
            'adjustmentPoints': 135,
            'note': approvalNote,
          },
          options: supportOptions,
        );
        expect(dec.data!['replayed'], attempt > 0);
        final adj =
            ((dec.data!['complaint'] as Map<String, dynamic>)['decision']
                    as Map<String, dynamic>)['adjustment']
                as Map<String, dynamic>;
        adjustmentEntryId ??= adj['id'] as String;
        expect(adj['id'], adjustmentEntryId);
      }

      // Member refreshes Chi tiết khiếu nại & Ví điểm -> sees decision, note, and single +135 adjustment!
      await tap(find.byTooltip('Làm mới khiếu nại'));
      await waitFor(find.text('Chấp nhận khiếu nại'));
      expect(
        find.text('Bút toán điều chỉnh +135 điểm khả dụng'),
        findsOneWidget,
      );
      expect(
        find.textContaining('Phản hồi hỗ trợ (Hỗ trợ mẫu): $approvalNote'),
        findsOneWidget,
      );

      await back();
      await back();
      await tap(find.byTooltip('Làm mới Ví điểm'));
      expect(readBalance('khả dụng'), initialAvailable + 120 + 135);
      expect(find.text('+135 điểm khả dụng'), findsOneWidget);

      // Tap the complaint ledger entry in Ví điểm -> opens complaint detail KN-…
      await tap(find.textContaining('$caseCode\nBù điểm'));
      await waitFor(find.text('Mã hồ sơ $caseCode'));

      // Verify traceable audit history
      final auditHistory = await rawApi.get<Map<String, dynamic>>(
        '/admin/reconciliation/history',
        queryParameters: {'complaintId': caseId},
        options: supportOptions,
      );
      final caseLogs = (auditHistory.data!['logs'] as List<dynamic>)
          .cast<Map<String, dynamic>>();
      expect(
        caseLogs.map((l) => l['action']).toList(),
        equals(['complaint_approved', 'complaint_request_evidence']),
      );
      expect(caseLogs.first['ledgerEntryId'], adjustmentEntryId);
      expect(caseLogs.first['actorName'], 'Hỗ trợ mẫu');
    },
  );
}

class _DemoPicker extends FilePickerPlatform {
  _DemoPicker(this.bytes);

  final Uint8List bytes;

  @override
  Future<PlatformFile?> pickFile({
    String? dialogTitle,
    String? initialDirectory,
    FileType type = FileType.any,
    List<String>? allowedExtensions,
    Function(FilePickerStatus)? onFileLoading,
    int compressionQuality = 0,
    AndroidOptions androidOptions = const AndroidOptions(),
    DarwinOptions darwinOptions = const DarwinOptions(),
    WindowsOptions windowsOptions = const WindowsOptions(),
    LinuxOptions linuxOptions = const LinuxOptions(),
    WebOptions webOptions = const WebOptions(),
  }) async => _DemoFile(bytes);
}

final class _DemoFile extends PlatformFile {
  _DemoFile(this.bytes);

  final Uint8List bytes;

  @override
  String get name => 'Minh-chung-bo-sung.jpg';

  @override
  Uri get uri => Uri(path: name);

  @override
  Never get xFile => throw UnsupportedError('Fixture is read as bytes');

  @override
  int lengthSync() => bytes.length;

  @override
  Future<int> length() async => bytes.length;

  @override
  Future<Uint8List> readAsBytes() async => bytes;

  @override
  Stream<Uint8List> readAsByteStream() => Stream.value(bytes);
}

