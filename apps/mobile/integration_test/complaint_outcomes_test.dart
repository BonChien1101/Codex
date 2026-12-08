import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart' show Text;
import 'package:noti_mobile/main.dart';
import 'package:uuid/uuid.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Bổ sung minh chứng và xem bút toán khiếu nại đơn, quà', (
    tester,
  ) async {
    final api = Dio(
      BaseOptions(
        baseUrl: const String.fromEnvironment(
          'API_BASE_URL',
          defaultValue: 'http://127.0.0.1:3000',
        ),
      ),
    );
    addTearDown(api.close);
    final raw = await rootBundle.load('assets/offers/thermos.jpg');
    final sample = raw.buffer.asUint8List(raw.offsetInBytes, raw.lengthInBytes);
    final originalPicker = FilePickerPlatform.instance;
    FilePickerPlatform.instance = _DemoPicker(sample);
    addTearDown(() => FilePickerPlatform.instance = originalPicker);

    Future<Options> signIn(String credential) async {
      final response = await api.post<Map<String, dynamic>>(
        '/auth/session',
        data: {'credential': credential},
      );
      return Options(
        headers: {'Authorization': 'Bearer ${response.data!['token']}'},
      );
    }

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
            .map((text) => text.data)
            .join('\n'),
      );
    }

    Future<void> tap(Finder finder) async {
      await waitFor(finder);
      await tester.ensureVisible(finder);
      await tester.tap(finder);
      await tester.pumpAndSettle();
    }

    Future<void> back() async {
      await tester.pageBack();
      await tester.pumpAndSettle();
    }

    Future<void> approve(String caseId, Options support) async {
      for (var attempt = 0; attempt < 2; attempt++) {
        await api.post<void>(
          '/order-complaints/$caseId/mock-decision',
          data: {'outcome': 'approved'},
          options: support,
        );
      }
    }

    final owner = await signIn('demo-a');
    final support = await signIn('demo-support');
    final policies = await api.get<Map<String, dynamic>>(
      '/order-complaints/policies',
      options: owner,
    );
    final orderedOn = DateTime.parse('${policies.data!['today']}T00:00:00Z')
        .subtract(const Duration(days: 5))
        .toIso8601String()
        .substring(0, 10);
    final order = await api.post<Map<String, dynamic>>(
      '/order-complaints',
      data: FormData.fromMap({
        'marketplaceId': 'shopee',
        'orderNumber': 'BROWSER-${const Uuid().v4()}',
        'orderedOn': orderedOn,
        'requestId': const Uuid().v4(),
        'fileName': 'Don-hang.jpg',
        'evidence': MultipartFile.fromBytes(sample, filename: 'sample.jpg'),
      }),
      options: owner,
    );
    final orderCase = order.data!;
    await api.post<void>(
      '/order-complaints/${orderCase['id']}/mock-request-evidence',
      options: support,
    );

    await tester.pumpWidget(const NotiApp());
    await tester.pumpAndSettle();
    await tap(find.text('Đăng nhập thử'));
    await tap(find.text('Tài khoản A'));
    await tap(find.text('Ví điểm'));
    await tap(find.text('Khiếu nại'));
    await tap(find.text('${orderCase['code']} · Shopee'));
    expect(find.text('Chưa khớp đơn'), findsOneWidget);
    expect(find.text('Cần bổ sung minh chứng'), findsOneWidget);
    await tap(find.text('Chọn minh chứng bổ sung'));
    await tap(find.text('Gửi minh chứng bổ sung'));
    await waitFor(find.text('Đã bổ sung minh chứng'));
    expect(find.text('Don-hang.jpg'), findsOneWidget);
    expect(find.text('Minh-chung.jpg'), findsOneWidget);

    await approve(orderCase['id'] as String, support);
    await tap(find.byTooltip('Làm mới khiếu nại'));
    await waitFor(find.text('Chấp nhận khiếu nại'));
    expect(find.text('Bút toán điều chỉnh +120 điểm khả dụng'), findsOneWidget);
    await back();
    await back();
    await waitFor(find.text('+120 điểm khả dụng'));
    expect(find.text('120 điểm khả dụng'), findsOneWidget);

    await tap(find.text('Đổi quà'));
    await tap(find.text('Đổi thẻ điện thoại'));
    await tap(find.text('Xác nhận đổi'));
    await tap(find.text('Khiếu nại quà này'));
    expect(find.text('Gửi khiếu nại quà'), findsOneWidget);
    await tap(find.text('Chọn minh chứng'));
    await tap(find.text('Gửi hồ sơ'));
    await waitFor(find.text('Quà · Thẻ điện thoại mẫu 20.000 ₫'));

    final list = await api.get<Map<String, dynamic>>(
      '/order-complaints',
      options: owner,
    );
    final giftCase =
        (list.data!['complaints'] as List).first as Map<String, dynamic>;
    expect(giftCase['kind'], 'gift');
    await approve(giftCase['id'] as String, support);
    await tap(find.byTooltip('Làm mới khiếu nại'));
    await waitFor(find.text('Chấp nhận khiếu nại'));
    expect(find.text('Bút toán điều chỉnh +40 điểm khả dụng'), findsOneWidget);

    await back();
    await back();
    await back();
    await tap(find.byTooltip('Làm mới Ví điểm'));
    await waitFor(find.text('+40 điểm khả dụng'));
    expect(find.text('120 điểm khả dụng'), findsOneWidget);
    expect(find.text('-40 điểm khả dụng'), findsOneWidget);
    await tap(find.textContaining('${giftCase['code']}\nHoàn điểm'));
    expect(find.text('Mã hồ sơ ${giftCase['code']}'), findsOneWidget);
  });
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
  String get name => 'Minh-chung.jpg';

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
