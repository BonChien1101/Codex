import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart'
    show FlutterSecureStorage;
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:noti_mobile/auth_session.dart';
import 'package:noti_mobile/community_missions_screen.dart';
import 'package:noti_mobile/points_wallet_screen.dart';

final _minimalPng = Uint8List.fromList(const [
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
  0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4,
  0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9C, 0x63, 0x60, 0x00, 0x00, 0x00,
  0x02, 0x00, 0x01, 0xE2, 0x21, 0xBC, 0x33, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE,
  0x42, 0x60, 0x82,
]);

final _minimalMp4 = Uint8List.fromList(const [
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70,
  0x69, 0x73, 0x6F, 0x6D, 0x00, 0x00, 0x02, 0x00,
  0x69, 0x73, 0x6F, 0x6D, 0x69, 0x73, 0x6F, 0x32,
]);

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets(
    'tạo/nhận nhiệm vụ cộng đồng, nộp video và ảnh bổ sung, xem quyền bằng chứng, hết hạn và đối chiếu Ví điểm',
    (tester) async {
      final originalPicker = FilePickerPlatform.instance;
      final picker = _QueuePicker([
        (name: 'video-ap-ma.mp4', bytes: _minimalMp4),
        (name: 'anh-bo-sung.png', bytes: _minimalPng),
      ]);
      FilePickerPlatform.instance = picker;
      addTearDown(() => FilePickerPlatform.instance = originalPicker);

      var failOverviewOnce = true;
      var createdByA = false;
      var claimedShopee = false;
      var claimStatus = 'claimed';
      String? reviewNote;
      final evidenceItems = <Map<String, dynamic>>[];

      Map<String, dynamic> buildClaimDetail() => {
        'id': 'claim-1',
        'code': 'HSNV-1',
        'missionId': 'mission-shopee',
        'missionCode': 'NVCD-1',
        'submitterName': 'Tài khoản A',
        'missionTitle': 'Kiểm tra mã giảm giá Shopee Mall',
        'missionDescription': 'Áp thử mã giảm giá tại giỏ hàng Shopee.',
        'missionRequirements': 'Ảnh JPG/PNG hoặc video MP4 rõ mã áp dụng.',
        'missionReferenceUrl': 'https://shopee.vn/product/1001/2001',
        'rewardPoints': 45,
        'ruleVersion': 1,
        'status': claimStatus,
        'reviewNote': reviewNote,
        'claimedAt': '2026-12-05T09:00:00Z',
        'expiresAt': '2026-12-08T09:00:00Z',
        'submittedAt': evidenceItems.isEmpty ? null : '2026-12-05T09:05:00Z',
        'expiredAt': claimStatus == 'expired' ? '2026-12-08T09:01:00Z' : null,
        'evidenceMaxBytes': 5 * 1024 * 1024,
        'evidence': evidenceItems,
        'history': [
          {
            'status': 'claimed',
            'note': 'Đã nhận nhiệm vụ cộng đồng.',
            'at': '2026-12-05T09:00:00Z',
          },
          if (evidenceItems.isNotEmpty)
            {
              'status': 'submitted',
              'note': 'Đã nộp video ban đầu.',
              'at': '2026-12-05T09:05:00Z',
            },
          if (claimStatus == 'evidence_requested' ||
              claimStatus == 'evidence_received' ||
              claimStatus == 'approved')
            {
              'status': 'evidence_requested',
              'note': reviewNote,
              'at': '2026-12-05T09:10:00Z',
            },
          if (claimStatus == 'evidence_received' || claimStatus == 'approved')
            {
              'status': 'evidence_received',
              'note': 'Đã bổ sung ảnh.',
              'at': '2026-12-05T09:15:00Z',
            },
          if (claimStatus == 'approved')
            {
              'status': 'approved',
              'note': 'Minh chứng đạt yêu cầu.',
              'at': '2026-12-05T09:20:00Z',
            },
        ],
        'decision': claimStatus == 'approved'
            ? {
                'outcome': 'approved',
                'message': 'Minh chứng hợp lệ, cộng đúng một phần thưởng.',
                'decidedAt': '2026-12-05T09:20:00Z',
                'adjustment': {
                  'id': 'ledger-cm-1',
                  'points': 45,
                  'reason':
                      'Hoàn thành nhiệm vụ cộng đồng Kiểm tra mã giảm giá Shopee Mall (HSNV-1, thể lệ v1).',
                },
              }
            : null,
      };

      Map<String, dynamic> buildOverview() => {
        'campaign': {
          'key': 'community-missions',
          'ruleId': 'rule-cm-1',
          'ruleVersion': 1,
          'title': 'Nhiệm vụ cộng đồng Noti',
          'timeZone': 'Asia/Ho_Chi_Minh',
          'allowMemberCreate': true,
          'memberRewardPoints': 25,
          'maxClaimsLimit': 50,
          'supplementHours': 24,
          'endsAt': null,
          'expired': false,
          'now': '2026-12-05T09:00:00Z',
          'today': '2026-12-05',
          'periodKey': '2026-W49',
          'periodStart': '2026-11-30',
          'periodEnd': '2026-12-06',
        },
        'availablePoints': claimStatus == 'approved' ? 45 : 0,
        'evidenceMaxBytes': 5 * 1024 * 1024,
        'missions': [
          if (createdByA)
            {
              'id': 'mission-created-a',
              'code': 'NVCD-4',
              'title': 'Săn mã freeship 0đ khung 12h',
              'description': 'Kiểm tra mã freeship trên ứng dụng mua sắm.',
              'requirements': 'Ảnh chụp màn hình áp mã thành công.',
              'referenceUrl': 'https://shopee.vn/product/1001/2001',
              'rewardPoints': 25,
              'ruleVersion': 1,
              'maxClaims': 3,
              'claimedCount': 0,
              'remainingClaims': 3,
              'approvedCount': 0,
              'creatorName': 'Tài khoản A',
              'isOfficial': false,
              'isCreator': true,
              'state': 'open',
              'startsAt': '2026-12-05T09:00:00Z',
              'expiresAt': '2026-12-07T09:00:00Z',
              'myClaim': null,
            },
          {
            'id': 'mission-shopee',
            'code': 'NVCD-1',
            'title': 'Kiểm tra mã giảm giá Shopee Mall',
            'description': 'Áp thử mã giảm giá tại giỏ hàng Shopee.',
            'requirements': 'Ảnh JPG/PNG hoặc video MP4 rõ mã áp dụng.',
            'referenceUrl': 'https://shopee.vn/product/1001/2001',
            'rewardPoints': 45,
            'ruleVersion': 1,
            'maxClaims': 20,
            'claimedCount': claimedShopee ? 1 : 0,
            'remainingClaims': claimedShopee ? 19 : 20,
            'approvedCount': claimStatus == 'approved' ? 1 : 0,
            'creatorName': 'Noti Cộng đồng',
            'isOfficial': true,
            'isCreator': false,
            'state': 'open',
            'startsAt': '2026-12-04T09:00:00Z',
            'expiresAt': '2026-12-08T09:00:00Z',
            'myClaim': claimedShopee
                ? {
                    'id': 'claim-1',
                    'code': 'HSNV-1',
                    'status': claimStatus,
                    'rewardPoints': 45,
                    'expiresAt': '2026-12-08T09:00:00Z',
                  }
                : null,
          },
          {
            'id': 'mission-expired',
            'code': 'NVCD-3',
            'title': 'Xác minh deal túi tote cuối tuần',
            'description': 'Kiểm tra giá túi tote đợt trước.',
            'requirements': 'Ảnh chụp màn hình trang sản phẩm.',
            'referenceUrl': null,
            'rewardPoints': 30,
            'ruleVersion': 1,
            'maxClaims': 10,
            'claimedCount': 2,
            'remainingClaims': 8,
            'approvedCount': 1,
            'creatorName': 'Noti Cộng đồng',
            'isOfficial': true,
            'isCreator': false,
            'state': 'expired',
            'startsAt': '2026-11-25T00:00:00Z',
            'expiresAt': '2026-12-03T00:00:00Z',
            'myClaim': null,
          },
        ],
        'myClaims': [
          if (claimedShopee)
            {
              'id': 'claim-1',
              'code': 'HSNV-1',
              'missionId': 'mission-shopee',
              'missionCode': 'NVCD-1',
              'missionTitle': 'Kiểm tra mã giảm giá Shopee Mall',
              'status': claimStatus,
              'rewardPoints': 45,
              'ruleVersion': 1,
              'reviewNote': reviewNote,
              'evidenceCount': evidenceItems.length,
              'claimedAt': '2026-12-05T09:00:00Z',
              'expiresAt': '2026-12-08T09:00:00Z',
            },
        ],
        'createdMissions': [
          if (createdByA)
            {
              'id': 'mission-created-a',
              'code': 'NVCD-4',
              'title': 'Săn mã freeship 0đ khung 12h',
              'claimedCount': 0,
              'maxClaims': 3,
              'approvedCount': 0,
              'state': 'open',
            },
        ],
      };

      final api = Dio(BaseOptions(baseUrl: 'http://127.0.0.1:3000'));
      api.interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) {
            if (options.path == '/auth/session') {
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 201,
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
            if (options.path == '/loyalty/community-missions' &&
                options.method == 'GET') {
              if (failOverviewOnce) {
                failOverviewOnce = false;
                handler.reject(
                  DioException.badResponse(
                    statusCode: 503,
                    requestOptions: options,
                    response: Response(
                      requestOptions: options,
                      statusCode: 503,
                    ),
                  ),
                );
                return;
              }
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: buildOverview(),
                ),
              );
              return;
            }
            if (options.path == '/loyalty/community-missions' &&
                options.method == 'POST') {
              createdByA = true;
              final overview = buildOverview();
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 201,
                  data: {
                    'outcome': 'created',
                    'mission': (overview['missions'] as List).first,
                    ...overview,
                  },
                ),
              );
              return;
            }
            if (options.path ==
                    '/loyalty/community-missions/mission-shopee/claim' &&
                options.method == 'POST') {
              claimedShopee = true;
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'outcome': 'claimed',
                    'claim': buildClaimDetail(),
                    ...buildOverview(),
                  },
                ),
              );
              return;
            }
            if (options.path == '/loyalty/community-missions/claims/claim-1' &&
                options.method == 'GET') {
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: buildClaimDetail(),
                ),
              );
              return;
            }
            if (options.path ==
                    '/loyalty/community-missions/claims/private-other' &&
                options.method == 'GET') {
              handler.reject(
                DioException.badResponse(
                  statusCode: 404,
                  requestOptions: options,
                  response: Response(
                    requestOptions: options,
                    statusCode: 404,
                    data: {'message': 'Không tìm thấy hồ sơ nhiệm vụ.'},
                  ),
                ),
              );
              return;
            }
            if (options.path ==
                    '/loyalty/community-missions/claims/claim-1/evidence' &&
                options.method == 'POST') {
              final form = options.data as FormData;
              final fail = form.fields.any(
                (entry) =>
                    entry.key == 'simulateUploadFailure' &&
                    entry.value == 'true',
              );
              if (fail) {
                handler.reject(
                  DioException.badResponse(
                    statusCode: 503,
                    requestOptions: options,
                    response: Response(
                      requestOptions: options,
                      statusCode: 503,
                      data: {'message': 'Tải minh chứng thất bại. Hãy thử lại.'},
                    ),
                  ),
                );
                return;
              }
              final fileName = form.fields
                  .firstWhere((entry) => entry.key == 'fileName')
                  .value;
              final isVideo = fileName.endsWith('.mp4');
              final isSupp = claimStatus == 'evidence_requested';
              evidenceItems.add({
                'id': isSupp ? 'ev-2' : 'ev-1',
                'fileName': fileName,
                'contentType': isVideo ? 'video/mp4' : 'image/png',
                'roundKind': isSupp ? 'supplement' : 'initial',
                'note': form.fields
                    .where((entry) => entry.key == 'note')
                    .map((entry) => entry.value)
                    .firstOrNull,
                'createdAt': '2026-12-05T09:05:00Z',
              });
              claimStatus = isSupp ? 'evidence_received' : 'submitted';
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 201,
                  data: buildClaimDetail(),
                ),
              );
              return;
            }
            if (options.path ==
                '/loyalty/community-missions/claims/claim-1/evidence/ev-1') {
              handler.resolve(
                Response<List<int>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: _minimalMp4,
                ),
              );
              return;
            }
            if (options.path ==
                '/loyalty/community-missions/claims/claim-1/evidence/ev-2') {
              handler.resolve(
                Response<List<int>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: _minimalPng,
                ),
              );
              return;
            }
            if (options.path == '/account/points-wallet') {
              handler.resolve(
                Response<Map<String, dynamic>>(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'balances': {'available': 45, 'pending': 0},
                    'heldPoints': 0,
                    'pointsDebt': 0,
                    'orders': <Map<String, dynamic>>[],
                    'entries': [
                      {
                        'id': 'ledger-cm-1',
                        'balance': 'available',
                        'points': 45,
                        'communityMissionClaimId': 'claim-1',
                        'communityMissionTitle':
                            'Nhiệm vụ cộng đồng HSNV-1 · Kiểm tra mã giảm giá Shopee Mall',
                        'reason':
                            'Hoàn thành nhiệm vụ cộng đồng Kiểm tra mã giảm giá Shopee Mall (HSNV-1, thể lệ v1).',
                      },
                    ],
                  },
                ),
              );
              return;
            }
            handler.reject(
              DioException(
                requestOptions: options,
                error: 'Unexpected ${options.method} ${options.path}',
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
          onGenerateRoute: (settings) {
            final uri = Uri.tryParse(settings.name ?? '');
            final path = uri?.path;
            final segments = uri?.pathSegments;
            if (path == CommunityMissionsScreen.route ||
                path == CommunityMissionsScreen.createRoute) {
              return MaterialPageRoute<void>(
                settings: settings,
                builder: (_) => CommunityMissionsScreen(
                  api: api,
                  session: session,
                  creating: path == CommunityMissionsScreen.createRoute,
                ),
              );
            }
            if (segments != null &&
                segments.length == 4 &&
                segments[0] == 'loyalty' &&
                segments[1] == 'community-missions' &&
                segments[2] == 'claims') {
              return MaterialPageRoute<void>(
                settings: settings,
                builder: (_) => CommunityMissionsScreen(
                  api: api,
                  session: session,
                  claimId: segments[3],
                ),
              );
            }
            if (path == PointsWalletScreen.route) {
              return MaterialPageRoute<void>(
                settings: settings,
                builder: (_) => PointsWalletScreen(api: api, session: session),
              );
            }
            return null;
          },
          home: CommunityMissionsScreen(api: api, session: session),
        ),
      );
      await tester.pumpAndSettle();

      // 1. Guest prompt -> Sign in
      expect(
        find.text(
          'Đăng nhập để tạo hoặc nhận nhiệm vụ cộng đồng và gửi minh chứng nhận thưởng.',
        ),
        findsOneWidget,
      );
      await tester.tap(find.text('Đăng nhập thử'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Tài khoản A'));
      await tester.pumpAndSettle();

      // 2. Initial load error -> Retry
      expect(
        find.text('Không thể tải danh sách nhiệm vụ cộng đồng.'),
        findsOneWidget,
      );
      await tester.tap(find.text('Thử lại'));
      await tester.pumpAndSettle();

      expect(
        find.text('Nhiệm vụ cộng đồng Noti · Thể lệ v1'),
        findsOneWidget,
      );

      // 3. Check expired mission tab
      await tester.tap(find.text('Đã hết hạn'));
      await tester.pumpAndSettle();
      expect(
        find.text('NVCD-3 · Xác minh deal túi tote cuối tuần'),
        findsOneWidget,
      );
      await tester.tap(find.text('Đang mở'));
      await tester.pumpAndSettle();

      // 4. Create a new community mission
      await tester.tap(find.text('Tạo nhiệm vụ cộng đồng'));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.widgetWithText(TextField, 'Tiêu đề nhiệm vụ'),
        'Săn mã freeship 0đ khung 12h',
      );
      await tester.enterText(
        find.widgetWithText(TextField, 'Mô tả nhiệm vụ'),
        'Kiểm tra mã freeship trên ứng dụng mua sắm.',
      );
      await tester.enterText(
        find.widgetWithText(TextField, 'Điều kiện minh chứng'),
        'Ảnh chụp màn hình áp mã thành công.',
      );
      await tester.enterText(
        find.widgetWithText(TextField, 'Liên kết tham chiếu (tùy chọn)'),
        'https://shopee.vn/product/1001/2001',
      );
      final submitCreate = find.text('Đăng nhiệm vụ cộng đồng');
      await tester.ensureVisible(submitCreate);
      await tester.tap(submitCreate);
      await tester.pumpAndSettle();

      expect(find.text('Nhiệm vụ tôi tạo'), findsOneWidget);
      expect(find.text('Nhiệm vụ của bạn'), findsOneWidget);

      // 5. Claim active mission -> opens claim detail screen
      final claimButton = find.text('Nhận nhiệm vụ');
      await tester.ensureVisible(claimButton);
      await tester.tap(claimButton);
      await tester.pumpAndSettle();

      expect(find.text('Mã hồ sơ HSNV-1'), findsOneWidget);
      expect(find.text('Trạng thái: Chờ nộp minh chứng'), findsOneWidget);

      // 6. Pick video evidence, test simulated upload failure -> retry
      await tester.ensureVisible(find.text('Chọn ảnh hoặc video'));
      await tester.tap(find.text('Chọn ảnh hoặc video'));
      await tester.pumpAndSettle();
      expect(find.text('video-ap-ma.mp4'), findsOneWidget);

      await tester.ensureVisible(find.text('Mô phỏng tải lên lỗi một lần'));
      await tester.tap(find.text('Mô phỏng tải lên lỗi một lần'));
      await tester.pumpAndSettle();

      await tester.ensureVisible(find.text('Gửi minh chứng'));
      await tester.tap(find.text('Gửi minh chứng'));
      await tester.pumpAndSettle();
      expect(
        find.text('Tải minh chứng thất bại. Hãy thử lại.'),
        findsOneWidget,
      );
      expect(find.text('video-ap-ma.mp4'), findsOneWidget);

      await tester.tap(find.text('Thử tải lại'));
      await tester.pumpAndSettle();
      expect(
        find.text('Trạng thái: Đã nộp minh chứng · Chờ duyệt'),
        findsOneWidget,
      );

      // Open private video dialog
      await tester.ensureVisible(find.text('video-ap-ma.mp4'));
      await tester.tap(find.text('video-ap-ma.mp4'));
      await tester.pumpAndSettle();
      expect(
        find.text('Đã tải minh chứng video riêng tư (24 byte).'),
        findsOneWidget,
      );
      await tester.tap(find.text('Đóng'));
      await tester.pumpAndSettle();

      // 7. Support requests supplemental evidence -> refresh -> upload supplement PNG
      claimStatus = 'evidence_requested';
      reviewNote = 'Vui lòng bổ sung ảnh rõ mã giảm giá.';
      await tester.tap(find.byTooltip('Làm mới hồ sơ nhiệm vụ'));
      await tester.pumpAndSettle();
      expect(
        find.text('Trạng thái: Cần bổ sung minh chứng'),
        findsOneWidget,
      );
      expect(
        find.text('Yêu cầu từ kiểm duyệt: Vui lòng bổ sung ảnh rõ mã giảm giá.'),
        findsOneWidget,
      );

      await tester.ensureVisible(find.text('Chọn minh chứng bổ sung'));
      await tester.tap(find.text('Chọn minh chứng bổ sung'));
      await tester.pumpAndSettle();
      expect(find.text('anh-bo-sung.png'), findsOneWidget);

      await tester.ensureVisible(find.text('Gửi minh chứng bổ sung'));
      await tester.tap(find.text('Gửi minh chứng bổ sung'));
      await tester.pumpAndSettle();
      expect(
        find.text('Trạng thái: Đã bổ sung minh chứng · Chờ duyệt'),
        findsOneWidget,
      );

      // Open supplemental image preview dialog
      await tester.ensureVisible(find.text('anh-bo-sung.png'));
      await tester.tap(find.text('anh-bo-sung.png'));
      await tester.pumpAndSettle();
      expect(find.byType(Image), findsOneWidget);
      await tester.tap(find.text('Đóng'));
      await tester.pumpAndSettle();

      // 8. Support approves -> refresh -> verify reward in Points Wallet
      claimStatus = 'approved';
      await tester.tap(find.byTooltip('Làm mới hồ sơ nhiệm vụ'));
      await tester.pumpAndSettle();
      expect(find.text('Trạng thái: Đã duyệt đạt'), findsOneWidget);
      expect(find.text('Đã duyệt đạt'), findsWidgets);
      expect(find.text('Phần thưởng +45 điểm khả dụng'), findsOneWidget);

      await tester.ensureVisible(find.text('Kiểm tra trong Ví điểm'));
      await tester.tap(find.text('Kiểm tra trong Ví điểm'));
      await tester.pumpAndSettle();
      expect(find.text('45 điểm khả dụng'), findsOneWidget);
      expect(find.text('+45 điểm khả dụng'), findsOneWidget);
      expect(
        find.textContaining('Nhiệm vụ cộng đồng HSNV-1 · Kiểm tra mã giảm giá Shopee Mall'),
        findsOneWidget,
      );

      // 9. Verify 404 access control message when opening another user's private claim
      final nav = tester.state<NavigatorState>(find.byType(Navigator));
      nav.pushNamed(CommunityMissionsScreen.claimRoute('private-other'));
      await tester.pumpAndSettle();
      expect(
        find.text(
          'Hồ sơ nhiệm vụ này không hiển thị hoặc bạn không có quyền xem minh chứng.',
        ),
        findsOneWidget,
      );
    },
  );
}

class _QueuePicker extends FilePickerPlatform {
  _QueuePicker(this._files);

  final List<({String name, Uint8List bytes})> _files;
  int _index = 0;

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
    final item = _files[_index < _files.length ? _index++ : _files.length - 1];
    return _MemoryPlatformFile(item.name, item.bytes);
  }
}

final class _MemoryPlatformFile extends PlatformFile {
  _MemoryPlatformFile(this._name, this.bytes);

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
