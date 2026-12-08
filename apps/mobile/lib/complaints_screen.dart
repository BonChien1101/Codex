import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import 'auth_session.dart';
import 'browse_screen.dart';

typedef ComplaintOrder = ({String marketplaceId, String orderNumber});
typedef ComplaintGift = ({String id, String title});
typedef _Evidence = ({String name, Uint8List bytes});

const _endpoint = '/order-complaints';

class ComplaintsScreen extends StatelessWidget {
  const ComplaintsScreen({
    super.key,
    required this.api,
    required this.session,
    this.creating = false,
    this.order,
    this.gift,
    this.caseId,
  });

  static const route = _endpoint;
  static const createRoute = '$_endpoint/new';

  final Dio api;
  final AuthSession session;
  final bool creating;
  final ComplaintOrder? order;
  final ComplaintGift? gift;
  final String? caseId;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: session,
    builder: (context, _) {
      final account = session.account;
      if (account == null || session.status != SessionStatus.ready) {
        return const BrowseScreen(
          title: 'Khiếu nại',
          children: [Text('Đăng nhập để gửi và theo dõi khiếu nại.')],
        );
      }
      final client = _ComplaintClient(api, session);
      if (creating) {
        return _ComplaintForm(
          key: ObjectKey(account),
          client: client,
          order: order,
          gift: gift,
        );
      }
      return _ComplaintHistory(
        key: ObjectKey(account),
        client: client,
        caseId: caseId,
      );
    },
  );
}

class _ComplaintClient {
  const _ComplaintClient(this.api, this.session);

  final Dio api;
  final AuthSession session;

  Future<Map<String, dynamic>> read(String path) async {
    final response = await session.authorized(
      (options) => api.get<Map<String, dynamic>>(path, options: options),
    );
    return response.data!;
  }

  Future<Map<String, dynamic>> upload(
    String path,
    Map<String, dynamic> fields,
    _Evidence evidence,
  ) async {
    final response = await session.authorized(
      (options) => api.post<Map<String, dynamic>>(
        path,
        data: FormData.fromMap({
          ...fields,
          'fileName': evidence.name,
          'evidence': MultipartFile.fromBytes(
            evidence.bytes,
            filename: 'evidence',
          ),
        }),
        options: options.copyWith(sendTimeout: const Duration(seconds: 15)),
      ),
    );
    return response.data!;
  }

  Future<Uint8List> evidence(String caseId, String id) async {
    final response = await session.authorized(
      (options) => api.get<List<int>>(
        '$_endpoint/$caseId/evidence/$id',
        options: options.copyWith(responseType: ResponseType.bytes),
      ),
    );
    return Uint8List.fromList(response.data!);
  }
}

class _ComplaintHistory extends StatefulWidget {
  const _ComplaintHistory({super.key, required this.client, this.caseId});

  final _ComplaintClient client;
  final String? caseId;

  @override
  State<_ComplaintHistory> createState() => _ComplaintHistoryState();
}

class _ComplaintHistoryState extends State<_ComplaintHistory> {
  late Future<Map<String, dynamic>> _data = _load();
  bool _readingEvidence = false;

  Future<Map<String, dynamic>> _load() => widget.client.read(
    widget.caseId == null ? _endpoint : '$_endpoint/${widget.caseId}',
  );

  void _refresh() {
    setState(() {
      _data = _load();
    });
  }

  Future<void> _newComplaint() async {
    await Navigator.of(context).pushNamed<void>(ComplaintsScreen.createRoute);
    if (mounted) _refresh();
  }

