import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:material_ui/material_ui.dart';

import 'account_panel.dart';
import 'assistant_api.dart';
import 'auth_session.dart';
import 'browse_screen.dart';
import 'device_notifications.dart';
import 'sale_clock_screen.dart';
import 'sale_reminders.dart';

class AssistantScreen extends StatefulWidget {
  const AssistantScreen({
    super.key,
    required this.api,
    this.session,
    this.reminders,
  });

  static const route = '/assistant';
  final AssistantApi api;
  final AuthSession? session;
  final SaleReminders? reminders;

  @override
  State<AssistantScreen> createState() => _AssistantScreenState();
}

class _AssistantScreenState extends State<AssistantScreen> {
  final _controller = TextEditingController();
  final _turns = <AssistantAnswer>[];
  final _busyProposals = <String>{};
  final _proposalErrors = <String, String>{};
  final _replayedProposals = <String, bool>{};
  final _proposalPermissions = <String, NotificationPermission>{};

  late Future<AssistantOverview> _overviewRequest = widget.api.loadOverview();
  bool _asking = false;
  bool _replaying = false;
  String? _askError;
  String? _lastPendingQuestion;
  String? _replayStatus;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _reloadOverview() {
    setState(() {
      _overviewRequest = widget.api.loadOverview();
    });
  }

  void _clearConversation() {
    setState(() {
      _turns.clear();
      _busyProposals.clear();
      _proposalErrors.clear();
      _replayedProposals.clear();
      _proposalPermissions.clear();
      _askError = null;
      _lastPendingQuestion = null;
      _replayStatus = null;
    });
  }

  Future<void> _submitQuestion(String rawText) async {
    final trimmed = rawText.trim();
    if (trimmed.isEmpty || _asking) return;
    FocusScope.of(context).unfocus();
    setState(() {
      _asking = true;
      _askError = null;
      _lastPendingQuestion = trimmed;
    });
    try {
      final reply = await widget.api.ask(
        trimmed,
        session: widget.session,
        clientNow: widget.reminders?.now,
      );
      if (!mounted) return;
      setState(() {
        _asking = false;
        _lastPendingQuestion = null;
        _controller.clear();
        _turns.insert(0, reply);
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _asking = false;
        _askError = 'Không thể gửi câu hỏi. Hãy thử lại.';
      });
    }
  }

  Future<void> _submitPreset(String question) {
    _controller.text = question;
    return _submitQuestion(question);
  }

  Future<void> _retryLastQuestion() {
    final pending = _lastPendingQuestion ?? _controller.text.trim();
    return _submitQuestion(pending);
  }

  Future<void> _runReplayCheck() async {
    if (_replaying) return;
    setState(() {
      _replaying = true;
      _replayStatus = null;
    });
    try {
      final summary = await widget.api.replay();
      if (!mounted) return;
      final verdict = summary.deterministic
          ? 'Kết quả xác định'
          : 'Phát hiện lệch kết quả';
      setState(() {
        _replaying = false;
        _replayStatus =
            'Đã chạy lại ${summary.totalQuestions} câu hỏi mẫu: $verdict '
            '(gồm ${summary.insufficientDataCount} ca thiếu dữ liệu).';
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _replaying = false;
        _replayStatus = 'Không thể chạy kiểm chứng bộ câu hỏi mẫu.';
      });
    }
  }

  void _updateTurnProposal(int turnIndex, AssistantActionProposal next) {
    if (turnIndex < 0 || turnIndex >= _turns.length) return;
    _turns[turnIndex] = _turns[turnIndex].copyWithProposal(next);
  }

  String _extractActionError(Object error, String fallback) {
    if (error is DioException) {
      final status = error.response?.statusCode ?? 0;
      final data = error.response?.data;
      if (data is Map && data['message'] is String) {
        return data['message'] as String;
      }
      if (status == 401) {
        return 'Phiên đăng nhập đã hết hạn hoặc đã đăng xuất. Không có lịch nhắc nào được lưu.';
      }
      if (status == 403) {
        return 'Tài khoản hiện tại không có quyền thực thi đề xuất này.';
      }
    }
    return fallback;
  }

