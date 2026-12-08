import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart' show SynchronousFuture, kIsWeb;
import 'package:flutter/services.dart' show Clipboard, ClipboardData;
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:uuid/uuid.dart';

import 'auth_session.dart';
import 'browse_screen.dart';
import 'community_api.dart';
import 'community_missions_screen.dart';
import 'demo_auth_dialog.dart';

typedef _CommunityLists = ({
  List<CommunityPost> feed,
  List<CommunityPost> mine,
  List<CommunityPost> saved,
});

class CommunityFeedScreen extends StatefulWidget {
  const CommunityFeedScreen({super.key, required this.community});

  final CommunityApi community;

  @override
  State<CommunityFeedScreen> createState() => _CommunityFeedScreenState();
}

class _CommunityFeedScreenState extends State<CommunityFeedScreen> {
  late Future<_CommunityLists> _request;

  CommunityApi get _community => widget.community;

  @override
  void initState() {
    super.initState();
    _request = _load();
    _community.session.addListener(_refresh);
  }

  @override
  void dispose() {
    _community.session.removeListener(_refresh);
    super.dispose();
  }

  Future<_CommunityLists> _load() async {
    if (!_community.signedIn) {
      return (
        feed: await _community.feed(),
        mine: <CommunityPost>[],
        saved: <CommunityPost>[],
      );
    }
    final [feed, mine, saved] = await Future.wait([
      _community.feed(),
      _community.mine(),
      _community.saved(),
    ]);
    return (feed: feed, mine: mine, saved: saved);
  }

  Future<void> _refresh() async {
    final request = _load();
    setState(() {
      _request = request;
    });
    try {
      await request;
    } catch (_) {
      // FutureBuilder displays the error and offers a retry.
    }
  }

  Future<void> _openPost(CommunityPost post) async {
    await Navigator.of(context).pushNamed<void>(CommunityPost.route(post.id));
    if (mounted) await _refresh();
  }

  Future<void> _compose() async {
    if (!_community.signedIn) {
      await _signIn(context, _community.session);
    }
    if (!mounted || !_community.signedIn) return;
    final submitted = await _CommunityComposer.open(context, _community);
    if (!mounted) return;
    if (submitted != null) {
      await _openPost(submitted);
    } else {
      await _refresh();
    }
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<_CommunityLists>(
      future: _request,
      builder: (context, snapshot) => BrowseScreen(
        title: 'Cộng đồng',
        onRefresh: _refresh,
        actions: [
          TextButton(
            onPressed: () => Navigator.of(
              context,
            ).pushNamed<void>(CommunityMissionsScreen.route),
            child: const Text('Nhiệm vụ cộng đồng'),
          ),
          TextButton(
            onPressed: _community.session.status == SessionStatus.ready
                ? _compose
                : null,
            child: const Text('Soạn bài'),
          ),
          IconButton(
            onPressed: _refresh,
            tooltip: 'Làm mới Cộng đồng',
            icon: const Icon(Icons.refresh),
          ),
        ],
        children: _content(snapshot),
      ),
    );
  }

  List<Widget> _content(AsyncSnapshot<_CommunityLists> snapshot) {
    if (snapshot.connectionState != ConnectionState.done) {
      return const [LinearProgressIndicator()];
    }
    if (snapshot.hasError) {
      return [
        const Text('Không thể tải bài Cộng đồng.'),
        TextButton(onPressed: _refresh, child: const Text('Thử lại')),
      ];
    }
    final (:feed, :mine, :saved) = snapshot.requireData;
    return [
      if (_community.signedIn)
        ExpansionTile(
          title: const Text('Bài của tôi'),
          children: [
            if (mine.isEmpty)
              const ListTile(title: Text('Bạn chưa có bài nào.')),
            for (final post in mine)
              ListTile(
                title: Text(
                  post.title.isEmpty ? 'Bản nháp chưa có tiêu đề' : post.title,
                ),
                subtitle: Text(post.status.label),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => _openPost(post),
              ),
          ],
        ),
      if (_community.signedIn)
        ExpansionTile(
          key: const PageStorageKey('community-saved'),
          title: const Text('Đã lưu'),
          children: [
            if (saved.isEmpty)
              const ListTile(title: Text('Bạn chưa lưu bài nào.')),
            for (final post in saved)
              ListTile(
                title: Text(post.title),
                subtitle: Text(post.authorName),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => _openPost(post),
              ),
          ],
        ),
      if (feed.isEmpty) const Text('Chưa có bài công khai.'),
      for (final post in feed)
        Card(
          child: ListTile(
            title: Text(
              post.title,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
            ),
            subtitle: Text(
              '${post.authorName}\n${post.body}',
              maxLines: 3,
              overflow: TextOverflow.ellipsis,
            ),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => _openPost(post),
          ),
        ),
    ];
  }
}

