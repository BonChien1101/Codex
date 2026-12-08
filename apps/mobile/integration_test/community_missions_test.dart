import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart' show Text, TextField, ValueKey;
import 'package:noti_mobile/main.dart';
import 'package:uuid/uuid.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'Tạo và nhận nhiệm vụ cộng đồng, nộp video/ảnh bổ sung, kiểm tra quyền xem bằng chứng, hết hạn và cộng đúng một phần thưởng',
    (tester) async {
      final api = Dio(
        BaseOptions(
          baseUrl: const String.fromEnvironment(
            'API_BASE_URL',
            defaultValue: 'http://127.0.0.1:3000',
          ),
        ),
      );
      addTearDown(api.close);

      final rawJpg = await rootBundle.load('assets/offers/thermos.jpg');
      final sampleJpg = rawJpg.buffer.asUint8List(
        rawJpg.offsetInBytes,
        rawJpg.lengthInBytes,
      );
      final rawMp4 = await rootBundle.load('assets/offers/thermos.mp4');
      final sampleMp4 = rawMp4.buffer.asUint8List(
        rawMp4.offsetInBytes,
        rawMp4.lengthInBytes,
      );

      final originalPicker = FilePickerPlatform.instance;
      FilePickerPlatform.instance = _SequencePicker([
        (name: 'video-bang-chung.mp4', bytes: sampleMp4),
        (name: 'anh-bo-sung.jpg', bytes: sampleJpg),
        (name: 'shopee-xac-nhan.jpg', bytes: sampleJpg),
      ]);
      addTearDown(() => FilePickerPlatform.instance = originalPicker);

      Future<Options> signInApi(String credential) async {
        final response = await api.post<Map<String, dynamic>>(
          '/auth/session',
          data: {'credential': credential},
        );
        return Options(
          headers: {'Authorization': 'Bearer ${response.data!['token']}'},
        );
      }

      final memberAApi = await signInApi('demo-a');
      final memberBApi = await signInApi('demo-b');
      final supportApi = await signInApi('demo-support');

      addTearDown(() async {
        await api.post<void>(
          '/loyalty/mock-clock',
          data: {'at': null},
          options: supportApi,
        );
        await api.post<void>(
          '/loyalty/community-missions/mock-rule',
          data: {'reset': true},
          options: supportApi,
        );
      });

      await api.post<void>(
        '/loyalty/community-missions/mock-rule',
        data: {'reset': true},
        options: supportApi,
      );
      await api.post<void>(
        '/loyalty/mock-clock',
        data: {'at': '2026-12-05T09:00:00Z'},
        options: supportApi,
      );

      // Prepare a short-deadline mission created by A so we can also verify UI expiration
      final shortTitle = 'Nhiệm vụ ngắn hạn ${const Uuid().v4().substring(0, 6)}';
      await api.post<Map<String, dynamic>>(
        '/loyalty/community-missions',
        data: {
          'requestId': const Uuid().v4(),
          'title': shortTitle,
          'description': 'Nhiệm vụ dùng để kiểm tra ca quá hạn nộp minh chứng.',
          'requirements': 'Ảnh chụp màn hình trong 1 giờ.',
          'expiresAt': '2026-12-05T10:00:00Z',
        },
        options: memberAApi,
      );

      final walletBInitial = await api.get<Map<String, dynamic>>(
        '/account/points-wallet',
        options: memberBApi,
      );
      final initialAvailableB =
          walletBInitial.data!['balances']['available'] as int;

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
          findsWidgets,
          reason: tester
              .widgetList<Text>(find.byType(Text))
              .map((text) => text.data)
              .join('\n'),
        );
      }

      Future<void> tap(Finder finder) async {
        await waitFor(finder);
        final target = finder.first;
        await tester.ensureVisible(target);
        await tester.tap(target);
        await tester.pumpAndSettle();
      }

      Future<void> back() async {
        await tester.pageBack();
        await tester.pumpAndSettle();
      }

      await tester.pumpWidget(const NotiApp());
      await tester.pumpAndSettle();

      // 1. Open Community Missions as guest -> sign in as Account A -> create a mission on UI
      await tap(find.text('Nhiệm vụ cộng đồng'));
      await waitFor(
        find.text(
          'Đăng nhập để tạo hoặc nhận nhiệm vụ cộng đồng và gửi minh chứng nhận thưởng.',
        ),
      );
      await tap(find.text('Đăng nhập thử'));
      await tap(find.text('Tài khoản A'));

      await waitFor(find.text('Nhiệm vụ cộng đồng Noti · Thể lệ v1'));

      // Check seeded expired mission in Đã hết hạn tab
      await tap(find.text('Đã hết hạn'));
      await waitFor(find.textContaining('Xác minh deal túi tote cuối tuần'));
      await tap(find.text('Đang mở'));

      final uiMissionTitle =
          'Kiểm tra mã hôm nay ${const Uuid().v4().substring(0, 6)}';
      await tap(find.text('Tạo nhiệm vụ cộng đồng'));
      await tester.enterText(
        find.widgetWithText(TextField, 'Tiêu đề nhiệm vụ'),
        uiMissionTitle,
      );
      await tester.enterText(
        find.widgetWithText(TextField, 'Mô tả nhiệm vụ'),
        'Áp mã giảm giá và gửi video hoặc ảnh màn hình xác nhận mức giảm.',
      );
      await tester.enterText(
        find.widgetWithText(TextField, 'Điều kiện minh chứng'),
        'Video MP4 hoặc ảnh JPG/PNG rõ tên gian hàng và mã giảm.',
      );
      await tester.enterText(
        find.widgetWithText(TextField, 'Liên kết tham chiếu (tùy chọn)'),
        'https://shopee.vn/product/1001/2001',
      );
      await tap(find.text('Đăng nhiệm vụ cộng đồng'));
      await waitFor(find.textContaining(uiMissionTitle));
      expect(find.text('Nhiệm vụ của bạn'), findsWidgets);

      // 2. Switch to Account B on UI
      await back();
      await tap(find.text('Đăng xuất'));
      await tap(find.text('Đăng nhập thử'));
      await tap(find.text('Tài khoản B'));
      await tap(find.text('Nhiệm vụ cộng đồng'));

      // B claims the short-lived mission first (will let it expire without submitting)
      final overviewB1 = await api.get<Map<String, dynamic>>(
        '/loyalty/community-missions',
        options: memberBApi,
      );
      final shortMission = (overviewB1.data!['missions'] as List)
          .cast<Map<String, dynamic>>()
          .firstWhere((m) => m['title'] == shortTitle);
      final shortClaimRes = await api.post<Map<String, dynamic>>(
        '/loyalty/community-missions/${shortMission['id']}/claim',
        options: memberBApi,
      );
      final shortClaim = shortClaimRes.data!['claim'] as Map<String, dynamic>;

      // Now B claims A's UI-created mission via the UI button!
      final uiMission = (overviewB1.data!['missions'] as List)
          .cast<Map<String, dynamic>>()
          .firstWhere((m) => m['title'] == uiMissionTitle);
      await tap(find.byTooltip('Làm mới nhiệm vụ cộng đồng'));
      await tap(
        find.descendant(
          of: find.byKey(ValueKey('community-mission-${uiMission['id']}')),
          matching: find.text('Nhận nhiệm vụ'),
        ),
      );

      // On Claim Detail screen: B uploads MP4 video evidence
      await waitFor(find.text('Trạng thái: Chờ nộp minh chứng'));
      await tap(find.text('Chọn ảnh hoặc video'));
      await waitFor(find.text('video-bang-chung.mp4'));
      await tap(find.text('Gửi minh chứng'));
      await waitFor(find.text('Trạng thái: Đã nộp minh chứng · Chờ duyệt'));

      // B taps the uploaded video to verify owner read access in UI
      await tap(find.text('video-bang-chung.mp4'));
      await waitFor(
        find.text('Đã tải minh chứng video riêng tư (${sampleMp4.length} byte).'),
      );
      await tap(find.text('Đóng'));

      // Verify evidence access control via API:
      // - Account A (creator of the mission, NOT claim owner and NOT support) MUST get 404!
      // - Support MUST get 200!
      final bOverviewAfterUpload = await api.get<Map<String, dynamic>>(
        '/loyalty/community-missions',
        options: memberBApi,
      );
      final activeClaimSummary = (bOverviewAfterUpload.data!['myClaims'] as List)
          .cast<Map<String, dynamic>>()
          .firstWhere((c) => c['missionId'] == uiMission['id']);
      final activeClaimId = activeClaimSummary['id'] as String;
      final activeClaimDetail = await api.get<Map<String, dynamic>>(
        '/loyalty/community-missions/claims/$activeClaimId',
        options: memberBApi,
      );
      final firstEvidenceId =
          (activeClaimDetail.data!['evidence'] as List).first['id'] as String;

      await expectLater(
        api.get<List<int>>(
          '/loyalty/community-missions/claims/$activeClaimId/evidence/$firstEvidenceId',
          options: memberAApi.copyWith(responseType: ResponseType.bytes),
        ),
        throwsA(
          isA<DioException>().having(
            (e) => e.response?.statusCode,
            'statusCode',
            404,
          ),
        ),
      );
      final supportEvidenceRes = await api.get<List<int>>(
        '/loyalty/community-missions/claims/$activeClaimId/evidence/$firstEvidenceId',
        options: supportApi.copyWith(responseType: ResponseType.bytes),
      );
      expect(supportEvidenceRes.statusCode, 200);
      expect(supportEvidenceRes.data!.length, sampleMp4.length);

      // 3. Support requests supplemental evidence & clock advances past shortMission's 10:00Z deadline
      await api.post<void>(
        '/loyalty/mock-clock',
        data: {'at': '2026-12-05T10:30:00Z'},
        options: supportApi,
      );
      await api.post<void>(
        '/loyalty/community-missions/claims/$activeClaimId/mock-request-evidence',
        data: {
          'note': 'Vui lòng bổ sung thêm ảnh chụp rõ dòng giảm giá.',
        },
        options: supportApi,
      );

      // B refreshes claim detail -> sees Cần bổ sung minh chứng -> uploads supplemental JPG
      await tap(find.byTooltip('Làm mới hồ sơ nhiệm vụ'));
      await waitFor(find.text('Trạng thái: Cần bổ sung minh chứng'));
      await waitFor(
        find.text(
          'Yêu cầu từ kiểm duyệt: Vui lòng bổ sung thêm ảnh chụp rõ dòng giảm giá.',
        ),
      );
      await tap(find.text('Chọn minh chứng bổ sung'));
      await waitFor(find.text('anh-bo-sung.jpg'));
      await tap(find.text('Gửi minh chứng bổ sung'));
      await waitFor(
        find.text('Trạng thái: Đã bổ sung minh chứng · Chờ duyệt'),
      );

      // 4. Support approves (replayed twice!) -> B refreshes -> +25 points once!
      for (var i = 0; i < 2; i++) {
        await api.post<void>(
          '/loyalty/community-missions/claims/$activeClaimId/mock-decision',
          data: {'outcome': 'approved'},
          options: supportApi,
        );
      }
      await tap(find.byTooltip('Làm mới hồ sơ nhiệm vụ'));
      await waitFor(find.text('Đã duyệt đạt'));
      expect(find.text('Phần thưởng +25 điểm khả dụng'), findsOneWidget);

      // 5. Return to overview: verify shortClaim is now Đã hết hạn, and complete a 2nd mission (+45 points)
      await back();
      await waitFor(
        find.text('${shortClaim['code']} · $shortTitle'),
      );
      await tap(find.text('${shortClaim['code']} · $shortTitle'));
      await waitFor(find.text('Lượt nhận nhiệm vụ đã hết hạn'));
      await back();

      // Claim & complete seeded Shopee Mall mission (+45 points)
      await tap(
        find.descendant(
          of: find.byKey(
            const ValueKey(
              'community-mission-0195f000-0000-7000-8000-000000000101',
            ),
          ),
          matching: find.text('Nhận nhiệm vụ'),
        ),
      );
      await tap(find.text('Chọn ảnh hoặc video'));
      await waitFor(find.text('shopee-xac-nhan.jpg'));
      await tap(find.text('Gửi minh chứng'));
      await waitFor(find.text('Trạng thái: Đã nộp minh chứng · Chờ duyệt'));

      final bOverviewAfterSecond = await api.get<Map<String, dynamic>>(
        '/loyalty/community-missions',
        options: memberBApi,
      );
      final shopeeClaim = (bOverviewAfterSecond.data!['myClaims'] as List)
          .cast<Map<String, dynamic>>()
          .firstWhere(
            (c) => c['missionId'] == '0195f000-0000-7000-8000-000000000101',
          );
      await api.post<void>(
        '/loyalty/community-missions/claims/${shopeeClaim['id']}/mock-decision',
        data: {'outcome': 'approved'},
        options: supportApi,
      );
      await tap(find.byTooltip('Làm mới hồ sơ nhiệm vụ'));
      await waitFor(find.text('Phần thưởng +45 điểm khả dụng'));

      // 6. Open Points Wallet: verify exact single reward per qualifying completion (+25 and +45, 0 for expired)
      await tap(find.text('Kiểm tra trong Ví điểm'));
      final expectedTotal = initialAvailableB + 25 + 45;
      await waitFor(find.text('$expectedTotal điểm khả dụng'));
      expect(find.text('+25 điểm khả dụng'), findsWidgets);
      expect(find.text('+45 điểm khả dụng'), findsWidgets);

      // Tapping the community mission ledger entry navigates back to its claim detail screen
      await tap(
        find.textContaining('Nhiệm vụ cộng đồng ${shopeeClaim['code']}'),
      );
      await waitFor(find.text('Mã hồ sơ ${shopeeClaim['code']}'));
    },
  );
}

class _SequencePicker extends FilePickerPlatform {
  _SequencePicker(this._items);

  final List<({String name, Uint8List bytes})> _items;
  int _cursor = 0;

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
  }) async {
    final chosen = _items[_cursor < _items.length ? _cursor++ : _items.length - 1];
    return _BytesPlatformFile(chosen.name, chosen.bytes);
  }
}

final class _BytesPlatformFile extends PlatformFile {
  _BytesPlatformFile(this._name, this.bytes);

  final String _name;
  final Uint8List bytes;

  @override
  String get name => _name;

  @override
  Uri get uri => Uri(path: _name);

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
