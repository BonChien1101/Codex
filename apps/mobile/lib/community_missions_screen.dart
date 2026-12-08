import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import 'auth_session.dart';
import 'browse_screen.dart';
import 'daily_missions_screen.dart';
import 'demo_auth_dialog.dart';
import 'points_wallet_screen.dart';

typedef _EvidenceFile = ({String name, Uint8List bytes});

const _baseEndpoint = '/loyalty/community-missions';
const _defaultMaxBytes = 5 * 1024 * 1024;
const _evidenceHint = 'Một tệp JPG, PNG hoặc MP4, tối đa 5 MiB.';
const _evidenceSizeError = 'Chọn một tệp minh chứng tối đa 5 MiB.';

class CommunityMissionsScreen extends StatelessWidget {
  const CommunityMissionsScreen({
    super.key,
    required this.api,
    required this.session,
    this.creating = false,
    this.claimId,
  });

  static const route = _baseEndpoint;
  static const createRoute = '$_baseEndpoint/new';

  static String claimRoute(String claimId) =>
      '$_baseEndpoint/claims/${Uri.encodeComponent(claimId)}';

  final Dio api;
  final AuthSession session;
  final bool creating;
  final String? claimId;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: session,
    builder: (context, _) {
      final screenTitle = claimId != null
          ? 'Chi tiết nhiệm vụ cộng đồng'
          : creating
          ? 'Tạo nhiệm vụ cộng đồng'
          : 'Nhiệm vụ cộng đồng';

      if (session.status == SessionStatus.restoring) {
        return BrowseScreen(
          title: screenTitle,
          children: const [
            Text('Đang khôi phục phiên…'),
            SizedBox(height: 8),
            LinearProgressIndicator(),
          ],
        );
      }
      if (session.status == SessionStatus.restoreFailed) {
        return BrowseScreen(
          title: screenTitle,
          children: [
            const Text('Không thể khôi phục phiên.'),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                onPressed: session.restore,
                child: const Text('Thử lại'),
              ),
            ),
          ],
        );
      }
      final account = session.account;
      if (account == null || session.status != SessionStatus.ready) {
        return BrowseScreen(
          title: screenTitle,
          children: [
            const Text(
              'Đăng nhập để tạo hoặc nhận nhiệm vụ cộng đồng và gửi minh chứng nhận thưởng.',
            ),
            const SizedBox(height: 12),
            Align(
              alignment: Alignment.centerLeft,
              child: FilledButton(
                onPressed: () => showDialog<void>(
                  context: context,
                  barrierDismissible: false,
                  builder: (context) => DemoAuthDialog(
                    title: 'Đăng nhập thử',
                    failureMessage:
                        'Đăng nhập thất bại. Hãy chọn lại tài khoản.',
                    onVerify: session.signIn,
                  ),
                ),
                child: const Text('Đăng nhập thử'),
              ),
            ),
          ],
        );
      }

      final client = _CommunityMissionsClient(api, session);
      if (claimId case final String id) {
        return _CommunityMissionClaimView(
          key: ObjectKey((account, id)),
          client: client,
          claimId: id,
        );
      }
      if (creating) {
        return _CreateCommunityMissionForm(
          key: ObjectKey(account),
          client: client,
        );
      }
      return _CommunityMissionsOverview(
        key: ObjectKey(account),
        client: client,
      );
    },
  );
}

class _CommunityMissionsClient {
  const _CommunityMissionsClient(this.api, this.session);

  final Dio api;
  final AuthSession session;

  Future<Map<String, dynamic>> readOverview() async {
    final response = await session.authorized(
      (options) => api.get<Map<String, dynamic>>(
        _baseEndpoint,
        options: options,
      ),
    );
    return response.data!;
  }

  Future<Map<String, dynamic>> createMission(Map<String, dynamic> body) async {
    final response = await session.authorized(
      (options) => api.post<Map<String, dynamic>>(
        _baseEndpoint,
        data: body,
        options: options,
      ),
    );
    return response.data!;
  }

  Future<Map<String, dynamic>> claimMission(String missionId) async {
    final response = await session.authorized(
      (options) => api.post<Map<String, dynamic>>(
        '$_baseEndpoint/${Uri.encodeComponent(missionId)}/claim',
        options: options,
      ),
    );
    return response.data!;
  }

  Future<Map<String, dynamic>> readClaim(String claimId) async {
    final response = await session.authorized(
      (options) => api.get<Map<String, dynamic>>(
        '$_baseEndpoint/claims/${Uri.encodeComponent(claimId)}',
        options: options,
      ),
    );
    return response.data!;
  }

