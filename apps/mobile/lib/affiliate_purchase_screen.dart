import 'package:dio/dio.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import 'account_panel.dart';
import 'auth_session.dart';
import 'browse_screen.dart';
import 'points_wallet_screen.dart';
import 'share_inbox.dart';

class AffiliatePurchaseScreen extends StatefulWidget {
  const AffiliatePurchaseScreen({
    super.key,
    required this.api,
    required this.session,
    this.offerId,
    this.shareOpenId,
    this.sharedText,
  });

  final Dio api;
  final AuthSession session;
  final String? offerId;
  final String? shareOpenId;
  final String? sharedText;

  static String location({String? offerId, String? shareOpenId}) {
    final params = <String, String>{
      'offer': ?offerId,
      'shareOpen': ?shareOpenId,
    };
    return Uri(
      path: '/purchase',
      queryParameters: params.isEmpty ? null : params,
    ).toString();
  }

  static void open(
    BuildContext context, {
    String? offerId,
    String? shareOpenId,
  }) {
    Navigator.of(context).pushNamed<void>(
      location(offerId: offerId, shareOpenId: shareOpenId),
    );
  }

  @override
  State<AffiliatePurchaseScreen> createState() =>
      _AffiliatePurchaseScreenState();
}

class _AffiliatePurchaseScreenState extends State<AffiliatePurchaseScreen> {
  final _link = TextEditingController();
  _PurchasePreview? _preview;
  _AffiliateClick? _click;
  String? _simulatedOrderMessage;
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    final sharedText = widget.sharedText;
    if (sharedText == null) {
      if (widget.offerId != null) _loadPreview();
      return;
    }
    final url = sharedWebUrl(sharedText);
    if (url == null) {
      _error = 'Nội dung chia sẻ không có link web hợp lệ.';
      return;
    }
    _link.text = url;
    _loadPreview();
  }

  @override
  void dispose() {
    _link.dispose();
    super.dispose();
  }

  Future<void> _loadPreview() {
    if (_busy) return Future.value();
    final offerId = widget.offerId;
    final source = offerId == null
        ? {'url': _link.text.trim()}
        : {'offerId': offerId};
    _preview = null;
    return _run(
      () async {
        final response = await widget.api.post<Map<String, dynamic>>(
          '/affiliate/preview',
          data: source,
        );
        return _PurchasePreview(source, response.data!);
      },
      (preview) => _preview = preview,
      'Không thể xem trước link. Hãy thử lại.',
    );
  }

  Future<void> _confirm(_PurchasePreview preview) {
    return _run(
      () async {
        final response = await widget.session.authorized(
          (options) => widget.api.post<Map<String, dynamic>>(
            '/affiliate/clicks',
            data: {
              ...preview.source,
              'requestId': preview.requestId,
              'expectedProductUrl': preview.productUrl,
              'shareOpenId': ?widget.shareOpenId,
            },
            options: options,
          ),
        );
        return _AffiliateClick(response.data!);
      },
      (click) => _click = click,
      'Không thể xác nhận lượt nhấp. Hãy thử lại.',
    );
  }

  Future<void> _simulateOrder(_AffiliateClick click, String scenario) {
    _simulatedOrderMessage = null;
    return _run(
      () async {
        final response = await widget.session.authorized(
          (options) => widget.api.post<Map<String, dynamic>>(
            '/affiliate/clicks/${click.id}/mock-orders',
            data: {'scenario': scenario},
            options: options,
          ),
        );
        final order = response.data!;
        if (order['matched'] == false) {
          return 'Đơn không khớp lượt nhấp. Ví điểm giữ nguyên.';
        }
        if (scenario == 'matched-multi-line') {
          return 'Đã ghi nhận đơn hai dòng. Xem từng dòng trong Ví điểm.';
        }
        return switch (order['status']) {
          'approved' => 'Đơn đã được duyệt điểm.',
          'rejected' => 'Đơn đã bị từ chối điểm.',
          'returned' => 'Dòng đơn đã được hoàn.',
          _ => 'Đã ghi nhận đơn và điểm chờ duyệt.',
        };
      },
      (message) => _simulatedOrderMessage = message,
      'Không thể mô phỏng đơn. Hãy thử lại.',
    );
  }

  Future<void> _run<T>(
    Future<T> Function() action,
    ValueChanged<T> save,
    String fallback,
  ) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final result = await action();
      if (mounted) setState(() => save(result));
    } catch (error) {
      if (mounted) setState(() => _error = _message(error, fallback));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _message(Object error, String fallback) {
    if (error is DioException) {
      final status = error.response?.statusCode ?? 0;
      if (status == 401) {
        return 'Phiên đã hết hạn. Hãy đăng nhập lại.';
      }
      final data = error.response?.data;
      if (status >= 400 &&
          status < 500 &&
          data is Map &&
          data['message'] is String) {
        return data['message'] as String;
      }
    }
    return fallback;
  }

  Future<bool> _open(String path, LaunchMode mode) async {
    final uri = Uri.parse(widget.api.options.baseUrl).resolve(path);
    try {
      return await launchUrl(uri, mode: mode);
    } catch (_) {
      return false;
    }
  }

  Future<void> _openDestination(
    _AffiliateClick click, {
    required bool web,
  }) async {
    if (_error != null) setState(() => _error = null);
    if (!web && await _open(click.mockPath, LaunchMode.platformDefault)) return;
    if (await _open(click.webPath, LaunchMode.externalApplication)) return;
    if (mounted) {
      setState(() => _error = 'Không thể mở trang đích trên thiết bị này.');
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: widget.session,
      builder: (context, _) => BrowseScreen(
        title: 'Tạo lượt mua giả lập',
        children: [
          ..._content(context),
          if (_busy) ...[
            if (_click != null)
              const Text('Đang mô phỏng đơn…')
            else
              Text(_preview == null ? 'Đang xem trước…' : 'Đang xác nhận…'),
            const LinearProgressIndicator(),
          ],
          if (_error case final error?) ...[
            const SizedBox(height: 8),
            Text(
              error,
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
          ],
        ],
      ),
    );
  }

  List<Widget> _content(BuildContext context) {
    if (_click case final click?) {
      return [
        Text(
          'Đã tạo lượt nhấp',
          style: Theme.of(context).textTheme.headlineSmall,
        ),
        Text(click.marketplaceName),
        SelectableText('Mã lượt nhấp ${click.id}'),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: () => _openDestination(click, web: false),
          child: const Text('Mở trang đích mô phỏng'),
        ),
        OutlinedButton(
          onPressed: () => _openDestination(click, web: true),
          child: const Text('Mở web dự phòng'),
        ),
        if (widget.session.status == SessionStatus.ready &&
            widget.session.account != null) ...[
          const SizedBox(height: 16),
          OutlinedButton(
            onPressed: _busy ? null : () => _simulateOrder(click, 'matched'),
            child: const Text('Mô phỏng đơn khớp'),
          ),
          OutlinedButton(
            onPressed: _busy ? null : () => _simulateOrder(click, 'unmatched'),
            child: const Text('Mô phỏng đơn không khớp'),
          ),
          OutlinedButton(
            onPressed: _busy
                ? null
                : () => _simulateOrder(click, 'matched-multi-line'),
            child: const Text('Mô phỏng đơn khớp hai dòng'),
          ),
          if (_simulatedOrderMessage case final message?) ...[
            Text(message),
            TextButton(
              onPressed: () =>
                  Navigator.of(context)
                      .pushNamed<void>(PointsWalletScreen.route),
              child: const Text('Mở Ví điểm'),
            ),
          ],
        ],
        TextButton(
          onPressed: _busy
              ? null
              : () {
                  setState(() {
                    _click = null;
                    _preview = null;
                    _error = null;
                    _simulatedOrderMessage = null;
                  });
                  if (widget.offerId != null) _loadPreview();
                },
          child: const Text('Tạo lượt khác'),
        ),
      ];
    }

    final pastedLink = widget.offerId == null;
    final preview = _preview;
    return [
      if (widget.shareOpenId != null) ...[
        const Text('Đang mua qua liên kết chia sẻ deal'),
        const SizedBox(height: 8),
      ],
      if (pastedLink)
        TextField(
          controller: _link,
          enabled: !_busy,
          keyboardType: TextInputType.url,
          textInputAction: TextInputAction.go,
          autocorrect: false,
          decoration: const InputDecoration(
            labelText: 'Link sản phẩm',
            border: OutlineInputBorder(),
          ),
          onSubmitted: (_) => _loadPreview(),
          onChanged: (_) {
            if (_preview != null || _error != null) {
              setState(() {
                _preview = null;
                _error = null;
              });
            }
          },
        ),
      if (pastedLink || !_busy)
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton(
            onPressed: _busy ? null : _loadPreview,
            child: Text(preview == null ? 'Xem trước' : 'Xem trước lại'),
          ),
        ),
      if (preview != null) ...[
        Text(
          'Sàn ${preview.marketplaceName}',
          style: Theme.of(context).textTheme.titleLarge,
        ),
        if (preview.offerTitle case final title?) Text(title),
        SelectableText(preview.productUrl),
        const SizedBox(height: 16),
        if (widget.session.account == null) ...[
          const Text('Đăng nhập để xác nhận lượt nhấp.'),
          AccountPanel(session: widget.session),
        ] else
          FilledButton(
            onPressed: _busy || widget.session.status != SessionStatus.ready
                ? null
                : () => _confirm(preview),
            child: const Text('Xác nhận'),
          ),
      ],
    ];
  }
}

class _PurchasePreview {
  _PurchasePreview(this.source, Map<String, dynamic> json)
    : marketplaceName = json['marketplaceName'] as String,
      productUrl = json['productUrl'] as String,
      offerTitle = json['offerTitle'] as String?,
      requestId = json['requestId'] as String;

  final Map<String, String> source;
  final String marketplaceName;
  final String productUrl;
  final String? offerTitle;
  final String requestId;
}

class _AffiliateClick {
  _AffiliateClick(Map<String, dynamic> json)
    : id = json['id'] as String,
      marketplaceName = json['marketplaceName'] as String,
      mockPath = json['mockPath'] as String,
      webPath = json['webPath'] as String;

  final String id;
  final String marketplaceName;
  final String mockPath;
  final String webPath;
}