  Future<void> _confirmProposal(
    int turnIndex,
    AssistantActionProposal proposal,
  ) async {
    if (_busyProposals.contains(proposal.id)) return;
    final session = widget.session;
    if (session == null ||
        session.status != SessionStatus.ready ||
        session.account == null) {
      setState(() {
        _proposalErrors[proposal.id] =
            'Hãy đăng nhập tài khoản thành viên trước khi xác nhận đặt lịch nhắc.';
      });
      return;
    }

    setState(() {
      _busyProposals.add(proposal.id);
      _proposalErrors.remove(proposal.id);
    });
    try {
      final result = await widget.api.confirmProposal(
        proposal.id,
        session: session,
      );
      if (result.reminder != null && widget.reminders != null) {
        await widget.reminders!.upsertScheduled(
          result.reminder!.toLocalReminder(),
        );
      }
      if (!mounted) return;
      setState(() {
        _busyProposals.remove(proposal.id);
        _replayedProposals[proposal.id] = result.replayed;
        _updateTurnProposal(turnIndex, result.proposal);
      });
      unawaited(_refreshProposalDevicePermission(proposal.id));
    } catch (error) {
      if (!mounted) return;
      final message = _extractActionError(
        error,
        'Không thể xác nhận đề xuất lịch nhắc. Hãy thử lại.',
      );
      final isExpiredConflict =
          error is DioException &&
          error.response?.statusCode == 409 &&
          message.toLowerCase().contains('hết hạn');
      final isCancelledConflict =
          error is DioException &&
          error.response?.statusCode == 409 &&
          message.toLowerCase().contains('bị hủy');
      setState(() {
        _busyProposals.remove(proposal.id);
        _proposalErrors[proposal.id] = message;
        if (isExpiredConflict) {
          _updateTurnProposal(turnIndex, proposal.copyWithStatus('expired'));
        } else if (isCancelledConflict) {
          _updateTurnProposal(turnIndex, proposal.copyWithStatus('cancelled'));
        }
      });
    }
  }

  Future<void> _cancelProposal(
    int turnIndex,
    AssistantActionProposal proposal,
  ) async {
    if (_busyProposals.contains(proposal.id)) return;
    setState(() {
      _busyProposals.add(proposal.id);
      _proposalErrors.remove(proposal.id);
    });
    try {
      final updated = await widget.api.cancelProposal(
        proposal.id,
        session: widget.session,
      );
      if (!mounted) return;
      setState(() {
        _busyProposals.remove(proposal.id);
        _updateTurnProposal(turnIndex, updated);
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busyProposals.remove(proposal.id);
        _proposalErrors[proposal.id] = _extractActionError(
          error,
          'Không thể hủy đề xuất hành động.',
        );
      });
    }
  }

  Future<void> _mockExpireProposal(
    int turnIndex,
    AssistantActionProposal proposal,
  ) async {
    if (_busyProposals.contains(proposal.id)) return;
    setState(() {
      _busyProposals.add(proposal.id);
      _proposalErrors.remove(proposal.id);
    });
    try {
      final updated = await widget.api.mockExpireProposal(
        proposal.id,
        session: widget.session,
      );
      if (!mounted) return;
      setState(() {
        _busyProposals.remove(proposal.id);
        _updateTurnProposal(turnIndex, updated);
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busyProposals.remove(proposal.id);
        _proposalErrors[proposal.id] = _extractActionError(
          error,
          'Không thể mô phỏng hết hạn phiên xác nhận.',
        );
      });
    }
  }

  Future<void> _refreshProposalDevicePermission(String proposalId) async {
    final permission = await DeviceNotifications.permission();
    if (!mounted) return;
    setState(() {
      _proposalPermissions[proposalId] = permission;
    });
  }

  void _openRoute(String route) {
    Navigator.of(context).pushNamed<void>(route);
  }