  Future<Map<String, dynamic>> uploadEvidence(
    String claimId,
    Map<String, dynamic> fields,
    _EvidenceFile evidence,
  ) async {
    final response = await session.authorized(
      (options) => api.post<Map<String, dynamic>>(
        '$_baseEndpoint/claims/${Uri.encodeComponent(claimId)}/evidence',
        data: FormData.fromMap({
          ...fields,
          'fileName': evidence.name,
          'evidence': MultipartFile.fromBytes(
            evidence.bytes,
            filename: evidence.name,
          ),
        }),
        options: options.copyWith(sendTimeout: const Duration(seconds: 15)),
      ),
    );
    return response.data!;
  }

  Future<Uint8List> downloadEvidence(String claimId, String evidenceId) async {
    final response = await session.authorized(
      (options) => api.get<List<int>>(
        '$_baseEndpoint/claims/${Uri.encodeComponent(claimId)}/evidence/${Uri.encodeComponent(evidenceId)}',
        options: options.copyWith(responseType: ResponseType.bytes),
      ),
    );
    return Uint8List.fromList(response.data!);
  }
}

class _CommunityMissionsOverview extends StatefulWidget {
  const _CommunityMissionsOverview({super.key, required this.client});

  final _CommunityMissionsClient client;

  @override
  State<_CommunityMissionsOverview> createState() =>
      _CommunityMissionsOverviewState();
}