  Future<void> _openEvidence(Map<String, dynamic> evidence) async {
    setState(() => _readingEvidence = true);
    try {
      final bytes = await widget.client.evidence(
        widget.caseId!,
        evidence['id'] as String,
      );
      if (!mounted) return;
      final name = evidence['fileName'] as String;
      final type = evidence['contentType'] as String;
      if (type.startsWith('image/')) {
        await showDialog<void>(
          context: context,
          builder: (context) => AlertDialog(
            title: Text(name),
            content: SizedBox(
              width: 480,
              height: 320,
              child: InteractiveViewer(
                child: Image.memory(
                  bytes,
                  fit: BoxFit.contain,
                  errorBuilder: (context, error, stack) =>
                      const Center(child: Text('Không thể hiển thị ảnh.')),
                ),
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(context).pop(),
                child: const Text('Đóng'),
              ),
            ],
          ),
        );
      } else {
        await FilePicker.saveFile(fileName: name, bytes: bytes, mimeType: type);
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Không thể mở minh chứng. Hãy thử lại.'),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _readingEvidence = false);
    }
  }

  @override
  Widget build(BuildContext context) => FutureBuilder(
    future: _data,
    builder: (context, snapshot) {
      final loading = snapshot.connectionState == ConnectionState.waiting;
      final data = snapshot.data;
      final list = widget.caseId == null;
      return BrowseScreen(
        title: list ? 'Khiếu nại' : 'Chi tiết khiếu nại',
        actions: [
          IconButton(
            tooltip: 'Làm mới khiếu nại',
            onPressed: loading ? null : _refresh,
            icon: const Icon(Icons.refresh),
          ),
        ],
        children: [
          if (list)
            Align(
              alignment: Alignment.centerLeft,
              child: FilledButton(
                onPressed: _newComplaint,
                child: const Text('Gửi khiếu nại đơn'),
              ),
            ),
          if (loading || _readingEvidence) const LinearProgressIndicator(),
          if (snapshot.hasError && !loading) ...[
            Text(_errorMessage(snapshot.error, 'Không thể tải khiếu nại.')),
            TextButton(onPressed: _refresh, child: const Text('Thử lại')),
          ] else if (data != null)
            ...(list ? _caseList(data) : _caseDetails(data)),
        ],
      );
    },
  );

  List<Widget> _caseList(Map<String, dynamic> data) {
    final cases = (data['complaints'] as List).cast<Map<String, dynamic>>();
    return [
      const SizedBox(height: 16),
      if (cases.isEmpty) const Text('Chưa có hồ sơ khiếu nại.'),
      for (final complaint in cases)
        Card(
          child: ListTile(
            title: Text(
              '${complaint['code']} · ${complaint['giftTitle'] ?? complaint['marketplaceName']}',
            ),
            subtitle: Text(
              [
                if (complaint['orderNumber'] case final String number) number,
                _statusLabel(complaint['status']),
              ].join('\n'),
            ),
            trailing: const Icon(Icons.chevron_right),
            onTap: () async {
              await Navigator.of(context)
                  .pushNamed<void>('$_endpoint/${complaint['id']}');
              if (mounted) _refresh();
            },
          ),
        ),
    ];
  }

  List<Widget> _caseDetails(Map<String, dynamic> data) {
    final heading = Theme.of(context).textTheme.titleLarge;
    final decision = data['decision'] as Map<String, dynamic>?;
    final adjustment = decision?['adjustment'] as Map<String, dynamic>?;
    return [
      SelectionArea(child: Text('Mã hồ sơ ${data['code']}', style: heading)),
      if (data['kind'] == 'gift')
        Text('Quà · ${data['giftTitle']}')
      else ...[
        Text('${data['marketplaceName']} · Đơn ${data['orderNumber']}'),
        Text(
          'Ngày đặt hàng ${_formatDate(DateTime.parse(data['orderedOn'] as String))}',
        ),
        Text(data['matched'] == true ? 'Đã khớp đơn' : 'Chưa khớp đơn'),
      ],
      if (decision != null) ...[
        const SizedBox(height: 16),
        Text('Kết luận', style: heading),
        Text(
          decision['outcome'] == 'approved'
              ? 'Chấp nhận khiếu nại'
              : 'Từ chối khiếu nại',
        ),
        Text(decision['message'] as String),
        if (adjustment != null)
          Text('Bút toán điều chỉnh +${adjustment['points']} điểm khả dụng'),
      ],
      const SizedBox(height: 24),
      Text('Lịch sử trạng thái', style: heading),
      for (final event
          in (data['history'] as List).cast<Map<String, dynamic>>())
        ListTile(
          title: Text(_statusLabel(event['status'])),
          subtitle: Text(
            [
              _formatTime(DateTime.parse(event['at'] as String).toLocal()),
              if (event['note'] case final String note when note.isNotEmpty)
                switch (event['actorName']) {
                  final String actor when actor.isNotEmpty =>
                    'Phản hồi hỗ trợ ($actor): $note',
                  _ => 'Phản hồi hỗ trợ: $note',
                },
            ].join('\n'),
          ),
        ),
      const SizedBox(height: 16),
      Text('Minh chứng', style: heading),
      for (final evidence
          in (data['evidence'] as List).cast<Map<String, dynamic>>())
        ListTile(
          leading: const Icon(Icons.attach_file),
          title: Text(evidence['fileName'] as String),
          trailing: Icon(
            evidence['contentType'] == 'video/mp4'
                ? Icons.download
                : Icons.visibility,
          ),
          onTap: _readingEvidence ? null : () => _openEvidence(evidence),
        ),
      if (data['status'] == 'evidence_requested')
        _SupplementEvidence(
          client: widget.client,
          caseId: widget.caseId!,
          maxBytes: data['evidenceMaxBytes'] as int,
          onSent: (detail) {
            setState(() {
              _data = Future.value(detail);
            });
          },
        ),
    ];
  }
}

class _SupplementEvidence extends StatefulWidget {
  const _SupplementEvidence({
    required this.client,
    required this.caseId,
    required this.maxBytes,
    required this.onSent,
  });