  @override
  Widget build(BuildContext context) {
    final listenables = <Listenable>[
      if (widget.session != null) widget.session!,
      if (widget.reminders != null) widget.reminders!,
    ];
    return ListenableBuilder(
      listenable: Listenable.merge(listenables),
      builder: (context, _) => BrowseScreen(
        title: 'Trợ lý & Trợ giúp',
        actions: [
          if (_turns.isNotEmpty)
            IconButton(
              tooltip: 'Xóa hội thoại',
              onPressed: _clearConversation,
              icon: const Icon(Icons.delete_outline),
            ),
          IconButton(
            tooltip: 'Làm mới trợ lý',
            onPressed: _reloadOverview,
            icon: const Icon(Icons.refresh),
          ),
        ],
        children: [
          FutureBuilder<AssistantOverview>(
            future: _overviewRequest,
            builder: (context, snapshot) {
              if (snapshot.connectionState != ConnectionState.done) {
                return const Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Đang tải Trợ lý mua sắm…'),
                    SizedBox(height: 8),
                    LinearProgressIndicator(
                      semanticsLabel: 'Đang tải Trợ lý mua sắm',
                    ),
                  ],
                );
              }
              if (snapshot.hasError) {
                return _LoadErrorView(
                  message: 'Không thể tải Trợ lý mua sắm.',
                  onRetry: _reloadOverview,
                );
              }
              final overview = snapshot.requireData;
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Trợ lý mua sắm · Mock AI local',
                            style: Theme.of(context).textTheme.titleMedium,
                          ),
                          const SizedBox(height: 4),
                          const Text(
                            'Hoạt động ngay cả khi chưa đăng nhập và không cần API key nhà cung cấp AI. '
                            'Các thao tác đặt lịch nhắc giờ sale luôn xem trước và chỉ lưu sau khi bạn xác nhận.',
                          ),
                          if (widget.session != null) ...[
                            const Divider(height: 24),
                            AccountPanel(session: widget.session!),
                          ],
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),
                  TextField(
                    key: const Key('assistant-question-input'),
                    controller: _controller,
                    maxLength: 300,
                    textInputAction: TextInputAction.send,
                    onSubmitted: _submitQuestion,
                    decoration: InputDecoration(
                      labelText: 'Hỏi về deal, cách dùng hoặc yêu cầu nhắc giờ sale',
                      hintText:
                          'Ví dụ: Nhắc tôi săn sale Bình giữ nhiệt lúc 12:00',
                      border: const OutlineInputBorder(),
                      counterText: '',
                      suffixIcon: IconButton(
                        tooltip: 'Gửi câu hỏi',
                        onPressed: _asking
                            ? null
                            : () => _submitQuestion(_controller.text),
                        icon: const Icon(Icons.send_outlined),
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          'Bộ câu hỏi mẫu tái lập được',
                          style: Theme.of(context).textTheme.titleSmall,
                        ),
                      ),
                      TextButton.icon(
                        key: const Key('assistant-replay-button'),
                        onPressed: _replaying ? null : _runReplayCheck,
                        icon: const Icon(Icons.replay_outlined),
                        label: const Text('Kiểm chứng bộ câu hỏi mẫu'),
                      ),
                    ],
                  ),
                  if (_replaying) ...[
                    const LinearProgressIndicator(
                      semanticsLabel: 'Đang kiểm chứng bộ câu hỏi mẫu',
                    ),
                    const SizedBox(height: 8),
                  ] else if (_replayStatus != null) ...[
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Text(_replayStatus!),
                    ),
                  ],
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (final preset in overview.presetQuestions)
                        ActionChip(
                          key: Key('assistant-preset-${preset.id}'),
                          tooltip: preset.description,
                          label: Text(preset.question),
                          onPressed: _asking
                              ? null
                              : () => _submitPreset(preset.question),
                        ),
                    ],
                  ),
                  if (overview.actionPresets.isNotEmpty) ...[
                    const SizedBox(height: 16),
                    Text(
                      'Đề xuất nhắc giờ sale có xác nhận',
                      style: Theme.of(context).textTheme.titleSmall,
                    ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        for (final actionPreset in overview.actionPresets)
                          ActionChip(
                            key: Key(
                              'assistant-action-preset-${actionPreset.id}',
                            ),
                            avatar: const Icon(Icons.alarm_add, size: 18),
                            tooltip: actionPreset.description,
                            label: Text(actionPreset.question),
                            onPressed: _asking
                                ? null
                                : () => _submitPreset(actionPreset.question),
                          ),
                      ],
                    ),
                  ],
                  if (_asking) ...[
                    const SizedBox(height: 16),
                    const Text('Đang tra cứu dữ liệu ưu đãi và hướng dẫn…'),
                    const SizedBox(height: 8),
                    const LinearProgressIndicator(
                      semanticsLabel: 'Đang tra cứu câu trả lời',
                    ),
                  ],
                  if (_askError != null) ...[
                    const SizedBox(height: 16),
                    _LoadErrorView(
                      message: _askError!,
                      onRetry: _retryLastQuestion,
                    ),
                  ],
                  for (var index = 0; index < _turns.length; index++) ...[
                    const SizedBox(height: 16),
                    _AnswerTurnCard(
                      key: Key('assistant-turn-$index'),
                      turn: _turns[index],
                      isSignedIn: widget.session?.account != null,
                      proposalBusy:
                          _turns[index].actionProposal != null &&
                          _busyProposals.contains(
                            _turns[index].actionProposal!.id,
                          ),
                      proposalError: _turns[index].actionProposal == null
                          ? null
                          : _proposalErrors[_turns[index].actionProposal!.id],
                      proposalReplayed: _turns[index].actionProposal == null
                          ? false
                          : (_replayedProposals[
                                  _turns[index].actionProposal!.id] ??
                              false),
                      proposalPermission: _turns[index].actionProposal == null
                          ? null
                          : _proposalPermissions[
                              _turns[index].actionProposal!.id],
                      onAskAgain: _asking
                          ? null
                          : () => _submitQuestion(_turns[index].question),
                      onOpenRoute: _openRoute,
                      onConfirmProposal:
                          _turns[index].actionProposal == null
                              ? null
                              : () => _confirmProposal(
                                    index,
                                    _turns[index].actionProposal!,
                                  ),
                      onCancelProposal: _turns[index].actionProposal == null
                          ? null
                          : () => _cancelProposal(
                                index,
                                _turns[index].actionProposal!,
                              ),
                      onMockExpireProposal:
                          _turns[index].actionProposal == null
                              ? null
                              : () => _mockExpireProposal(
                                    index,
                                    _turns[index].actionProposal!,
                                  ),
                    ),
                  ],
                  const Divider(height: 32),
                  Text(
                    'Trung tâm trợ giúp',
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                  const SizedBox(height: 8),
                  for (final guide in overview.guides)
                    Card(
                      key: Key('assistant-guide-card-${guide.id}'),
                      child: ListTile(
                        leading: const Icon(Icons.menu_book_outlined),
                        title: Text(guide.title),
                        subtitle: Text('${guide.category}\n${guide.summary}'),
                        isThreeLine: true,
                        trailing: const Icon(Icons.chevron_right),
                        onTap: () => _openRoute(guide.route),
                      ),
                    ),
                ],
              );
            },
          ),
        ],
      ),
    );
  }
}