class CommunityPostScreen extends StatefulWidget {
  const CommunityPostScreen({
    super.key,
    required this.community,
    required this.postId,
  });

  final CommunityApi community;
  final String postId;

  @override
  State<CommunityPostScreen> createState() => _CommunityPostScreenState();
}

class _CommunityPostScreenState extends State<CommunityPostScreen> {
  final _comment = TextEditingController();
  late Future<CommunityPost>? _request;
  Account? _account;
  String? _commentId;
  bool _busy = false;

  CommunityApi get _community => widget.community;

  @override
  void initState() {
    super.initState();
    _request = _load();
    _account = _community.session.account;
    _community.session.addListener(_sessionChanged);
  }

  @override
  void dispose() {
    _community.session.removeListener(_sessionChanged);
    _comment.dispose();
    super.dispose();
  }

  Future<CommunityPost>? _load() =>
      widget.community.session.status == SessionStatus.restoring
      ? null
      : widget.community.read(widget.postId);

  void _refresh() {
    final request = _load();
    setState(() {
      _request = request;
    });
  }

  void _sessionChanged() {
    final account = _community.session.account;
    if (_account != account) {
      _account = account;
      _comment.clear();
      _commentId = null;
    }
    _refresh();
  }

  Future<void> _update(
    Future<void> Function() write, {
    VoidCallback? onSaved,
  }) async {
    final account = _account;
    setState(() => _busy = true);
    try {
      await write();
      if (!mounted || _account != account) return;
      onSaved?.call();
      final post = await _community.read(widget.postId);
      if (mounted && _account == account) {
        setState(() => _request = SynchronousFuture(post));
      }
    } catch (error) {
      if (!mounted || _account != account) return;
      if (_statusCode(error) == 404) {
        _refresh();
      } else {
        final data = error is DioException ? error.response?.data : null;
        final message = data is Map ? data['message'] : null;
        _showMessage(
          _statusCode(error) == 400 && message is String
              ? message
              : 'Không thể cập nhật bài. Hãy thử lại.',
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _sendComment() {
    final id = _commentId ??= const Uuid().v4();
    final body = _comment.text.trim();
    return _update(
      () => _community.addComment(widget.postId, id, body),
      onSaved: () {
        _comment.clear();
        _commentId = null;
      },
    );
  }

  Future<void> _report() async {
    final sent = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (context) => _ReportPostDialog(
        send: (reason) => _community.report(widget.postId, reason),
      ),
    );
    if (!mounted) return;
    if (sent == true) _showMessage('Đã gửi báo cáo.');
    if (sent == false) _refresh();
  }

  Future<void> _share() async {
    setState(() => _busy = true);
    final String link;
    try {
      final path = await _community.sharePath(widget.postId);
      const webUrl = String.fromEnvironment('COMMUNITY_WEB_URL');
      final base = kIsWeb && webUrl.isEmpty
          ? Uri.base
          : Uri.parse(webUrl.isEmpty ? 'http://127.0.0.1:8080/' : webUrl);
      link = base.resolve(base.path).replace(fragment: path).toString();
    } catch (error) {
      if (!mounted) return;
      if (_statusCode(error) == 404) {
        _refresh();
      } else {
        _showMessage('Không thể tạo liên kết chia sẻ. Hãy thử lại.');
      }
      return;
    } finally {
      if (mounted) setState(() => _busy = false);
    }
    if (!mounted) return;
    final copied = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Chia sẻ bài'),
        content: SelectableText(link),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Đóng'),
          ),
          FilledButton(
            onPressed: () async {
              try {
                await Clipboard.setData(ClipboardData(text: link));
                if (context.mounted) Navigator.pop(context, true);
              } catch (_) {
                if (mounted) _showMessage('Hãy chọn và sao chép liên kết.');
              }
            },
            child: const Text('Sao chép liên kết'),
          ),
        ],
      ),
    );
    if (mounted && copied == true) _showMessage('Đã sao chép liên kết.');
  }

  void _showMessage(String message) {
    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<CommunityPost>(
      future: _request,
      builder: (context, snapshot) => BrowseScreen(
        title: 'Bài Cộng đồng',
        actions: [
          IconButton(
            tooltip: 'Làm mới bài',
            onPressed: _busy ? null : _refresh,
            icon: const Icon(Icons.refresh),
          ),
        ],
        children: _content(snapshot),
      ),
    );
  }

  List<Widget> _content(AsyncSnapshot<CommunityPost> snapshot) {
    if (snapshot.connectionState != ConnectionState.done) {
      return const [LinearProgressIndicator()];
    }
    if (_statusCode(snapshot.error) == 404) {
      return const [Text('Bài này không hiển thị.')];
    }
    if (snapshot.hasError) {
      return [
        const Text('Không thể tải bài.'),
        TextButton(onPressed: _refresh, child: const Text('Thử lại')),
      ];
    }

    final post = snapshot.requireData;
    return [
      _PostContent(
        title: post.title.isEmpty ? 'Bản nháp chưa có tiêu đề' : post.title,
        author: post.authorName,
        body: post.body,
        link: post.linkUrl,
        image: post.hasImage
            ? _StoredImage(community: widget.community, post: post)
            : null,
      ),
      const SizedBox(height: 12),
      Text(post.status.label),
      if (post.status == CommunityStatus.draft)
        FilledButton(
          onPressed: () async {
            await _CommunityComposer.open(context, widget.community, post);
            if (mounted) _refresh();
          },
          child: const Text('Sửa bản nháp'),
        ),
      if (post.interactions case final interactions?)
        ..._interactions(interactions),
    ];
  }

  List<Widget> _interactions(PostInteractions interactions) {
    final signedIn = _community.signedIn;
    final canEdit = signedIn && !_busy;
    final vote = interactions.viewerVote;

    return [
      const SizedBox(height: 12),
      Wrap(
        spacing: 8,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          if (signedIn) ...[
            IconButton.filledTonal(
              tooltip: vote == 1 ? 'Hủy phiếu tăng' : 'Bình chọn tăng',
              isSelected: vote == 1,
              onPressed: canEdit
                  ? () => _update(
                      () =>
                          _community.setVote(widget.postId, vote == 1 ? 0 : 1),
                    )
                  : null,
              icon: const Icon(Icons.arrow_upward),
            ),
            IconButton.filledTonal(
              tooltip: vote == -1 ? 'Hủy phiếu giảm' : 'Bình chọn giảm',
              isSelected: vote == -1,
              onPressed: canEdit
                  ? () => _update(
                      () => _community.setVote(
                        widget.postId,
                        vote == -1 ? 0 : -1,
                      ),
                    )
                  : null,
              icon: const Icon(Icons.arrow_downward),
            ),
          ],
          Text('Điểm bình chọn ${interactions.score}'),
        ],
      ),
      Wrap(
        spacing: 8,
        children: [
          if (signedIn)
            OutlinedButton.icon(
              onPressed: canEdit
                  ? () => _update(
                      () => _community.setBookmark(
                        widget.postId,
                        !interactions.saved,
                      ),
                    )
                  : null,
              icon: Icon(
                interactions.saved ? Icons.bookmark : Icons.bookmark_border,
              ),
              label: Text(interactions.saved ? 'Bỏ lưu bài' : 'Lưu bài'),
            ),
          OutlinedButton.icon(
            onPressed: _busy ? null : _share,
            icon: const Icon(Icons.share_outlined),
            label: const Text('Chia sẻ'),
          ),
          if (signedIn)
            OutlinedButton.icon(
              onPressed: canEdit ? _report : null,
              icon: const Icon(Icons.flag_outlined),
              label: const Text('Báo cáo bài'),
            ),
        ],
      ),
      const SizedBox(height: 16),
      Text('Bình luận', style: Theme.of(context).textTheme.titleMedium),
      if (interactions.comments.isEmpty) const Text('Chưa có bình luận.'),
      for (final comment in interactions.comments)
        ListTile(
          contentPadding: EdgeInsets.zero,
          title: Text(comment.authorName),
          subtitle: Text(comment.body),
        ),
      if (signedIn) ...[
        TextField(
          controller: _comment,
          enabled: canEdit,
          minLines: 1,
          maxLines: 4,
          maxLength: 1000,
          onChanged: (_) => setState(() => _commentId = null),
          decoration: const InputDecoration(labelText: 'Viết bình luận'),
        ),
        FilledButton(
          onPressed: canEdit && _comment.text.trim().isNotEmpty
              ? _sendComment
              : null,
          child: const Text('Gửi bình luận'),
        ),
      ] else
        TextButton(
          onPressed: !_busy && _community.session.status == SessionStatus.ready
              ? () => _signIn(context, _community.session)
              : null,
          child: const Text('Đăng nhập thử'),
        ),
      if (_busy) const LinearProgressIndicator(),
    ];
  }
}

