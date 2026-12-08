import 'package:dio/dio.dart';

import 'auth_session.dart';
import 'sale_reminders.dart';

class AssistantApi {
  const AssistantApi(this._api);

  static const _basePath = '/assistant';
  final Dio _api;

  Future<AssistantOverview> loadOverview() async {
    final response = await _api.get<Map<String, dynamic>>('$_basePath/overview');
    return AssistantOverview.fromJson(response.data!);
  }

  Future<AssistantGuideDetail> loadGuide(String guideId) async {
    final response = await _api.get<Map<String, dynamic>>(
      '$_basePath/guides/${Uri.encodeComponent(guideId)}',
    );
    return AssistantGuideDetail.fromJson(response.data!);
  }

  Future<AssistantAnswer> ask(
    String question, {
    AuthSession? session,
    DateTime? clientNow,
  }) async {
    final payload = <String, dynamic>{
      'question': question,
      if (clientNow != null) ...{
        'clientNow': clientNow.toUtc().toIso8601String(),
        'timeZone': 'Asia/Ho_Chi_Minh',
      },
    };
    if (session != null &&
        session.status == SessionStatus.ready &&
        session.account != null) {
      final response = await session.authorized(
        (options) => _api.post<Map<String, dynamic>>(
          '$_basePath/ask',
          data: payload,
          options: options,
        ),
      );
      return AssistantAnswer.fromJson(response.data!);
    }
    final response = await _api.post<Map<String, dynamic>>(
      '$_basePath/ask',
      data: payload,
    );
    return AssistantAnswer.fromJson(response.data!);
  }

  Future<AssistantReplaySummary> replay() async {
    final response = await _api.post<Map<String, dynamic>>(
      '$_basePath/replay',
      data: const <String, dynamic>{},
    );
    return AssistantReplaySummary.fromJson(response.data!);
  }

  Future<AssistantActionExecutionResult> confirmProposal(
    String proposalId, {
    required AuthSession session,
  }) async {
    final path = '$_basePath/actions/${Uri.encodeComponent(proposalId)}/confirm';
    final response = await session.authorized(
      (options) => _api.post<Map<String, dynamic>>(
        path,
        data: const <String, dynamic>{},
        options: options,
      ),
    );
    return AssistantActionExecutionResult.fromJson(response.data!);
  }

  Future<AssistantActionProposal> cancelProposal(
    String proposalId, {
    AuthSession? session,
  }) async {
    final path = '$_basePath/actions/${Uri.encodeComponent(proposalId)}/cancel';
    final response = await _postOptionallyAuthorized(path, session: session);
    return AssistantActionProposal.fromJson(
      response.data!['proposal'] as Map<String, dynamic>,
    );
  }

  Future<AssistantActionProposal> mockExpireProposal(
    String proposalId, {
    AuthSession? session,
  }) async {
    final path =
        '$_basePath/actions/${Uri.encodeComponent(proposalId)}/mock-expire';
    final response = await _postOptionallyAuthorized(path, session: session);
    return AssistantActionProposal.fromJson(
      response.data!['proposal'] as Map<String, dynamic>,
    );
  }

  Future<Response<Map<String, dynamic>>> _postOptionallyAuthorized(
    String path, {
    AuthSession? session,
  }) {
    if (session != null &&
        session.status == SessionStatus.ready &&
        session.account != null) {
      return session.authorized(
        (options) => _api.post<Map<String, dynamic>>(
          path,
          data: const <String, dynamic>{},
          options: options,
        ),
      );
    }
    return _api.post<Map<String, dynamic>>(
      path,
      data: const <String, dynamic>{},
    );
  }
}

class AssistantProviderInfo {
  AssistantProviderInfo.fromJson(Map<String, dynamic> json)
    : name = json['name'] as String,
      model = json['model'] as String,
      deterministic = json['deterministic'] == true,
      requiresAccount = json['requiresAccount'] == true,
      requiresApiKey = json['requiresApiKey'] == true;

  final String name;
  final String model;
  final bool deterministic;
  final bool requiresAccount;
  final bool requiresApiKey;
}

