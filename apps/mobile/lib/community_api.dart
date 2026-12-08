import 'dart:typed_data';

import 'package:dio/dio.dart';

import 'auth_session.dart';

enum CommunityStatus {
  draft('Bản nháp'),
  pending('Chờ duyệt'),
  published('Công khai'),
  hidden('Đã ẩn');

  const CommunityStatus(this.label);

  final String label;
}

class CommunityPost {
  const CommunityPost({
    required this.id,
    required this.authorName,
    required this.title,
    required this.body,
    required this.linkUrl,
    required this.status,
    required this.hasImage,
    this.interactions,
  });

  factory CommunityPost.fromJson(Map<String, dynamic> data) => CommunityPost(
    id: data['id'] as String,
    authorName: data['authorName'] as String,
    title: data['title'] as String,
    body: data['body'] as String,
    linkUrl: data['linkUrl'] as String?,
    status: CommunityStatus.values.byName(data['status'] as String),
    hasImage: data['hasImage'] as bool,
    interactions: switch (data['interactions']) {
      final Map<String, dynamic> interactions => PostInteractions.fromJson(
        interactions,
      ),
      _ => null,
    },
  );

  final String id;
  final String authorName;
  final String title;
  final String body;
  final String? linkUrl;
  final CommunityStatus status;
  final bool hasImage;
  final PostInteractions? interactions;

  static const feedRoute = '/community';
  static const _path = '/community/posts';

  static String route(String id) => '$_path/${Uri.encodeComponent(id)}';
}

class PostInteractions {
  const PostInteractions({
    required this.score,
    required this.viewerVote,
    required this.saved,
    required this.comments,
  });

  factory PostInteractions.fromJson(Map<String, dynamic> data) =>
      PostInteractions(
        score: data['score'] as int,
        viewerVote: data['viewerVote'] as int,
        saved: data['saved'] as bool,
        comments: (data['comments'] as List)
            .cast<Map<String, dynamic>>()
            .map(
              (comment) => (
                authorName: comment['authorName'] as String,
                body: comment['body'] as String,
              ),
            )
            .toList(),
      );

  final int score;
  final int viewerVote;
  final bool saved;
  final List<({String authorName, String body})> comments;
}

class CommunityApi {
  const CommunityApi(this._api, this.session);

  final Dio _api;
  final AuthSession session;

  static const maxImageBytes = 5 * 1024 * 1024;

  bool get signedIn =>
      session.status == SessionStatus.ready && session.account != null;

  Future<List<CommunityPost>> feed() async =>
      _posts(await _api.get<Map<String, dynamic>>(CommunityPost._path));

  Future<List<CommunityPost>> mine() async => _posts(
    await session.authorized(
      (options) => _api.get<Map<String, dynamic>>(
        '${CommunityPost._path}/mine',
        options: options,
      ),
    ),
  );

  Future<List<CommunityPost>> saved() async => _posts(
    await session.authorized(
      (options) => _api.get<Map<String, dynamic>>(
        '${CommunityPost._path}/saved',
        options: options,
      ),
    ),
  );

  Future<CommunityPost> read(String id) async => _post(
    await _asViewer(
      (options) => _api.get<Map<String, dynamic>>(
        CommunityPost.route(id),
        options: options,
      ),
    ),
  );

  Future<void> setVote(String id, int value) =>
      _putInteraction(id, 'vote', {'value': value});

  Future<void> setBookmark(String id, bool saved) =>
      _putInteraction(id, 'bookmark', {'saved': saved});

  Future<void> addComment(String id, String commentId, String body) =>
      _putInteraction(id, 'comments/$commentId', {'body': body});

  Future<void> report(String id, String reason) => session.authorized(
    (options) => _api.post<void>(
      '${CommunityPost.route(id)}/reports',
      data: {'reason': reason},
      options: options,
    ),
  );

  Future<void> _putInteraction(
    String id,
    String action,
    Map<String, Object> data,
  ) => session.authorized(
    (options) => _api.put<void>(
      '${CommunityPost.route(id)}/$action',
      data: data,
      options: options,
    ),
  );

  Future<String> sharePath(String id) async {
    final response = await _api.get<Map<String, dynamic>>(
      '${CommunityPost.route(id)}/share',
    );
    return response.data!['path'] as String;
  }

  Future<Uint8List> image(CommunityPost post) async {
    final path = '${CommunityPost.route(post.id)}/image';
    Future<Response<Uint8List>> read(Options options) => _api.get<Uint8List>(
      path,
      options: options.copyWith(responseType: ResponseType.bytes),
    );
    final response = post.status == CommunityStatus.published
        ? await read(Options())
        : await session.authorized(read);
    return response.data!;
  }

  Future<CommunityPost> save(
    String id, {
    required String title,
    required String body,
    required String link,
  }) async => _post(
    await session.authorized(
      (options) => _api.put<Map<String, dynamic>>(
        CommunityPost.route(id),
        data: {'title': title, 'body': body, 'linkUrl': link},
        options: options,
      ),
    ),
  );

  Future<void> upload(String id, Uint8List bytes, String name) =>
      session.authorized(
        (options) => _api.put<void>(
          '${CommunityPost.route(id)}/image',
          data: FormData.fromMap({
            'image': MultipartFile.fromBytes(bytes, filename: name),
          }),
          options: options,
        ),
      );

  Future<void> removeImage(String id) => session.authorized(
    (options) =>
        _api.delete<void>('${CommunityPost.route(id)}/image', options: options),
  );

  Future<CommunityPost> submit(String id) async => _post(
    await session.authorized(
      (options) => _api.post<Map<String, dynamic>>(
        '${CommunityPost.route(id)}/submit',
        options: options,
      ),
    ),
  );

  Future<T> _asViewer<T>(Future<T> Function(Options) request) =>
      signedIn ? session.authorized(request) : request(Options());

  static CommunityPost _post(Response<Map<String, dynamic>> response) =>
      CommunityPost.fromJson(response.data!);

  static List<CommunityPost> _posts(Response<Map<String, dynamic>> response) =>
      (response.data!['posts'] as List)
          .cast<Map<String, dynamic>>()
          .map(CommunityPost.fromJson)
          .toList();
}