class _ReportPostDialog extends StatefulWidget {
  const _ReportPostDialog({required this.send});

  final Future<void> Function(String) send;

  @override
  State<_ReportPostDialog> createState() => _ReportPostDialogState();
}

class _ReportPostDialogState extends State<_ReportPostDialog> {
  String _reason = '';
  String? _error;
  bool _sending = false;

  Future<void> _send() async {
    setState(() {
      _sending = true;
      _error = null;
    });
    try {
      await widget.send(_reason.trim());
      if (mounted) Navigator.of(context).pop(true);
    } catch (error) {
      if (!mounted) return;
      if (_statusCode(error) == 404) {
        Navigator.of(context).pop(false);
        return;
      }
      setState(() {
        _sending = false;
        _error = 'Không thể gửi báo cáo. Hãy thử lại.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_sending,
      child: AlertDialog(
        title: const Text('Báo cáo bài'),
        scrollable: true,
        content: TextField(
          enabled: !_sending,
          maxLength: 500,
          minLines: 2,
          maxLines: 4,
          decoration: InputDecoration(
            labelText: 'Lý do báo cáo',
            errorText: _error,
          ),
          onChanged: (reason) => setState(() {
            _reason = reason;
            _error = null;
          }),
        ),
        actions: [
          TextButton(
            onPressed: _sending ? null : () => Navigator.of(context).pop(),
            child: const Text('Hủy'),
          ),
          FilledButton(
            onPressed: _sending || _reason.trim().isEmpty ? null : _send,
            child: Text(_sending ? 'Đang gửi…' : 'Gửi báo cáo'),
          ),
        ],
      ),
    );
  }
}

Future<void> _signIn(BuildContext context, AuthSession session) =>
    showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (context) => DemoAuthDialog(
        title: 'Đăng nhập thử',
        failureMessage: 'Đăng nhập thất bại. Hãy chọn lại tài khoản.',
        onVerify: session.signIn,
      ),
    );

class _CommunityComposer extends StatefulWidget {
  const _CommunityComposer({required this.community, this.draft});