  final _ComplaintClient client;
  final String caseId;
  final int maxBytes;
  final ValueChanged<Map<String, dynamic>> onSent;

  @override
  State<_SupplementEvidence> createState() => _SupplementEvidenceState();
}

class _SupplementEvidenceState extends State<_SupplementEvidence> {
  _Evidence? _evidence;
  String? _requestId;
  String? _error;
  bool _busy = false;

  Future<void> _pick() async {
    setState(() => _busy = true);
    try {
      final evidence = await _pickEvidence(widget.maxBytes);
      if (evidence == null || !mounted) return;
      setState(() {
        _evidence = evidence;
        _requestId = null;
        _error = null;
      });
    } catch (error) {
      if (mounted) setState(() => _error = _pickError(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _send() async {
    final requestId = _requestId ??= const Uuid().v4();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final detail = await widget.client.upload(
        '$_endpoint/${widget.caseId}/evidence',
        {'requestId': requestId},
        _evidence!,
      );
      if (mounted) {
        setState(() {
          _evidence = null;
          _requestId = null;
        });
        widget.onSent(detail);
      }
    } catch (error) {
      if (mounted) setState(() => _error = _uploadError(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    spacing: 8,
    children: [
      const Text('Hỗ trợ yêu cầu bổ sung minh chứng cho hồ sơ này.'),
      OutlinedButton.icon(
        onPressed: _busy ? null : _pick,
        icon: const Icon(Icons.attach_file),
        label: const Text('Chọn minh chứng bổ sung'),
      ),
      Text(_evidence?.name ?? _evidenceHint),
      if (_error case final message?)
        Text(
          message,
          style: TextStyle(color: Theme.of(context).colorScheme.error),
        ),
      if (_busy) const LinearProgressIndicator(),
      FilledButton(
        onPressed: _busy || _evidence == null ? null : _send,
        child: const Text('Gửi minh chứng bổ sung'),
      ),
    ],
  );
}

class _ComplaintForm extends StatefulWidget {
  const _ComplaintForm({
    super.key,
    required this.client,
    this.order,
    this.gift,
  });

  final _ComplaintClient client;
  final ComplaintOrder? order;
  final ComplaintGift? gift;

  @override
  State<_ComplaintForm> createState() => _ComplaintFormState();
}

class _ComplaintFormState extends State<_ComplaintForm> {
  late final _order = TextEditingController(text: widget.order?.orderNumber);
  late String? _marketplace = widget.order?.marketplaceId;
  late Future<Map<String, dynamic>> _policies = _loadPolicies();
  DateTime? _orderedOn;
  _Evidence? _evidence;
  bool _picking = false;
  bool _sending = false;
  bool _simulateFailure = false;
  bool _canRetry = false;
  String? _requestId;
  String? _error;

  Future<Map<String, dynamic>> _loadPolicies() =>
      widget.client.read('$_endpoint/policies');

  @override
  void dispose() {
    _order.dispose();
    super.dispose();
  }

  void _draftChanged() {
    _requestId = null;
    _canRetry = false;
    _error = null;
  }

  Future<void> _chooseDate(DateTime today) async {
    final date = await showDatePicker(
      context: context,
      initialDate: _orderedOn ?? today,
      firstDate: DateTime(today.year - 1),
      lastDate: today,
    );
    if (date == null || !mounted) return;
    setState(() {
      _orderedOn = date;
      _draftChanged();
    });
  }

  Future<void> _chooseEvidence(int maxBytes) async {
    setState(() => _picking = true);
    try {
      final evidence = await _pickEvidence(maxBytes);
      if (evidence == null || !mounted) return;
      setState(() {
        _evidence = evidence;
        _draftChanged();
      });
    } catch (error) {
      if (mounted) setState(() => _error = _pickError(error));
    } finally {
      if (mounted) setState(() => _picking = false);
    }
  }

  Future<void> _send() async {
    final evidence = _evidence!;
    final gift = widget.gift;
    final fail = _simulateFailure;
    final requestId = _requestId ??= const Uuid().v4();
    setState(() {
      _sending = true;
      _error = null;
      _simulateFailure = false;
    });
    try {
      final detail = await widget.client.upload(
        gift == null ? _endpoint : '$_endpoint/gifts',
        {
          'requestId': requestId,
          if (gift == null) ...{
            'marketplaceId': _marketplace,
            'orderNumber': _order.text.trim(),
            'orderedOn': _isoDate(_orderedOn!),
          } else
            'giftId': gift.id,
          if (fail) 'simulateUploadFailure': 'true',
        },
        evidence,
      );
      if (mounted) {
        Navigator.of(context)
            .pushReplacementNamed<void, void>('$_endpoint/${detail['id']}');
      }
    } catch (error) {
      if (!mounted) return;
      final status = error is DioException ? error.response?.statusCode : null;
      setState(() {
        _canRetry = status == null || status >= 500;
        _error = _uploadError(error);
      });
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) => FutureBuilder(
    future: _policies,
    builder: (context, snapshot) {
      final data = snapshot.data;
      return PopScope(
        canPop: !_sending,
        child: BrowseScreen(
          title: widget.gift == null
              ? 'Gửi khiếu nại đơn'
              : 'Gửi khiếu nại quà',
          children: [
            if (snapshot.connectionState == ConnectionState.waiting)
              const LinearProgressIndicator()
            else if (snapshot.hasError) ...[
              const Text('Không thể tải thể lệ khiếu nại.'),
              TextButton(
                onPressed: () => setState(() {
                  _policies = _loadPolicies();
                }),
                child: const Text('Thử lại'),
              ),
            ] else if (data != null)
              ..._fields(data),
          ],
        ),
      );
    },
  );

  List<Widget> _fields(Map<String, dynamic> data) {
    final gift = widget.gift;
    final marketplaces = (data['marketplaces'] as List)
        .cast<Map<String, dynamic>>();
    final policy = marketplaces
        .where((item) => item['id'] == _marketplace)
        .firstOrNull;
    final today = DateTime.parse(data['today'] as String);
    final date = _orderedOn;
    var eligible = gift != null;
    String? windowMessage;
    if (policy != null && date != null) {
      final calendarDate = DateTime.utc(date.year, date.month, date.day);
      final opens = calendarDate.add(Duration(days: policy['waitDays'] as int));
      final closes = calendarDate.add(
        Duration(days: policy['deadlineDays'] as int),
      );
      final businessDate = DateTime.utc(today.year, today.month, today.day);
      eligible = !businessDate.isBefore(opens) && !businessDate.isAfter(closes);
      windowMessage = businessDate.isBefore(opens)
          ? 'Chưa đến ngày mở khiếu nại. Có thể gửi từ ${_formatDate(opens)}.'
          : eligible
          ? 'Có thể gửi đến hết ngày ${_formatDate(closes)}.'
          : 'Đã hết hạn khiếu nại ngày ${_formatDate(closes)}.';
    }
    final busy = _picking || _sending;
    return [
      if (gift != null)
        Text(gift.title, style: Theme.of(context).textTheme.titleLarge)
      else ...[
        DropdownButtonFormField<String>(
          initialValue: _marketplace,
          decoration: const InputDecoration(labelText: 'Sàn'),
          items: [
            for (final item in marketplaces)
              DropdownMenuItem(
                value: item['id'] as String,
                child: Text(item['name'] as String),
              ),
          ],
          onChanged: busy
              ? null
              : (id) => setState(() {
                  _marketplace = id;
                  _draftChanged();
                }),
        ),
        if (policy != null)
          Text(
            'Thể lệ mẫu cho phép gửi từ ngày thứ ${policy['waitDays']} đến ngày thứ ${policy['deadlineDays']} sau khi đặt hàng.',
          ),
        const SizedBox(height: 12),
        TextField(
          controller: _order,
          enabled: !busy,
          maxLength: 100,
          decoration: const InputDecoration(labelText: 'Mã đơn'),
          onChanged: (_) => setState(_draftChanged),
        ),
        OutlinedButton(
          onPressed: busy ? null : () => _chooseDate(today),
          child: Text(
            date == null
                ? 'Chọn ngày đặt hàng'
                : 'Ngày đặt hàng ${_formatDate(date)}',
          ),
        ),
        if (windowMessage != null) Text(windowMessage),
      ],
      const SizedBox(height: 16),
      OutlinedButton.icon(
        onPressed: busy
            ? null
            : () => _chooseEvidence(data['evidenceMaxBytes'] as int),
        icon: const Icon(Icons.attach_file),
        label: const Text('Chọn minh chứng'),
      ),
      Text(_evidence?.name ?? _evidenceHint),
      CheckboxListTile(
        contentPadding: EdgeInsets.zero,
        value: _simulateFailure,
        onChanged: busy
            ? null
            : (value) => setState(() => _simulateFailure = value!),
        title: const Text('Mô phỏng tải lên lỗi một lần'),
      ),
      if (_error case final message?)
        Text(
          message,
          style: TextStyle(color: Theme.of(context).colorScheme.error),
        ),
      if (busy) const LinearProgressIndicator(),
      const SizedBox(height: 12),
      FilledButton(
        onPressed:
            !busy &&
                eligible &&
                (gift != null || _order.text.trim().isNotEmpty) &&
                _evidence != null
            ? _send
            : null,
        child: Text(_canRetry ? 'Thử tải lại' : 'Gửi hồ sơ'),
      ),
    ];
  }
}

String _statusLabel(Object? status) => switch (status) {
  'submitted' => 'Đã gửi',
  'under_review' => 'Đang kiểm tra',
  'evidence_requested' => 'Cần bổ sung minh chứng',
  'evidence_received' => 'Đã bổ sung minh chứng',
  'resolved' => 'Đã có kết luận',
  _ => status.toString(),
};

const _evidenceHint = 'Một tệp JPG, PNG hoặc MP4, tối đa 5 MiB.';
const _evidenceSizeError = 'Chọn một tệp minh chứng tối đa 5 MiB.';

Future<_Evidence?> _pickEvidence(int maxBytes) async {
  final file = await FilePicker.pickFile(
    type: FileType.custom,
    allowedExtensions: ['jpg', 'jpeg', 'png', 'mp4'],
  );
  if (file == null) return null;
  final length = await file.length();
  if (length != null && length > maxBytes) throw const FormatException();
  final bytes = await file.readAsBytes();
  if (bytes.isEmpty || bytes.length > maxBytes) throw const FormatException();
  return (name: file.name, bytes: bytes);
}

String _pickError(Object error) => error is FormatException
    ? _evidenceSizeError
    : 'Không thể đọc tệp. Hãy chọn lại.';

String _uploadError(Object error) =>
    error is DioException && error.response?.statusCode == 413
    ? _evidenceSizeError
    : _errorMessage(error, 'Tải minh chứng thất bại. Hãy thử lại.');

String _isoDate(DateTime time) => time.toIso8601String().substring(0, 10);

String _formatDate(DateTime date) =>
    '${date.day.toString().padLeft(2, '0')}/${date.month.toString().padLeft(2, '0')}/${date.year}';

String _formatTime(DateTime time) =>
    '${_formatDate(time)} ${time.hour.toString().padLeft(2, '0')}:${time.minute.toString().padLeft(2, '0')}';

String _errorMessage(Object? error, String fallback) {
  final response = error is DioException ? error.response?.data : null;
  if (response is Map && response['message'] is String) {
    return response['message'] as String;
  }
  return fallback;
}