class AssistantPresetQuestion {
  AssistantPresetQuestion.fromJson(Map<String, dynamic> json)
    : id = json['id'] as String,
      categoryLabel = json['categoryLabel'] as String,
      question = json['question'] as String,
      description = json['description'] as String;

  final String id;
  final String categoryLabel;
  final String question;
  final String description;
}

class AssistantAction {
  AssistantAction.fromJson(Map<String, dynamic> json)
    : id = json['id'] as String,
      label = json['label'] as String,
      description = json['description'] as String,
      route = json['route'] as String;

  final String id;
  final String label;
  final String description;
  final String route;
}

class AssistantGuideSummary {
  AssistantGuideSummary.fromJson(Map<String, dynamic> json)
    : id = json['id'] as String,
      title = json['title'] as String,
      category = json['category'] as String,
      summary = json['summary'] as String,
      route = json['route'] as String,
      primaryAction = AssistantAction.fromJson(
        json['primaryAction'] as Map<String, dynamic>,
      ),
      secondaryAction = AssistantAction.fromJson(
        json['secondaryAction'] as Map<String, dynamic>,
      );

  final String id;
  final String title;
  final String category;
  final String summary;
  final String route;
  final AssistantAction primaryAction;
  final AssistantAction secondaryAction;
}

class AssistantGuideDetail {
  AssistantGuideDetail.fromJson(Map<String, dynamic> json)
    : id = json['id'] as String,
      title = json['title'] as String,
      category = json['category'] as String,
      summary = json['summary'] as String,
      steps = (json['steps'] as List<dynamic>).cast<String>(),
      notes = (json['notes'] as List<dynamic>).cast<String>(),
      primaryAction = AssistantAction.fromJson(
        json['primaryAction'] as Map<String, dynamic>,
      ),
      secondaryAction = AssistantAction.fromJson(
        json['secondaryAction'] as Map<String, dynamic>,
      );

  final String id;
  final String title;
  final String category;
  final String summary;
  final List<String> steps;
  final List<String> notes;
  final AssistantAction primaryAction;
  final AssistantAction secondaryAction;
}

class AssistantOverview {
  AssistantOverview.fromJson(Map<String, dynamic> json)
    : provider = AssistantProviderInfo.fromJson(
        json['provider'] as Map<String, dynamic>,
      ),
      presetQuestions = _readRows(
        json['presetQuestions'],
        AssistantPresetQuestion.fromJson,
      ),
      actionPresets = _readRows(
        json['actionPresets'],
        AssistantPresetQuestion.fromJson,
      ),
      guides = _readRows(json['guides'], AssistantGuideSummary.fromJson);

  final AssistantProviderInfo provider;
  final List<AssistantPresetQuestion> presetQuestions;
  final List<AssistantPresetQuestion> actionPresets;
  final List<AssistantGuideSummary> guides;
}

class AssistantSource {
  AssistantSource.fromJson(Map<String, dynamic> json)
    : id = json['id'] as String,
      kind = json['kind'] as String,
      title = json['title'] as String,
      subtitle = json['subtitle'] as String,
      snippet = json['snippet'] as String,
      route = json['route'] as String,
      expired = json['expired'] == true;

  final String id;
  final String kind;
  final String title;
  final String subtitle;
  final String snippet;
  final String route;
  final bool expired;
}

class AssistantDealCard {
  AssistantDealCard.fromJson(Map<String, dynamic> json)
    : id = json['id'] as String,
      kind = json['kind'] as String,
      title = json['title'] as String,
      description = json['description'] as String,
      marketplaceId = json['marketplaceId'] as String,
      marketplaceName = json['marketplaceName'] as String,
      categoryId = json['categoryId'] as String,
      categoryName = json['categoryName'] as String,
      priceVnd = json['priceVnd'] as int?,
      voucherCode = json['voucherCode'] as String?,
      valueLabel = json['valueLabel'] as String,
      termsSummary = json['termsSummary'] as String,
      hasTerms = json['hasTerms'] == true,
      expired = json['expired'] == true,
      route = json['route'] as String;