  final CommunityApi community;
  final CommunityPost? draft;

  static Future<CommunityPost?> open(
    BuildContext context,
    CommunityApi community, [
    CommunityPost? draft,
  ]) => Navigator.of(context).push<CommunityPost>(
    MaterialPageRoute(
      builder: (context) =>
          _CommunityComposer(community: community, draft: draft),
    ),
  );

  @override
  State<_CommunityComposer> createState() => _CommunityComposerState();
}

class _CommunityComposerState extends State<_CommunityComposer> {
  late final _id = widget.draft?.id ?? const Uuid().v4();
  late final _title = TextEditingController(text: widget.draft?.title);
  late final _body = TextEditingController(text: widget.draft?.body);
  late final _link = TextEditingController(text: widget.draft?.linkUrl);
  late CommunityPost? _draft = widget.draft;
  ({Uint8List bytes, String name})? _image;
  bool _removeImage = false;
  bool _preview = false;
  bool _busy = false;
  bool _picking = false;
  String? _message;

  bool get _blocked => _busy || _picking || !widget.community.signedIn;
  bool get _hasStoredImage => !_removeImage && (_draft?.hasImage ?? false);

  @override
  void dispose() {
    _title.dispose();
    _body.dispose();
    _link.dispose();
    super.dispose();
  }