class _CommunityMissionsOverviewState
    extends State<_CommunityMissionsOverview> {
  Map<String, dynamic>? _data;
  bool _loading = true;
  bool _hasError = false;
  bool _showExpired = false;
  String? _claimingMissionId;
  int _generation = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final generation = ++_generation;
    setState(() {
      _loading = true;
      _hasError = false;
    });
    try {
      final data = await widget.client.readOverview();
      if (!mounted || generation != _generation) return;
      setState(() {
        _data = data;
        _loading = false;
      });
    } catch (_) {
      if (!mounted || generation != _generation) return;
      setState(() {
        _hasError = true;
        _loading = false;
      });
    }
  }

  Future<void> _openRoute(String routeName) async {
    await Navigator.of(context).pushNamed<void>(routeName);
    if (mounted) await _load();
  }

  Future<void> _claimMission(Map<String, dynamic> mission) async {
    if (_claimingMissionId != null || _loading) return;
    final missionId = mission['id'] as String;
    setState(() => _claimingMissionId = missionId);
    try {
      final result = await widget.client.claimMission(missionId);
      if (!mounted) return;
      final claim = result['claim'] as Map<String, dynamic>;
      final outcome = result['outcome'] as String;
      setState(() {
        _generation++;
        _data = result;
        _hasError = false;
      });
      final snack = switch (outcome) {
        'claimed' => 'Đã nhận nhiệm vụ "${mission['title']}". Hãy nộp minh chứng.',
        'already_claimed' => 'Bạn đã nhận nhiệm vụ này trước đó.',
        'expired' => 'Lượt nhận nhiệm vụ này đã hết hạn.',
        _ => 'Đã cập nhật hồ sơ nhiệm vụ.',
      };
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(snack)));
      await _openRoute(CommunityMissionsScreen.claimRoute(claim['id'] as String));
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            _errorMessage(error, 'Không thể nhận nhiệm vụ. Hãy thử lại.'),
          ),
        ),
      );
      await _load();
    } finally {
      if (mounted) setState(() => _claimingMissionId = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final busy = _loading || _claimingMissionId != null;
    final data = _data;
    return BrowseScreen(
      title: 'Nhiệm vụ cộng đồng',
      onRefresh: _load,
      actions: [
        TextButton(
          onPressed: busy
              ? null
              : () => _openRoute(DailyMissionsScreen.route),
          child: const Text('Nhiệm vụ hằng ngày'),
        ),
        TextButton(
          onPressed: busy
              ? null
              : () => _openRoute(PointsWalletScreen.route),
          child: const Text('Mở Ví điểm'),
        ),
        IconButton(
          tooltip: 'Làm mới nhiệm vụ cộng đồng',
          onPressed: busy ? null : _load,
          icon: const Icon(Icons.refresh),
        ),
      ],
      children: [
        if (busy) const LinearProgressIndicator(),
        if (_hasError && data == null && !_loading) ...[
          const Text('Không thể tải danh sách nhiệm vụ cộng đồng.'),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(onPressed: _load, child: const Text('Thử lại')),
          ),
        ] else if (data != null)
          ..._buildOverviewContent(context, data, busy: busy),
      ],
    );
  }

  List<Widget> _buildOverviewContent(
    BuildContext context,
    Map<String, dynamic> data, {
    required bool busy,
  }) {
    final heading = Theme.of(context).textTheme.titleLarge;
    final subheading = Theme.of(context).textTheme.titleMedium;
    final campaign = data['campaign'] as Map<String, dynamic>;
    final availablePoints = data['availablePoints'] as int;
    final allowCreate = campaign['allowMemberCreate'] == true;
    final memberReward = campaign['memberRewardPoints'] as int;
    final ruleVersion = campaign['ruleVersion'] as int;
    final missions = (data['missions'] as List).cast<Map<String, dynamic>>();
    final myClaims = (data['myClaims'] as List).cast<Map<String, dynamic>>();
    final createdMissions =
        (data['createdMissions'] as List).cast<Map<String, dynamic>>();

    final filteredMissions = missions.where((mission) {
      final expired = mission['state'] == 'expired';
      return _showExpired ? expired : !expired;
    }).toList();

    return [
      Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 4,
            children: [
              Text(
                '${campaign['title']} · Thể lệ v$ruleVersion',
                style: heading,
              ),
              Text(
                'Ngày chiến dịch: ${_formatIsoDate(campaign['today'] as String)} · '
                'Múi giờ: ${campaign['timeZone']}',
              ),
              Text('Số dư khả dụng: $availablePoints điểm'),
              Text(
                allowCreate
                    ? 'Thành viên được tạo nhiệm vụ mới (+$memberReward điểm khả dụng / lượt hoàn thành).'
                    : 'Thể lệ hiện tại tạm đóng tạo nhiệm vụ cộng đồng mới.',
              ),
              if (allowCreate) ...[
                const SizedBox(height: 8),
                FilledButton.icon(
                  onPressed: busy
                      ? null
                      : () => _openRoute(CommunityMissionsScreen.createRoute),
                  icon: const Icon(Icons.add_task),
                  label: const Text('Tạo nhiệm vụ cộng đồng'),
                ),
              ],
            ],
          ),
        ),
      ),
      if (myClaims.isNotEmpty) ...[
        const SizedBox(height: 20),
        Text('Lượt nhận của tôi', style: heading),
        const SizedBox(height: 8),
        for (final claim in myClaims)
          Card(
            key: ValueKey('my-community-claim-${claim['id']}'),
            child: ListTile(
              leading: Icon(_claimStatusIcon(claim['status'] as String)),
              title: Text('${claim['code']} · ${claim['missionTitle']}'),
              subtitle: Text(
                [
                  '${_claimStatusLabel(claim['status'] as String)} · '
                      '+${claim['rewardPoints']} điểm (Thể lệ v${claim['ruleVersion']})',
                  if (claim['status'] == 'evidence_requested' &&
                      claim['reviewNote'] is String)
                    'Cần bổ sung: ${claim['reviewNote']}',
                ].join('\n'),
              ),
              trailing: const Icon(Icons.chevron_right),
              onTap: busy
                  ? null
                  : () => _openRoute(
                      CommunityMissionsScreen.claimRoute(
                        claim['id'] as String,
                      ),
                    ),
            ),
          ),
      ],
      const SizedBox(height: 20),
      Text('Danh sách nhiệm vụ cộng đồng', style: heading),
      const SizedBox(height: 8),
      Wrap(
        spacing: 8,
        children: [
          ChoiceChip(
            label: const Text('Đang mở'),
            selected: !_showExpired,
            onSelected: (_) => setState(() => _showExpired = false),
          ),
          ChoiceChip(
            label: const Text('Đã hết hạn'),
            selected: _showExpired,
            onSelected: (_) => setState(() => _showExpired = true),
          ),
        ],
      ),
      const SizedBox(height: 8),
      if (filteredMissions.isEmpty)
        Text(
          _showExpired
              ? 'Chưa có nhiệm vụ cộng đồng đã hết hạn.'
              : 'Chưa có nhiệm vụ cộng đồng đang mở.',
        ),
      for (final mission in filteredMissions)
        Card(
          key: ValueKey('community-mission-${mission['id']}'),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 6,
              children: [
                Text(
                  '${mission['code']} · ${mission['title']}',
                  style: subheading,
                ),
                Text(
                  '+${mission['rewardPoints']} điểm khả dụng · '
                  'Thể lệ v${mission['ruleVersion']} · '
                  'Đăng bởi ${mission['creatorName']}',
                ),
                Text(
                  'Suất nhận: ${mission['claimedCount']}/${mission['maxClaims']} · '
                  'Hạn nộp: ${_formatDateTimeIso(mission['expiresAt'] as String)}',
                ),
                Text(mission['description'] as String),
                Text('Điều kiện minh chứng: ${mission['requirements']}'),
                if (mission['referenceUrl'] case final String url)
                  SelectableText('Liên kết: $url'),
                const SizedBox(height: 4),
                _buildMissionAction(mission, busy: busy),
              ],
            ),
          ),
        ),
      if (createdMissions.isNotEmpty) ...[
        const SizedBox(height: 20),
        Text('Nhiệm vụ tôi tạo', style: heading),
        const SizedBox(height: 8),
        for (final created in createdMissions)
          Card(
            key: ValueKey('created-mission-${created['id']}'),
            child: ListTile(
              title: Text('${created['code']} · ${created['title']}'),
              subtitle: Text(
                'Đã nhận ${created['claimedCount']}/${created['maxClaims']} suất · '
                'Đã duyệt đạt ${created['approvedCount']} lượt · '
                '${_missionStateLabel(created['state'] as String)}',
              ),
            ),
          ),
      ],
    ];
  }

  Widget _buildMissionAction(
    Map<String, dynamic> mission, {
    required bool busy,
  }) {
    final myClaim = mission['myClaim'] as Map<String, dynamic>?;
    if (myClaim != null) {
      final status = myClaim['status'] as String;
      final buttonLabel = switch (status) {
        'claimed' => 'Nộp minh chứng',
        'evidence_requested' => 'Bổ sung minh chứng',
        _ => 'Xem kết quả duyệt',
      };
      return Wrap(
        spacing: 8,
        runSpacing: 8,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          Text(
            'Hồ sơ ${myClaim['code']}: ${_claimStatusLabel(status)}',
          ),
          OutlinedButton(
            onPressed: busy
                ? null
                : () => _openRoute(
                    CommunityMissionsScreen.claimRoute(
                      myClaim['id'] as String,
                    ),
                  ),
            child: Text(buttonLabel),
          ),
        ],
      );
    }

    if (mission['isCreator'] == true) {
      return const OutlinedButton(
        onPressed: null,
        child: Text('Nhiệm vụ của bạn'),
      );
    }

    final state = mission['state'] as String;
    if (state == 'expired') {
      return const FilledButton(
        onPressed: null,
        child: Text('Đã hết hạn'),
      );
    }
    if (state == 'full') {
      return const FilledButton(
        onPressed: null,
        child: Text('Đã đủ suất'),
      );
    }
    return FilledButton(
      onPressed: busy ? null : () => _claimMission(mission),
      child: const Text('Nhận nhiệm vụ'),
    );
  }
}