  final String id;
  final String kind;
  final String title;
  final String description;
  final String marketplaceId;
  final String marketplaceName;
  final String categoryId;
  final String categoryName;
  final int? priceVnd;
  final String? voucherCode;
  final String valueLabel;
  final String termsSummary;
  final bool hasTerms;
  final bool expired;
  final String route;
}

class AssistantScheduledReminder {
  AssistantScheduledReminder.fromJson(Map<String, dynamic> json)
    : id = json['id'] as String,
      offerId = json['offerId'] as String,
      offerTitle = json['offerTitle'] as String,
      marketplaceId = json['marketplaceId'] as String,
      marketplaceName = json['marketplaceName'] as String,
      triggerAt = DateTime.parse(json['triggerAt'] as String).toUtc(),
      timeZone = json['timeZone'] as String,
      source = json['source'] as String,
      state = json['state'] as String;

  final String id;
  final String offerId;
  final String offerTitle;
  final String marketplaceId;
  final String marketplaceName;
  final DateTime triggerAt;
  final String timeZone;
  final String source;
  final String state;

  SaleReminder toLocalReminder() => SaleReminder(
    id: id,
    offerId: offerId,
    title: offerTitle,
    at: triggerAt,
    delivered: state == 'delivered',
  );
}

class AssistantActionProposal {
  const AssistantActionProposal({
    required this.id,
    required this.kind,
    required this.status,
    required this.offerId,
    required this.offerTitle,
    required this.marketplaceId,
    required this.marketplaceName,
    required this.priceVnd,
    required this.valueLabel,
    required this.triggerAt,
    required this.timeZone,
    required this.triggerLabel,
    required this.reasonLabel,
    required this.requiresAccount,
    required this.boundToAccount,
    required this.createdAt,
    required this.expiresAt,
    required this.confirmedAt,
    required this.cancelledAt,
    required this.reminder,
  });

  factory AssistantActionProposal.fromJson(Map<String, dynamic> json) =>
      AssistantActionProposal(
        id: json['id'] as String,
        kind: json['kind'] as String,
        status: json['status'] as String,
        offerId: json['offerId'] as String,
        offerTitle: json['offerTitle'] as String,
        marketplaceId: json['marketplaceId'] as String,
        marketplaceName: json['marketplaceName'] as String,
        priceVnd: json['priceVnd'] as int?,
        valueLabel: json['valueLabel'] as String,
        triggerAt: DateTime.parse(json['triggerAt'] as String).toUtc(),
        timeZone: json['timeZone'] as String,
        triggerLabel: json['triggerLabel'] as String,
        reasonLabel: json['reasonLabel'] as String,
        requiresAccount: json['requiresAccount'] == true,
        boundToAccount: json['boundToAccount'] == true,
        createdAt: DateTime.parse(json['createdAt'] as String).toUtc(),
        expiresAt: DateTime.parse(json['expiresAt'] as String).toUtc(),
        confirmedAt: json['confirmedAt'] == null
            ? null
            : DateTime.parse(json['confirmedAt'] as String).toUtc(),
        cancelledAt: json['cancelledAt'] == null
            ? null
            : DateTime.parse(json['cancelledAt'] as String).toUtc(),
        reminder: json['reminder'] == null
            ? null
            : AssistantScheduledReminder.fromJson(
                json['reminder'] as Map<String, dynamic>,
              ),
      );

  final String id;
  final String kind;
  final String status;
  final String offerId;
  final String offerTitle;
  final String marketplaceId;
  final String marketplaceName;
  final int? priceVnd;
  final String valueLabel;
  final DateTime triggerAt;
  final String timeZone;
  final String triggerLabel;
  final String reasonLabel;
  final bool requiresAccount;
  final bool boundToAccount;
  final DateTime createdAt;
  final DateTime expiresAt;
  final DateTime? confirmedAt;
  final DateTime? cancelledAt;
  final AssistantScheduledReminder? reminder;