  Future<void> _pickImage() async {
    setState(() {
      _picking = true;
      _message = null;
    });
    try {
      final file = await FilePicker.pickFile(
        type: FileType.custom,
        allowedExtensions: ['jpg', 'jpeg', 'png'],
      );
      if (file == null) return;
      final length = await file.length();
      if (length != null && length > CommunityApi.maxImageBytes) {
        throw const FormatException();
      }
      final bytes = await file.readAsBytes();
      if (bytes.isEmpty || bytes.length > CommunityApi.maxImageBytes) {
        throw const FormatException();
      }
      if (!mounted) return;
      setState(() {
        _image = (bytes: bytes, name: file.name);
        _removeImage = false;
      });
    } on FormatException {
      if (mounted) setState(() => _message = 'Chọn một ảnh tối đa 5 MiB.');
    } catch (_) {
      if (mounted) {
        setState(() => _message = 'Không thể đọc ảnh. Hãy chọn lại.');
      }
    } finally {
      if (mounted) setState(() => _picking = false);
    }
  }

  void _showPreview() {
    final link = _link.text.trim();
    final url = Uri.tryParse(link);
    final validLink =
        url != null &&
        (url.scheme == 'http' || url.scheme == 'https') &&
        url.hasAuthority &&
        url.host.isNotEmpty &&
        url.userInfo.isEmpty &&
        !RegExp(r'[\s\\]').hasMatch(link);
    setState(() {
      if (_title.text.trim().isEmpty || _body.text.trim().isEmpty) {
        _message = 'Nhập tiêu đề và nội dung trước khi xem trước.';
      } else if (link.isNotEmpty && !validLink) {
        _message = 'Nhập liên kết HTTP hoặc HTTPS hợp lệ.';
      } else {
        _message = null;
        _preview = true;
      }
    });
  }