class _CreateCommunityMissionForm extends StatefulWidget {
  const _CreateCommunityMissionForm({super.key, required this.client});

  final _CommunityMissionsClient client;

  @override
  State<_CreateCommunityMissionForm> createState() =>
      _CreateCommunityMissionFormState();
}

class _CreateCommunityMissionFormState
    extends State<_CreateCommunityMissionForm> {
  final _title = TextEditingController();
  final _description = TextEditingController();
  final _requirements = TextEditingController();
  final _referenceUrl = TextEditingController();
  final _maxClaims = TextEditingController(text: '5');

  late Future<Map<String, dynamic>> _overview = widget.client.readOverview();
  int _durationHours = 48;
  DateTime? _customDeadline;
  String? _requestId;
  String? _error;
  bool _submitting = false;

  @override
  void dispose() {
    _title.dispose();
    _description.dispose();
    _requirements.dispose();
    _referenceUrl.dispose();
    _maxClaims.dispose();
    super.dispose();
  }

  void _changed() {
    _requestId = null;
    _error = null;
  }

  Future<void> _pickCustomDeadline() async {
    final now = DateTime.now();
    final date = await showDatePicker(
      context: context,
      initialDate: _customDeadline ?? now.add(const Duration(days: 1)),
      firstDate: now,
      lastDate: now.add(const Duration(days: 89)),
    );
    if (date == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(
        _customDeadline ?? now.add(const Duration(hours: 2)),
      ),
    );
    if (time == null || !mounted) return;
    setState(() {
      _customDeadline = DateTime(
        date.year,
        date.month,
        date.day,
        time.hour,
        time.minute,
      );
      _changed();
    });
  }

  Future<void> _submit() async {
    final parsedMaxClaims = int.tryParse(_maxClaims.text.trim());
    if (parsedMaxClaims == null || parsedMaxClaims < 1) {
      setState(() => _error = 'Số suất nhận tối đa phải là số nguyên dương.');
      return;
    }
    final requestId = _requestId ??= const Uuid().v4();
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      final result = await widget.client.createMission({
        'requestId': requestId,
        'title': _title.text.trim(),
        'description': _description.text.trim(),
        'requirements': _requirements.text.trim(),
        if (_referenceUrl.text.trim().isNotEmpty)
          'referenceUrl': _referenceUrl.text.trim(),
        'maxClaims': parsedMaxClaims,
        if (_customDeadline != null)
          'expiresAt': _customDeadline!.toUtc().toIso8601String()
        else
          'durationHours': _durationHours,
      });
      if (!mounted) return;
      final mission = result['mission'] as Map<String, dynamic>?;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            mission != null
                ? 'Đã tạo nhiệm vụ ${mission['code']} · ${mission['title']}.'
                : 'Đã tạo nhiệm vụ cộng đồng mới.',
          ),
        ),
      );
      Navigator.of(context).pop();
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = _errorMessage(error, 'Không thể tạo nhiệm vụ. Hãy thử lại.');
      });
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<Map<String, dynamic>>(
    future: _overview,
    builder: (context, snapshot) => PopScope(
      canPop: !_submitting,
      child: BrowseScreen(
        title: 'Tạo nhiệm vụ cộng đồng',
        children: [
          if (snapshot.connectionState == ConnectionState.waiting)
            const LinearProgressIndicator()
          else if (snapshot.hasError) ...[
            const Text('Không thể tải thể lệ nhiệm vụ cộng đồng.'),
            TextButton(
              onPressed: () => setState(() {
                _overview = widget.client.readOverview();
              }),
              child: const Text('Thử lại'),
            ),
          ] else if (snapshot.data case final data?)
            ..._buildFields(context, data),
        ],
      ),
    ),
  );

  List<Widget> _buildFields(BuildContext context, Map<String, dynamic> data) {
    final campaign = data['campaign'] as Map<String, dynamic>;
    final allowCreate = campaign['allowMemberCreate'] == true;
    if (!allowCreate) {
      return const [
        Text('Thể lệ hiện tại tạm đóng tạo nhiệm vụ cộng đồng mới.'),
      ];
    }

    final canSubmit = !_submitting &&
        _title.text.trim().isNotEmpty &&
        _description.text.trim().isNotEmpty &&
        _requirements.text.trim().isNotEmpty &&
        _maxClaims.text.trim().isNotEmpty;

    return [
      Text(
        'Thể lệ v${campaign['ruleVersion']} · Phần thưởng duyệt đạt: '
        '+${campaign['memberRewardPoints']} điểm khả dụng / người hoàn thành '
        '(tối đa ${campaign['maxClaimsLimit']} suất).',
      ),
      const SizedBox(height: 12),
      TextField(
        controller: _title,
        enabled: !_submitting,
        maxLength: 120,
        decoration: const InputDecoration(labelText: 'Tiêu đề nhiệm vụ'),
        onChanged: (_) => setState(_changed),
      ),
      TextField(
        controller: _description,
        enabled: !_submitting,
        minLines: 2,
        maxLines: 4,
        maxLength: 600,
        decoration: const InputDecoration(labelText: 'Mô tả nhiệm vụ'),
        onChanged: (_) => setState(_changed),
      ),
      TextField(
        controller: _requirements,
        enabled: !_submitting,
        minLines: 2,
        maxLines: 3,
        maxLength: 400,
        decoration: const InputDecoration(labelText: 'Điều kiện minh chứng'),
        onChanged: (_) => setState(_changed),
      ),
      TextField(
        controller: _referenceUrl,
        enabled: !_submitting,
        maxLength: 500,
        decoration: const InputDecoration(
          labelText: 'Liên kết tham chiếu (tùy chọn)',
          hintText: 'https://shopee.vn/product/1001/2001',
        ),
        onChanged: (_) => setState(_changed),
      ),
      TextField(
        controller: _maxClaims,
        enabled: !_submitting,
        keyboardType: TextInputType.number,
        decoration: const InputDecoration(labelText: 'Số suất nhận tối đa'),
        onChanged: (_) => setState(_changed),
      ),
      const SizedBox(height: 12),
      Text('Thời hạn nộp minh chứng', style: Theme.of(context).textTheme.titleSmall),
      const SizedBox(height: 6),
      Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          for (final (hours, label) in [
            (24, 'Sau 24 giờ'),
            (48, 'Sau 48 giờ'),
            (168, 'Sau 7 ngày'),
          ])
            ChoiceChip(
              label: Text(label),
              selected: _customDeadline == null && _durationHours == hours,
              onSelected: _submitting
                  ? null
                  : (_) => setState(() {
                      _durationHours = hours;
                      _customDeadline = null;
                      _changed();
                    }),
            ),
          OutlinedButton(
            onPressed: _submitting ? null : _pickCustomDeadline,
            child: Text(
              _customDeadline == null
                  ? 'Chọn hạn cụ thể'
                  : 'Hạn: ${_formatLocalDateTime(_customDeadline!)}',
            ),
          ),
        ],
      ),
      if (_error case final String message) ...[
        const SizedBox(height: 8),
        Text(
          message,
          style: TextStyle(color: Theme.of(context).colorScheme.error),
        ),
      ],
      if (_submitting) ...[
        const SizedBox(height: 8),
        const LinearProgressIndicator(),
      ],
      const SizedBox(height: 16),
      FilledButton(
        onPressed: canSubmit ? _submit : null,
        child: const Text('Đăng nhiệm vụ cộng đồng'),
      ),
    ];
  }
}