  AssistantActionProposal copyWithStatus(String nextStatus) =>
      AssistantActionProposal(
        id: id,
        kind: kind,
        status: nextStatus,
        offerId: offerId,
        offerTitle: offerTitle,
        marketplaceId: marketplaceId,
        marketplaceName: marketplaceName,
        priceVnd: priceVnd,
        valueLabel: valueLabel,
        triggerAt: triggerAt,
        timeZone: timeZone,
        triggerLabel: triggerLabel,
        reasonLabel: reasonLabel,
        requiresAccount: requiresAccount,
        boundToAccount: boundToAccount,
        createdAt: createdAt,
        expiresAt: expiresAt,
        confirmedAt: confirmedAt,
        cancelledAt: cancelledAt,
        reminder: reminder,
      );
}

class AssistantActionExecutionResult {
  AssistantActionExecutionResult.fromJson(Map<String, dynamic> json)
    : outcome = json['outcome'] as String,
      replayed = json['replayed'] == true,
      proposal = AssistantActionProposal.fromJson(
        json['proposal'] as Map<String, dynamic>,
      ),
      reminder = json['reminder'] == null
          ? null
          : AssistantScheduledReminder.fromJson(
              json['reminder'] as Map<String, dynamic>,
            );

  final String outcome;
  final bool replayed;
  final AssistantActionProposal proposal;
  final AssistantScheduledReminder? reminder;
}

class AssistantAnswer {
  const AssistantAnswer({
    required this.question,
    required this.normalizedQuestion,
    required this.intent,
    required this.status,
    required this.missingDataReason,
    required this.answer,
    required this.sources,
    required this.deals,
    required this.suggestedActions,
    required this.actionProposal,
    required this.provider,
  });

  factory AssistantAnswer.fromJson(Map<String, dynamic> json) =>
      AssistantAnswer(
        question: json['question'] as String,
        normalizedQuestion: json['normalizedQuestion'] as String,
        intent: json['intent'] as String,
        status: json['status'] as String,
        missingDataReason: json['missingDataReason'] as String,
        answer: json['answer'] as String,
        sources: _readRows(json['sources'], AssistantSource.fromJson),
        deals: _readRows(json['deals'], AssistantDealCard.fromJson),
        suggestedActions: _readRows(
          json['suggestedActions'],
          AssistantAction.fromJson,
        ),
        actionProposal: json['actionProposal'] == null
            ? null
            : AssistantActionProposal.fromJson(
                json['actionProposal'] as Map<String, dynamic>,
              ),
        provider: AssistantProviderInfo.fromJson(
          json['provider'] as Map<String, dynamic>,
        ),
      );

  final String question;
  final String normalizedQuestion;
  final String intent;
  final String status;
  final String missingDataReason;
  final String answer;
  final List<AssistantSource> sources;
  final List<AssistantDealCard> deals;
  final List<AssistantAction> suggestedActions;
  final AssistantActionProposal? actionProposal;
  final AssistantProviderInfo provider;

  bool get isInsufficientData => status == 'insufficient_data';

  AssistantAnswer copyWithProposal(AssistantActionProposal nextProposal) =>
      AssistantAnswer(
        question: question,
        normalizedQuestion: normalizedQuestion,
        intent: intent,
        status: status,
        missingDataReason: missingDataReason,
        answer: answer,
        sources: sources,
        deals: deals,
        suggestedActions: suggestedActions,
        actionProposal: nextProposal,
        provider: provider,
      );
}

class AssistantReplaySummary {
  AssistantReplaySummary.fromJson(Map<String, dynamic> json)
    : deterministic = json['deterministic'] == true,
      totalQuestions = json['totalQuestions'] as int,
      insufficientDataCount = json['insufficientDataCount'] as int;

  final bool deterministic;
  final int totalQuestions;
  final int insufficientDataCount;
}

List<T> _readRows<T>(
  dynamic rows,
  T Function(Map<String, dynamic>) read,
) => ((rows as List<dynamic>?) ?? const <dynamic>[])
    .cast<Map<String, dynamic>>()
    .map(read)
    .toList();