  Future<void> _save({required bool submit}) async {
    setState(() {
      _busy = true;
      _message = null;
    });
    try {
      final community = widget.community;
      CommunityPost post;
      try {
        post = await community.save(
          _id,
          title: _title.text,
          body: _body.text,
          link: _link.text,
        );
        if (post.status == CommunityStatus.draft) {
          if (_image case final image?) {
            await community.upload(_id, image.bytes, image.name);
          } else if (_removeImage) {
            await community.removeImage(_id);
          }
          post = await (submit ? community.submit(_id) : community.read(_id));
        }
      } on DioException catch (error) {
        if (_statusCode(error) != 409) rethrow;
        post = await community.read(_id);
      }
      if (!mounted) return;
      if (post.status != CommunityStatus.draft) {
        Navigator.of(context).pop(post);
      } else {
        setState(() {
          _draft = post;
          _image = null;
          _removeImage = false;
          _message = 'Đã lưu bản nháp.';
        });
      }
    } catch (error) {
      if (mounted) setState(() => _message = _saveError(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _saveError(Object error) {
    if (_statusCode(error) == 401) return 'Phiên đăng nhập đã hết hạn.';
    if (_statusCode(error) == 413) {
      return 'Ảnh phải có dung lượng tối đa 5 MiB.';
    }
    final data = error is DioException ? error.response?.data : null;
    if (_statusCode(error) == 400 && data is Map && data['message'] is String) {
      return data['message'] as String;
    }
    return 'Không thể lưu bài. Hãy thử lại.';
  }

  Widget? _imagePreview() {
    if (_image case final image?) return _Photo(bytes: image.bytes);
    if (_hasStoredImage) {
      return _StoredImage(community: widget.community, post: _draft!);
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: widget.community.session,
      builder: (context, _) => PopScope(
        canPop: !_busy,
        child: BrowseScreen(
          title: _preview ? 'Xem trước bài' : 'Soạn bài',
          children: [
            if (_preview) ...[
              _PostContent(
                title: _title.text.trim(),
                author: widget.community.session.account?.displayName ?? '',
                body: _body.text.trim(),
                link: _link.text.trim(),
                image: _imagePreview(),
              ),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: _blocked ? null : () => _save(submit: true),
                child: const Text('Gửi duyệt'),
              ),
              TextButton(
                onPressed: _blocked
                    ? null
                    : () => setState(() {
                        _preview = false;
                        _message = null;
                      }),
                child: const Text('Sửa tiếp'),
              ),
            ] else
              ..._editor(),
            if (_busy || _picking) const LinearProgressIndicator(),
            if (_message case final message?) Text(message),
          ],
        ),
      ),
    );
  }

  List<Widget> _editor() {
    final image = _imagePreview();
    return [
      TextField(
        controller: _title,
        enabled: !_blocked,
        maxLength: 120,
        decoration: const InputDecoration(labelText: 'Tiêu đề'),
      ),
      TextField(
        controller: _body,
        enabled: !_blocked,
        minLines: 3,
        maxLines: 6,
        maxLength: 5000,
        decoration: const InputDecoration(labelText: 'Nội dung'),
      ),
      TextField(
        controller: _link,
        enabled: !_blocked,
        keyboardType: TextInputType.url,
        maxLength: 2048,
        decoration: const InputDecoration(labelText: 'Liên kết (tùy chọn)'),
      ),
      const SizedBox(height: 12),
      ?image,
      Wrap(
        spacing: 8,
        children: [
          OutlinedButton(
            onPressed: _blocked ? null : _pickImage,
            child: Text(image == null ? 'Chọn ảnh' : 'Đổi ảnh'),
          ),
          if (image != null)
            TextButton(
              onPressed: _blocked
                  ? null
                  : () => setState(() {
                      _image = null;
                      _removeImage = _draft?.hasImage ?? false;
                      _message = null;
                    }),
              child: const Text('Bỏ ảnh'),
            ),
        ],
      ),
      const Text('JPG hoặc PNG, tối đa 5 MiB.'),
      const SizedBox(height: 16),
      Wrap(
        spacing: 8,
        children: [
          OutlinedButton(
            onPressed: _blocked ? null : () => _save(submit: false),
            child: const Text('Lưu bản nháp'),
          ),
          FilledButton(
            onPressed: _blocked ? null : _showPreview,
            child: const Text('Xem trước'),
          ),
        ],
      ),
    ];
  }
}

class _PostContent extends StatelessWidget {
  const _PostContent({
    required this.title,
    required this.author,
    required this.body,
    required this.link,
    required this.image,
  });

  final String title;
  final String author;
  final String body;
  final String? link;
  final Widget? image;

  @override
  Widget build(BuildContext context) {
    final url = Uri.tryParse(link ?? '');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(title, style: Theme.of(context).textTheme.headlineSmall),
        Text(author),
        const SizedBox(height: 12),
        if (body.isNotEmpty) Text(body),
        if (image case final photo?) ...[const SizedBox(height: 12), photo],
        if (url != null && url.hasAuthority)
          TextButton.icon(
            onPressed: () async {
              try {
                if (await launchUrl(url)) return;
              } catch (_) {
                // The browser or system can reject the launch.
              }
              if (!context.mounted) return;
              ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(content: Text('Không thể mở liên kết.')),
              );
            },
            icon: const Icon(Icons.open_in_new),
            label: Text(
              url.toString(),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
            ),
          ),
      ],
    );
  }
}

class _StoredImage extends StatefulWidget {
  const _StoredImage({required this.community, required this.post});

  final CommunityApi community;
  final CommunityPost post;

  @override
  State<_StoredImage> createState() => _StoredImageState();
}

class _StoredImageState extends State<_StoredImage> {
  late Future<Uint8List> _request = widget.community.image(widget.post);

  @override
  void didUpdateWidget(_StoredImage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.post != widget.post) {
      _request = widget.community.image(widget.post);
    }
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<Uint8List>(
    future: _request,
    builder: (context, snapshot) {
      if (snapshot.connectionState != ConnectionState.done) {
        return const LinearProgressIndicator();
      }
      return snapshot.hasError
          ? const Text('Không thể tải ảnh.')
          : _Photo(bytes: snapshot.requireData);
    },
  );
}

class _Photo extends StatelessWidget {
  const _Photo({required this.bytes});

  final Uint8List bytes;

  @override
  Widget build(BuildContext context) => ConstrainedBox(
    constraints: const BoxConstraints(maxHeight: 320),
    child: Image.memory(
      bytes,
      semanticLabel: 'Ảnh đính kèm',
      fit: BoxFit.contain,
      errorBuilder: (context, error, stackTrace) =>
          const Text('Không thể hiển thị ảnh.'),
    ),
  );
}

int? _statusCode(Object? error) =>
    error is DioException ? error.response?.statusCode : null;