class _CommunityMissionClaimView extends StatefulWidget {
  const _CommunityMissionClaimView({
    super.key,
    required this.client,
    required this.claimId,
  });

  final _CommunityMissionsClient client;
  final String claimId;

  @override
  State<_CommunityMissionClaimView> createState() =>
      _CommunityMissionClaimViewState();
}

class _CommunityMissionClaimViewState
    extends State<_CommunityMissionClaimView> {
  late Future<Map<String, dynamic>> _request = _load();
  bool _readingEvidence = false;

  Future<Map<String, dynamic>> _load() =>
      widget.client.readClaim(widget.claimId);

  void _refresh() {
    setState(() {
      _request = _load();
    });
  }

  Future<void> _openEvidence(Map<String, dynamic> evidence) async {
    setState(() => _readingEvidence = true);
    final Uint8List bytes;
    try {
      bytes = await widget.client.downloadEvidence(
        widget.claimId,
        evidence['id'] as String,
      );
    } catch (_) {
      if (mounted) {
        setState(() => _readingEvidence = false);
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'Không thể mở minh chứng. Hãy kiểm tra quyền truy cập.',
            ),
          ),
        );
      }
      return;
    }
    if (!mounted) return;
    setState(() => _readingEvidence = false);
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
      await showDialog<void>(
        context: context,
        builder: (context) => AlertDialog(
          title: Text(name),
          content: Text(
            'Đã tải minh chứng video riêng tư (${bytes.length} byte).',
          ),
          actions: [
            TextButton(
              onPressed: () async {
                await FilePicker.saveFile(
                  fileName: name,
                  bytes: bytes,
                  mimeType: type,
                );
                if (context.mounted) Navigator.of(context).pop();
              },
              child: const Text('Lưu tệp video'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(context).pop(),
              child: const Text('Đóng'),
            ),
          ],
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<Map<String, dynamic>>(
    future: _request,
    builder: (context, snapshot) {
      final loading = snapshot.connectionState == ConnectionState.waiting;
      final error = snapshot.error;
      final notFound = error is DioException && error.response?.statusCode == 404;

      return BrowseScreen(
        title: 'Chi tiết nhiệm vụ cộng đồng',
        onRefresh: () async => _refresh(),
        actions: [
          TextButton(
            onPressed: loading
                ? null
                : () async {
                    await Navigator.of(context)
                        .pushNamed<void>(PointsWalletScreen.route);
                    if (mounted) _refresh();
                  },
            child: const Text('Mở Ví điểm'),
          ),
          IconButton(
            tooltip: 'Làm mới hồ sơ nhiệm vụ',
            onPressed: loading ? null : _refresh,
            icon: const Icon(Icons.refresh),
          ),
        ],
        children: [
          if (loading || _readingEvidence) const LinearProgressIndicator(),
          if (notFound && !loading)
            const Text(
              'Hồ sơ nhiệm vụ này không hiển thị hoặc bạn không có quyền xem minh chứng.',
            )
          else if (snapshot.hasError && !loading) ...[
            Text(_errorMessage(error, 'Không thể tải hồ sơ nhiệm vụ.')),
            TextButton(onPressed: _refresh, child: const Text('Thử lại')),
          ] else if (snapshot.data case final detail?)
            ..._buildClaimDetails(context, detail),
        ],
      );
    },
  );

  List<Widget> _buildClaimDetails(
    BuildContext context,
    Map<String, dynamic> detail,
  ) {
    final heading = Theme.of(context).textTheme.titleLarge;
    final subheading = Theme.of(context).textTheme.titleMedium;
    final status = detail['status'] as String;
    final decision = detail['decision'] as Map<String, dynamic>?;
    final adjustment = decision?['adjustment'] as Map<String, dynamic>?;
    final evidenceList =
        (detail['evidence'] as List).cast<Map<String, dynamic>>();
    final history = (detail['history'] as List).cast<Map<String, dynamic>>();
    final maxBytes = detail['evidenceMaxBytes'] as int? ?? _defaultMaxBytes;

    return [
      Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 6,
            children: [
              SelectionArea(
                child: Text('Mã hồ sơ ${detail['code']}', style: heading),
              ),
              Text(
                '${detail['missionCode']} · ${detail['missionTitle']}',
                style: subheading,
              ),
              Text('Trạng thái: ${_claimStatusLabel(status)}'),
              Text(
                'Phần thưởng khóa theo thể lệ v${detail['ruleVersion']}: '
                '+${detail['rewardPoints']} điểm khả dụng',
              ),
              Text(
                'Hạn nộp / bổ sung: '
                '${_formatDateTimeIso(detail['expiresAt'] as String)}',
              ),
              Text(detail['missionDescription'] as String),
              Text('Điều kiện minh chứng: ${detail['missionRequirements']}'),
              if (detail['missionReferenceUrl'] case final String url)
                SelectableText('Liên kết: $url'),
            ],
          ),
        ),
      ),
      if (decision != null) ...[
        const SizedBox(height: 16),
        Text('Kết quả duyệt', style: heading),
        const SizedBox(height: 4),
        Text(
          decision['outcome'] == 'approved'
              ? 'Đã duyệt đạt'
              : 'Từ chối minh chứng',
          style: subheading,
        ),
        Text(decision['message'] as String),
        if (adjustment != null) ...[
          Text('Phần thưởng +${adjustment['points']} điểm khả dụng'),
          const SizedBox(height: 4),
          Align(
            alignment: Alignment.centerLeft,
            child: OutlinedButton(
              onPressed: () async {
                await Navigator.of(context)
                    .pushNamed<void>(PointsWalletScreen.route);
                if (mounted) _refresh();
              },
              child: const Text('Kiểm tra trong Ví điểm'),
            ),
          ),
        ],
      ],
      if (status == 'expired') ...[
        const SizedBox(height: 16),
        Text('Lượt nhận nhiệm vụ đã hết hạn', style: heading),
        const Text(
          'Hồ sơ đã quá thời hạn nộp hoặc bổ sung minh chứng nên không phát sinh điểm thưởng.',
        ),
      ],
      if (status == 'claimed' || status == 'evidence_requested') ...[
        const SizedBox(height: 16),
        _EvidenceUploadPanel(
          key: ValueKey('upload-$status-${evidenceList.length}'),
          client: widget.client,
          claimId: widget.claimId,
          isSupplement: status == 'evidence_requested',
          reviewNote: detail['reviewNote'] as String?,
          maxBytes: maxBytes,
          onUploaded: (updated) {
            setState(() {
              _request = Future.value(updated);
            });
          },
        ),
      ],
      const SizedBox(height: 20),
      Text('Minh chứng đã nộp', style: heading),
      const SizedBox(height: 4),
      if (evidenceList.isEmpty)
        const Text('Chưa có tệp minh chứng nào được tải lên.'),
      for (final evidence in evidenceList)
        ListTile(
          leading: Icon(
            evidence['contentType'] == 'video/mp4'
                ? Icons.videocam_outlined
                : Icons.image_outlined,
          ),
          title: Text(evidence['fileName'] as String),
          subtitle: Text(
            [
              evidence['roundKind'] == 'supplement'
                  ? 'Bổ sung · ${evidence['contentType'] == 'video/mp4' ? 'Video MP4' : 'Ảnh'}'
                  : 'Nộp ban đầu · ${evidence['contentType'] == 'video/mp4' ? 'Video MP4' : 'Ảnh'}',
              if (evidence['note'] case final String note when note.isNotEmpty)
                note,
            ].join(' · '),
          ),
          trailing: Icon(
            evidence['contentType'] == 'video/mp4'
                ? Icons.play_circle_outline
                : Icons.visibility,
          ),
          onTap: _readingEvidence ? null : () => _openEvidence(evidence),
        ),
      const SizedBox(height: 20),
      Text('Lịch sử trạng thái', style: heading),
      const SizedBox(height: 4),
      for (final event in history)
        ListTile(
          title: Text(_claimStatusLabel(event['status'] as String)),
          subtitle: Text(
            [
              if (event['note'] case final String note when note.isNotEmpty)
                note,
              _formatDateTimeIso(event['at'] as String),
            ].join('\n'),
          ),
        ),
    ];
  }
}

