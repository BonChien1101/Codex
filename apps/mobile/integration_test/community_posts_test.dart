import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart' show Image, Text, TextField;
import 'package:noti_mobile/main.dart';
import 'package:uuid/uuid.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Lưu nháp có ảnh, xem trước và kiểm tra bài qua kiểm duyệt', (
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
    FilePickerPlatform.instance = _ImagePicker(sample);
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
        attempt < 80 && finder.evaluate().isEmpty;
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

    final title = 'Bài mẫu ${const Uuid().v4()}';
    const body = 'Mẹo canh giá trước khi đặt hàng.';
    const link = 'https://example.com/deal';
    final owner = await signIn('demo-a');
    final support = await signIn('demo-support');

    await tester.pumpWidget(const NotiApp());
    await tester.pumpAndSettle();
    await tap(find.text('Cộng đồng'));
    await waitFor(find.text('Kinh nghiệm canh ưu đãi'));
    await tap(find.text('Soạn bài'));
    await tap(find.text('Tài khoản A'));
    await waitFor(find.byType(TextField).first);
    await tester.enterText(find.byType(TextField).at(0), title);
    await tester.enterText(find.byType(TextField).at(1), body);
    await tester.enterText(find.byType(TextField).at(2), link);
    await tap(find.text('Chọn ảnh'));
    await tap(find.text('Lưu bản nháp'));
    await waitFor(find.text('Đã lưu bản nháp.'));
    await back();
    await tap(find.text('Bài của tôi'));
    await tap(find.text(title));
    await waitFor(find.text('Bản nháp'));
    await waitFor(find.byType(Image));
    await tap(find.text('Sửa bản nháp'));
    await tap(find.text('Xem trước'));
    await waitFor(find.text('Xem trước bài'));
    expect(find.text(body), findsOneWidget);
    expect(find.text(link), findsOneWidget);
    await waitFor(find.byType(Image));
    await tap(find.text('Gửi duyệt'));
    await waitFor(find.text('Chờ duyệt'));

    final mine = await api.get<Map<String, dynamic>>(
      '/community/posts/mine',
      options: owner,
    );
    final post = (mine.data!['posts'] as List)
        .cast<Map<String, dynamic>>()
        .singleWhere((post) => post['title'] == title);
    final postPath = '/community/posts/${post['id']}';
    Future<void> moderate(String status) => api.post<void>(
      '$postPath/mock-moderation',
      data: {'status': status},
      options: support,
    );

    await back();
    await back();
    await tap(find.text('Đăng xuất'));
    await tap(find.text('Cộng đồng'));
    await waitFor(find.text('Kinh nghiệm canh ưu đãi'));
    expect(find.text(title), findsNothing);

    await moderate('published');
    await tap(find.byTooltip('Làm mới Cộng đồng'));
    await tap(find.text(title));
    await waitFor(find.text('Công khai'));
    expect(find.text(link), findsOneWidget);
    await waitFor(find.byType(Image));

    await moderate('hidden');
    await tap(find.byTooltip('Làm mới bài'));
    await waitFor(find.text('Bài này không hiển thị.'));
    expect(find.byType(Image), findsNothing);
    await back();
    await waitFor(find.text('Kinh nghiệm canh ưu đãi'));
    expect(find.text(title), findsNothing);
  });
}

final class _ImagePicker extends FilePickerPlatform {
  _ImagePicker(this.bytes);

  final Uint8List bytes;

  @override
  Future<PlatformFile?> pickFile({
    String? dialogTitle,
    String? initialDirectory,
    FileType type = FileType.any,
    List<String>? allowedExtensions,
    void Function(FilePickerStatus)? onFileLoading,
    int compressionQuality = 0,
    AndroidOptions androidOptions = const AndroidOptions(),
    DarwinOptions darwinOptions = const DarwinOptions(),
    WindowsOptions windowsOptions = const WindowsOptions(),
    LinuxOptions linuxOptions = const LinuxOptions(),
    WebOptions webOptions = const WebOptions(),
  }) async => _ImageFile(bytes);
}

final class _ImageFile extends PlatformFile {
  _ImageFile(this.bytes);

  final Uint8List bytes;

  @override
  String get name => 'sample.jpg';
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
