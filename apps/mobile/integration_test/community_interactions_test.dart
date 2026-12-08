import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart'
    show
        AlertDialog,
        ExpansionTile,
        ListTile,
        SelectableText,
        SizedBox,
        TextField;
import 'package:noti_mobile/main.dart';
import 'package:uuid/uuid.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Bình chọn, bình luận, báo cáo, chia sẻ và mở lại bài đã lưu', (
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
    Future<Options> signIn(String credential) async {
      final response = await api.post<Map<String, dynamic>>(
        '/auth/session',
        data: {'credential': credential},
      );
      return Options(
        headers: {'Authorization': 'Bearer ${response.data!['token']}'},
      );
    }

    final id = const Uuid().v4();
    final path = '/community/posts/$id';
    final title = 'Thử tương tác $id';
    const comment = 'Mình sẽ kiểm tra phí vận chuyển.';
    final owner = await signIn('demo-b');
    final support = await signIn('demo-support');
    Future<void> moderate(String status) => api.post<void>(
      '$path/mock-moderation',
      data: {'status': status},
      options: support,
    );

    await api.put<void>(
      path,
      data: {'title': title, 'body': 'Kiểm tra bài công khai.'},
      options: owner,
    );
    await api.post<void>('$path/submit', options: owner);
    await moderate('published');
    addTearDown(() => moderate('hidden'));

    Future<void> tap(Finder finder) async {
      await tester.ensureVisible(finder);
      await tester.tap(finder);
      await tester.pumpAndSettle();
    }

    Future<void> back() async {
      await tester.pageBack();
      await tester.pumpAndSettle();
    }

    await tester.pumpWidget(const NotiApp());
    await tester.pumpAndSettle();
    await tap(find.text('Cộng đồng'));
    await tap(find.text(title));
    expect(find.text('Điểm bình chọn 0'), findsOneWidget);
    await tap(find.text('Đăng nhập thử'));
    await tap(find.text('Tài khoản A'));
    await tap(find.byTooltip('Bình chọn tăng'));
    expect(find.text('Điểm bình chọn 1'), findsOneWidget);
    await tap(find.byTooltip('Bình chọn giảm'));
    expect(find.text('Điểm bình chọn -1'), findsOneWidget);
    await tap(find.byTooltip('Hủy phiếu giảm'));
    expect(find.text('Điểm bình chọn 0'), findsOneWidget);
    await tap(find.byTooltip('Bình chọn tăng'));
    await tap(find.text('Lưu bài'));
    expect(find.text('Bỏ lưu bài'), findsOneWidget);

    final input = find.byType(TextField);
    final postedComment = find.widgetWithText(ListTile, comment);
    await tester.ensureVisible(input);
    await tester.enterText(input, comment);
    await tester.pump();
    await tap(find.text('Gửi bình luận'));
    expect(postedComment, findsOneWidget);

    await tap(find.text('Chia sẻ'));
    final link = Uri.parse(
      tester.widget<SelectableText>(find.byType(SelectableText)).data!,
    );
    expect(link.scheme, Uri.base.scheme);
    expect(link.authority, Uri.base.authority);
    expect(link.fragment, path);
    final shared = await api.get<Map<String, dynamic>>('$path/share');
    expect(shared.data!['path'], link.fragment);
    final publicPost = await api.get<Map<String, dynamic>>(link.fragment);
    expect(publicPost.data!['title'], title);
    await tap(find.text('Đóng'));

    await tap(find.text('Báo cáo bài'));
    final reportInput = find.descendant(
      of: find.byType(AlertDialog),
      matching: find.byType(TextField),
    );
    const reason = 'Cần kiểm tra lại liên kết đính kèm.';
    await tester.enterText(reportInput, reason);
    await tester.pump();
    await tap(find.text('Gửi báo cáo'));
    for (
      var attempt = 0;
      attempt < 30 && reportInput.evaluate().isNotEmpty;
      attempt++
    ) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    expect(reportInput, findsNothing);
    final queue = await api.get<Map<String, dynamic>>(
      '/admin/moderation/queue',
      options: support,
    );
    final reported = (queue.data!['posts'] as List).singleWhere(
      (post) => post['id'] == id,
    );
    expect(reported['reports'].single['reason'], reason);

    await back();
    await back();
    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pumpAndSettle();
    await tester.pumpWidget(const NotiApp());
    await tester.pumpAndSettle();
    expect(find.text('Tài khoản A'), findsOneWidget);
    await tap(find.text('Cộng đồng'));
    await tap(find.text('Đã lưu'));
    final saved = find.ancestor(
      of: find.text('Đã lưu'),
      matching: find.byType(ExpansionTile),
    );
    final savedPost = find.descendant(of: saved, matching: find.text(title));
    await tap(savedPost);
    expect(find.byTooltip('Hủy phiếu tăng'), findsOneWidget);
    expect(find.text('Điểm bình chọn 1'), findsOneWidget);
    expect(postedComment, findsOneWidget);
    await tap(find.text('Bỏ lưu bài'));
    await back();
    expect(savedPost, findsNothing);
    expect(find.text(title), findsOneWidget);
    await back();
    await tap(find.text('Đăng xuất'));
  });
}