class _EvidenceUploadPanel extends StatefulWidget {
  const _EvidenceUploadPanel({
    super.key,
    required this.client,
    required this.claimId,
    required this.isSupplement,
    required this.reviewNote,
    required this.maxBytes,
    required this.onUploaded,
  });

  final _CommunityMissionsClient client;
  final String claimId;
  final bool isSupplement;
  final String? reviewNote;
  final int maxBytes;
  final ValueChanged<Map<String, dynamic>> onUploaded;

  @override
  State<_EvidenceUploadPanel> createState() => _EvidenceUploadPanelState();
}

class _EvidenceUploadPanelState extends State<_EvidenceUploadPanel> {
  final _note = TextEditingController();
  _EvidenceFile? _evidence;
  String? _requestId;
  String? _error;
  bool _picking = false;
  bool _sending = false;
  bool _simulateFailure = false;
  bool _canRetry = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  void _draftChanged() {
    _requestId = null;
    _canRetry = false;
    _error = null;
  }

  Future<void> _pickFile() async {
    setState(() => _picking = true);
    try {
      final file = await FilePicker.pickFile(
        type: FileType.custom,
        allowedExtensions: ['jpg', 'jpeg', 'png', 'mp4'],
      );
      if (file == null || !mounted) return;
      final length = await file.length();
      if (length != null && length > widget.maxBytes) {
        throw const FormatException();
      }
      final bytes = await file.readAsBytes();
      if (bytes.isEmpty || bytes.length > widget.maxBytes) {
        throw const FormatException();
      }
      if (!mounted) return;
      setState(() {
        _evidence = (name: file.name, bytes: bytes);
        _draftChanged();
      });
    } catch (error) {
      if (mounted) {
        setState(() {
          _error = error is FormatException
              ? _evidenceSizeError
              : 'Không thể đọc tệp minh chứng. Hãy chọn lại.';
        });
      }
    } finally {
      if (mounted) setState(() => _picking = false);
    }
  }