class _AnswerTurnCard extends StatelessWidget {
  const _AnswerTurnCard({
    super.key,
    required this.turn,
    required this.isSignedIn,
    required this.proposalBusy,
    required this.proposalError,
    required this.proposalReplayed,
    required this.proposalPermission,
    required this.onAskAgain,
    required this.onOpenRoute,
    required this.onConfirmProposal,
    required this.onCancelProposal,
    required this.onMockExpireProposal,
  });

  final AssistantAnswer turn;
  final bool isSignedIn;
  final bool proposalBusy;
  final String? proposalError;
  final bool proposalReplayed;
  final NotificationPermission? proposalPermission;
  final VoidCallback? onAskAgain;
  final ValueChanged<String> onOpenRoute;
  final VoidCallback? onConfirmProposal;
  final VoidCallback? onCancelProposal;
  final VoidCallback? onMockExpireProposal;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final proposal = turn.actionProposal;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Text(
                    'Câu hỏi: ${turn.question}',
                    style: theme.textTheme.titleMedium,
                  ),
                ),
                TextButton(
                  onPressed: onAskAgain,
                  child: const Text('Hỏi lại'),
                ),
              ],
            ),
            if (turn.isInsufficientData) ...[
              const SizedBox(height: 4),
              const Chip(
                avatar: Icon(Icons.info_outline, size: 18),
                label: Text('Thiếu dữ liệu khớp trực tiếp'),
              ),
            ],
            const SizedBox(height: 8),
            Text(turn.answer),
            if (proposal != null) ...[
              const SizedBox(height: 16),
              _ActionProposalCard(
                key: Key('assistant-proposal-card-${proposal.id}'),
                proposal: proposal,
                isSignedIn: isSignedIn,
                busy: proposalBusy,
                error: proposalError,
                replayed: proposalReplayed,
                permission: proposalPermission,
                onConfirm: onConfirmProposal,
                onCancel: onCancelProposal,
                onMockExpire: onMockExpireProposal,
                onOpenSaleClock: () => onOpenRoute(SaleClockScreen.route),
              ),
            ],
            if (turn.deals.isNotEmpty) ...[
              const Divider(height: 24),
              Text('Thẻ ưu đãi mở được', style: theme.textTheme.titleSmall),
              const SizedBox(height: 8),
              for (final deal in turn.deals)
                Card(
                  key: Key('assistant-deal-${deal.id}'),
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    leading: Icon(
                      deal.kind == 'deal'
                          ? Icons.local_offer_outlined
                          : Icons.confirmation_number_outlined,
                    ),
                    title: Text(deal.title),
                    subtitle: Text(
                      '${deal.marketplaceName} · ${deal.categoryName} · '
                      '${deal.expired ? 'Đã hết hạn' : 'Còn hạn'}\n'
                      '${deal.valueLabel} · ${deal.termsSummary}',
                    ),
                    isThreeLine: true,
                    trailing: const Icon(Icons.open_in_new),
                    onTap: () => onOpenRoute(deal.route),
                  ),
                ),
            ],
            if (turn.sources.isNotEmpty) ...[
              const Divider(height: 24),
              Text('Nguồn tham chiếu', style: theme.textTheme.titleSmall),
              const SizedBox(height: 8),
              for (final source in turn.sources)
                Card(
                  key: Key('assistant-source-${source.kind}-${source.id}'),
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    leading: Icon(
                      source.kind == 'guide'
                          ? Icons.article_outlined
                          : Icons.sell_outlined,
                    ),
                    title: Text('Nguồn: ${source.title}'),
                    subtitle: Text('${source.subtitle}\n${source.snippet}'),
                    isThreeLine: true,
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => onOpenRoute(source.route),
                  ),
                ),
            ],
            if (turn.suggestedActions.isNotEmpty) ...[
              const Divider(height: 24),
              Text('Đi đến màn phù hợp', style: theme.textTheme.titleSmall),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final action in turn.suggestedActions)
                    OutlinedButton.icon(
                      key: Key('assistant-action-${action.id}'),
                      onPressed: () => onOpenRoute(action.route),
                      icon: const Icon(Icons.arrow_forward),
                      label: Text(action.label),
                    ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _ActionProposalCard extends StatelessWidget {
  const _ActionProposalCard({
    super.key,
    required this.proposal,
    required this.isSignedIn,
    required this.busy,
    required this.error,
    required this.replayed,
    required this.permission,
    required this.onConfirm,
    required this.onCancel,
    required this.onMockExpire,
    required this.onOpenSaleClock,
  });

  final AssistantActionProposal proposal;
  final bool isSignedIn;
  final bool busy;
  final String? error;
  final bool replayed;
  final NotificationPermission? permission;
  final VoidCallback? onConfirm;
  final VoidCallback? onCancel;
  final VoidCallback? onMockExpire;
  final VoidCallback onOpenSaleClock;

  static String _formatLocalTime(DateTime utc) {
    final local = utc.toLocal();
    String pad(int n) => n.toString().padLeft(2, '0');
    return '${pad(local.day)}/${pad(local.month)}/${local.year} · '
        '${pad(local.hour)}:${pad(local.minute)}:${pad(local.second)} · '
        '${local.timeZoneName}';
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final (statusLabel, statusIcon) = switch (proposal.status) {
      'confirmed' => (
        'Đã xác nhận · Đã lưu lịch nhắc',
        Icons.check_circle_outline,
      ),
      'cancelled' => (
        'Đã hủy đề xuất · Không lưu thay đổi',
        Icons.cancel_outlined,
      ),
      'expired' => (
        'Hết phiên xác nhận · Không lưu thay đổi',
        Icons.timer_off_outlined,
      ),
      _ => ('Chờ xác nhận · Chưa lưu thay đổi', Icons.pending_actions_outlined),
    };

    return Container(
      decoration: BoxDecoration(
        border: Border.all(color: theme.colorScheme.outlineVariant),
        borderRadius: BorderRadius.circular(12),
      ),
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Xem trước đề xuất nhắc giờ sale',
            style: theme.textTheme.titleSmall,
          ),
          const SizedBox(height: 6),
          Chip(
            avatar: Icon(statusIcon, size: 18),
            label: Text(statusLabel),
          ),
          const SizedBox(height: 8),
          Text(
            'Ưu đãi: ${proposal.offerTitle} · ${proposal.marketplaceName} '
            '(${proposal.valueLabel})',
          ),
          const SizedBox(height: 4),
          Text('Thời điểm nhắc dự kiến: ${proposal.triggerLabel}'),
          const SizedBox(height: 4),
          Text('Cơ sở đề xuất: ${proposal.reasonLabel}'),
          const SizedBox(height: 4),
          Text(
            'Hạn phiên xác nhận: ${_formatLocalTime(proposal.expiresAt)}',
          ),
          if (proposal.status == 'pending' && !isSignedIn) ...[
            const SizedBox(height: 8),
            const Text(
              'Đăng nhập tài khoản thành viên ở khung tài khoản phía trên để xác nhận và lưu lịch nhắc.',
            ),
          ],
          if (busy) ...[
            const SizedBox(height: 10),
            const LinearProgressIndicator(
              semanticsLabel: 'Đang xử lý phiên xác nhận hành động',
            ),
          ],
          if (error != null) ...[
            const SizedBox(height: 10),
            Text(
              error!,
              style: TextStyle(color: theme.colorScheme.error),
            ),
          ],
          if (proposal.status == 'pending') ...[
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                FilledButton.icon(
                  key: Key('assistant-proposal-confirm-${proposal.id}'),
                  onPressed: busy ? null : onConfirm,
                  icon: const Icon(Icons.alarm_on),
                  label: const Text('Xác nhận đặt lịch nhắc'),
                ),
                OutlinedButton.icon(
                  key: Key('assistant-proposal-cancel-${proposal.id}'),
                  onPressed: busy ? null : onCancel,
                  icon: const Icon(Icons.close),
                  label: const Text('Hủy đề xuất'),
                ),
                TextButton(
                  key: Key('assistant-proposal-expire-${proposal.id}'),
                  onPressed: busy ? null : onMockExpire,
                  child: const Text('Mô phỏng hết phiên xác nhận'),
                ),
              ],
            ),
          ],
          if (proposal.status == 'expired' && isSignedIn) ...[
            const SizedBox(height: 8),
            TextButton(
              key: Key('assistant-proposal-confirm-expired-${proposal.id}'),
              onPressed: busy ? null : onConfirm,
              child: const Text('Thử gửi xác nhận sau khi hết hạn'),
            ),
          ],
          if (proposal.status == 'confirmed' && proposal.reminder != null) ...[
            const Divider(height: 20),
            Text(
              replayed
                  ? 'Phát lại xác nhận: Giữ nguyên lịch nhắc đã lưu, không tạo lịch trùng.'
                  : 'Kết quả thực thi: Đã lưu lịch nhắc giờ sale thành công.',
              style: theme.textTheme.bodyMedium,
            ),
            const SizedBox(height: 4),
            SelectableText('Mã lịch nhắc: ${proposal.reminder!.id}'),
            const SizedBox(height: 4),
            Text(
              'Giờ thiết bị: ${_formatLocalTime(proposal.reminder!.triggerAt)}',
            ),
            if (permission == NotificationPermission.denied) ...[
              const SizedBox(height: 6),
              Text(
                kIsWeb
                    ? 'Lịch đã lưu. Cho phép Thông báo trong quyền của trang để nhận thêm cảnh báo hệ thống ngoài thông báo trong app.'
                    : 'Lịch đã lưu. Bật thông báo cho Noti trong Cài đặt hệ thống để nhận cảnh báo trên thiết bị.',
              ),
            ],
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                FilledButton.tonalIcon(
                  key: Key('assistant-open-sale-clock-${proposal.id}'),
                  onPressed: onOpenSaleClock,
                  icon: const Icon(Icons.access_alarm),
                  label: const Text('Mở Đồng hồ săn sale'),
                ),
                OutlinedButton.icon(
                  key: Key('assistant-proposal-replay-${proposal.id}'),
                  onPressed: busy ? null : onConfirm,
                  icon: const Icon(Icons.replay),
                  label: const Text('Gửi lại xác nhận'),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

class AssistantGuideScreen extends StatefulWidget {
  const AssistantGuideScreen({
    super.key,
    required this.api,
    required this.guideId,
  });

  final AssistantApi api;
  final String guideId;

  static String location(String guideId) =>
      '/assistant/guides/${Uri.encodeComponent(guideId)}';

  @override
  State<AssistantGuideScreen> createState() => _AssistantGuideScreenState();
}

class _AssistantGuideScreenState extends State<AssistantGuideScreen> {
  late Future<AssistantGuideDetail> _request = widget.api.loadGuide(
    widget.guideId,
  );

  void _reload() {
    setState(() {
      _request = widget.api.loadGuide(widget.guideId);
    });
  }

  @override
  Widget build(BuildContext context) {
    return BrowseScreen(
      title: 'Chi tiết hướng dẫn',
      children: [
        FutureBuilder<AssistantGuideDetail>(
          future: _request,
          builder: (context, snapshot) {
            if (snapshot.connectionState != ConnectionState.done) {
              return const LinearProgressIndicator(
                semanticsLabel: 'Đang tải bài hướng dẫn',
              );
            }
            if (snapshot.hasError) {
              return _LoadErrorView(
                message: 'Không tìm thấy hoặc không thể tải bài hướng dẫn.',
                onRetry: _reload,
              );
            }
            final guide = snapshot.requireData;
            final theme = Theme.of(context);
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(guide.category, style: theme.textTheme.labelLarge),
                const SizedBox(height: 4),
                Text(guide.title, style: theme.textTheme.titleLarge),
                const SizedBox(height: 8),
                Text(guide.summary),
                const Divider(height: 28),
                Text('Các bước thực hiện', style: theme.textTheme.titleMedium),
                const SizedBox(height: 8),
                for (var index = 0; index < guide.steps.length; index++)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Text('${index + 1}. ${guide.steps[index]}'),
                  ),
                if (guide.notes.isNotEmpty) ...[
                  const Divider(height: 24),
                  Text('Lưu ý', style: theme.textTheme.titleMedium),
                  const SizedBox(height: 8),
                  for (final note in guide.notes)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 6),
                      child: Text('• $note'),
                    ),
                ],
                const Divider(height: 24),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    FilledButton.icon(
                      onPressed: () => Navigator.of(
                        context,
                      ).pushNamed<void>(guide.primaryAction.route),
                      icon: const Icon(Icons.arrow_forward),
                      label: Text(guide.primaryAction.label),
                    ),
                    OutlinedButton.icon(
                      onPressed: () => Navigator.of(
                        context,
                      ).pushNamed<void>(guide.secondaryAction.route),
                      icon: const Icon(Icons.open_in_new),
                      label: Text(guide.secondaryAction.label),
                    ),
                  ],
                ),
              ],
            );
          },
        ),
      ],
    );
  }
}

class _LoadErrorView extends StatelessWidget {
  const _LoadErrorView({required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(message),
      TextButton(onPressed: onRetry, child: const Text('Thử lại')),
    ],
  );
}