  Future<void> _send() async {
    final evidence = _evidence;
    if (evidence == null) return;
    final requestId = _requestId ??= const Uuid().v4();
    final fail = _simulateFailure;
    setState(() {
      _sending = true;
      _error = null;
      _simulateFailure = false;
    });
    try {
      final updated = await widget.client.uploadEvidence(
        widget.claimId,
        {
          'requestId': requestId,
          if (_note.text.trim().isNotEmpty) 'note': _note.text.trim(),
          if (fail) 'simulateUploadFailure': 'true',
        },
        evidence,
      );
      if (!mounted) return;
      setState(() {
        _evidence = null;
        _requestId = null;
        _canRetry = false;
      });
      widget.onUploaded(updated);
    } catch (error) {
      if (!mounted) return;
      final status = error is DioException ? error.response?.statusCode : null;
      setState(() {
        _canRetry = status == null || status >= 500;
        _error = status == 413
            ? _evidenceSizeError
            : _errorMessage(error, 'Tải minh chứng thất bại. Hãy thử lại.');
      });
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final busy = _picking || _sending;
    final heading = Theme.of(context).textTheme.titleLarge;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: 8,
      children: [
        Text(
          widget.isSupplement ? 'Bổ sung minh chứng' : 'Nộp minh chứng',
          style: heading,
        ),
        if (widget.isSupplement)
          Text(
            'Yêu cầu từ kiểm duyệt: '
            '${widget.reviewNote ?? 'Vui lòng bổ sung thêm ảnh hoặc video rõ thông tin.'}',
          ),
        TextField(
          controller: _note,
          enabled: !busy,
          maxLength: 300,
          decoration: const InputDecoration(
            labelText: 'Ghi chú minh chứng (tùy chọn)',
          ),
          onChanged: (_) => setState(_draftChanged),
        ),
        OutlinedButton.icon(
          onPressed: busy ? null : _pickFile,
          icon: const Icon(Icons.attach_file),
          label: Text(
            widget.isSupplement
                ? 'Chọn minh chứng bổ sung'
                : 'Chọn ảnh hoặc video',
          ),
        ),
        Text(_evidence?.name ?? _evidenceHint),
        CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          value: _simulateFailure,
          onChanged: busy
              ? null
              : (value) => setState(() => _simulateFailure = value ?? false),
          title: const Text('Mô phỏng tải lên lỗi một lần'),
        ),
        if (_error case final String message)
          Text(
            message,
            style: TextStyle(color: Theme.of(context).colorScheme.error),
          ),
        if (busy) const LinearProgressIndicator(),
        FilledButton(
          onPressed: !busy && _evidence != null ? _send : null,
          child: Text(
            _canRetry
                ? 'Thử tải lại'
                : widget.isSupplement
                ? 'Gửi minh chứng bổ sung'
                : 'Gửi minh chứng',
          ),
        ),
      ],
    );
  }
}

String _missionStateLabel(String state) => switch (state) {
  'open' => 'Đang mở',
  'full' => 'Đã đủ suất',
  'expired' => 'Đã hết hạn',
  _ => state,
};

String _claimStatusLabel(String status) => switch (status) {
  'claimed' => 'Chờ nộp minh chứng',
  'submitted' => 'Đã nộp minh chứng · Chờ duyệt',
  'under_review' => 'Đang kiểm tra',
  'evidence_requested' => 'Cần bổ sung minh chứng',
  'evidence_received' => 'Đã bổ sung minh chứng · Chờ duyệt',
  'approved' => 'Đã duyệt đạt',
  'rejected' => 'Từ chối minh chứng',
  'expired' => 'Đã hết hạn',
  _ => status,
};

IconData _claimStatusIcon(String status) => switch (status) {
  'approved' => Icons.check_circle,
  'rejected' => Icons.cancel_outlined,
  'expired' => Icons.timer_off_outlined,
  'evidence_requested' => Icons.warning_amber_outlined,
  _ => Icons.pending_actions_outlined,
};

String _formatIsoDate(String isoDate) {
  final parts = isoDate.split('-');
  if (parts.length != 3) return isoDate;
  return '${parts[2]}/${parts[1]}/${parts[0]}';
}

String _formatLocalDateTime(DateTime local) =>
    '${local.day.toString().padLeft(2, '0')}/'
    '${local.month.toString().padLeft(2, '0')}/'
    '${local.year} '
    '${local.hour.toString().padLeft(2, '0')}:'
    '${local.minute.toString().padLeft(2, '0')}';

String _formatDateTimeIso(String iso) =>
    _formatLocalDateTime(DateTime.parse(iso).toLocal());

String _errorMessage(Object? error, String fallback) {
  final response = error is DioException ? error.response?.data : null;
  if (response is Map && response['message'] is String) {
    return response['message'] as String;
  }
  return fallback;
}
