import 'package:dio/dio.dart';
import 'package:material_ui/material_ui.dart';

import 'auth_session.dart';
import 'browse_screen.dart';
import 'community_missions_screen.dart';
import 'complaints_screen.dart';
import 'daily_missions_screen.dart';
import 'deal_shares_screen.dart';
import 'loyalty_checkin_screen.dart';
import 'referrals_screen.dart';
import 'reward_events_screen.dart';
import 'rewards_screen.dart';

class PointsWalletScreen extends StatelessWidget {
  const PointsWalletScreen({
    super.key,
    required this.api,
    required this.session,
  });

  static const route = '/points-wallet';

  final Dio api;
  final AuthSession session;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: session,
    builder: (context, _) {
      final account = session.account;
      if (account == null || session.status != SessionStatus.ready) {
        return const BrowseScreen(
          title: 'Ví điểm',
          children: [Text('Đăng nhập để xem Ví điểm.')],
        );
      }
      return _AccountWallet(
        key: ObjectKey(account),
        api: api,
        session: session,
      );
    },
  );
}

class _AccountWallet extends StatefulWidget {
  const _AccountWallet({super.key, required this.api, required this.session});

  final Dio api;
  final AuthSession session;

  @override
  State<_AccountWallet> createState() => _AccountWalletState();
}

class _AccountWalletState extends State<_AccountWallet> {
  late Future<_Wallet> _wallet = _load();
  bool _simulating = false;

  Future<_Wallet> _load() async {
    final response = await widget.session.authorized(
      (options) => widget.api.get<Map<String, dynamic>>(
        '/account/points-wallet',
        options: options,
      ),
    );
    return _Wallet(response.data!);
  }

  void _refresh() {
    final wallet = _load();
    setState(() {
      _wallet = wallet;
    });
  }

  Future<void> _openRewards() async {
    await Navigator.of(context).pushNamed<void>(RewardsScreen.catalogRoute);
    if (mounted) _refresh();
  }

  Future<void> _simulateSettlement(_OrderLine order, String scenario) async {
    if (_simulating) return;
    setState(() => _simulating = true);
    final returned = scenario == 'returned';
    final action = returned ? 'mock-events' : 'mock-settlement';
    final version = order.sourceVersion < 3 ? 3 : order.sourceVersion + 1;
    try {
      await widget.session.authorized(
        (options) => widget.api.post<void>(
          '/affiliate/orders/${order.id}/$action',
          data: returned
              ? {
                  'eventId': 'mock-return:${order.id}:$version',
                  'version': version,
                  'status': scenario,
                }
              : {'scenario': scenario},
          options: options,
        ),
      );
      if (mounted) _refresh();
    } catch (error) {
      if (!mounted) return;
      final alreadySettled =
          error is DioException && error.response?.statusCode == 409;
      if (alreadySettled) _refresh();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            alreadySettled
                ? 'Đơn đã được xử lý.'
                : 'Không thể mô phỏng kết quả. Hãy thử lại.',
          ),
        ),
      );
    } finally {
      if (mounted) setState(() => _simulating = false);
    }
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<_Wallet>(
    future: _wallet,
    builder: (context, snapshot) {
      final loading = snapshot.connectionState == ConnectionState.waiting;
      final busy = loading || _simulating;
      return BrowseScreen(
        title: 'Ví điểm',
        actions: [
          IconButton(
            tooltip: 'Làm mới Ví điểm',
            onPressed: busy ? null : _refresh,
            icon: const Icon(Icons.refresh),
          ),
        ],
        children: [
          if (busy) const LinearProgressIndicator(),
          if (snapshot.hasError && !loading) ...[
            const Text('Không thể tải Ví điểm.'),
            TextButton(onPressed: _refresh, child: const Text('Thử lại')),
          ] else if (snapshot.data case final wallet?)
            ..._walletContent(context, wallet, busy: busy),
        ],
      );
    },
  );

  List<Widget> _walletContent(
    BuildContext context,
    _Wallet wallet, {
    required bool busy,
  }) {
    final heading = Theme.of(context).textTheme.titleLarge;
    final entriesByOrder = <String, List<_LedgerEntry>>{};
    for (final entry in wallet.entries) {
      if (entry.orderLineId case final orderLineId?) {
        (entriesByOrder[orderLineId] ??= []).add(entry);
      }
    }
    return [
      Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('${wallet.available} điểm khả dụng', style: heading),
              Text('${wallet.pending} điểm chờ duyệt'),
              if (wallet.heldPoints > 0)
                Text('${wallet.heldPoints} điểm đang giữ'),
              if (wallet.pointsDebt > 0)
                Text('${wallet.pointsDebt} điểm cần bù từ lần tích điểm sau'),
            ],
          ),
        ),
      ),
      Align(
        alignment: Alignment.centerLeft,
        child: FilledButton(
          onPressed: busy ? null : _openRewards,
          child: const Text('Đổi quà'),
        ),
      ),
      Align(
        alignment: Alignment.centerLeft,
        child: Wrap(
          spacing: 8,
          children: [
            TextButton(
              onPressed: busy
                  ? null
                  : () async {
                      await Navigator.of(
                        context,
                      ).pushNamed<void>(ComplaintsScreen.route);
                      if (mounted) _refresh();
                    },
              child: const Text('Khiếu nại'),
            ),
            TextButton(
              onPressed: busy
                  ? null
                  : () async {
                      await Navigator.of(
                        context,
                      ).pushNamed<void>(LoyaltyCheckInScreen.route);
                      if (mounted) _refresh();
                    },
              child: const Text('Điểm danh & hạng'),
            ),
            TextButton(
              onPressed: busy
                  ? null
                  : () async {
                      await Navigator.of(
                        context,
                      ).pushNamed<void>(DailyMissionsScreen.route);
                      if (mounted) _refresh();
                    },
              child: const Text('Nhiệm vụ hằng ngày'),
            ),
            TextButton(
              onPressed: busy
                  ? null
                  : () async {
                      await Navigator.of(
                        context,
                      ).pushNamed<void>(CommunityMissionsScreen.route);
                      if (mounted) _refresh();
                    },
              child: const Text('Nhiệm vụ cộng đồng'),
            ),
            TextButton(
              onPressed: busy
                  ? null
                  : () async {
                      await Navigator.of(
                        context,
                      ).pushNamed<void>(ReferralsScreen.route);
                      if (mounted) _refresh();
                    },
              child: const Text('Giới thiệu bạn bè'),
            ),
            TextButton(
              onPressed: busy
                  ? null
                  : () async {
                      await Navigator.of(
                        context,
                      ).pushNamed<void>(DealSharesScreen.route);
                      if (mounted) _refresh();
                    },
              child: const Text('Chia sẻ deal & Bảng vàng'),
            ),
            TextButton(
              onPressed: busy
                  ? null
                  : () async {
                      await Navigator.of(
                        context,
                      ).pushNamed<void>(RewardEventsScreen.route);
                      if (mounted) _refresh();
                    },
              child: const Text('Sự kiện có thưởng'),
            ),
          ],
        ),
      ),
      const SizedBox(height: 24),
      Text('Đơn tích điểm', style: heading),
      if (wallet.orders.isEmpty) const Text('Chưa có đơn tích điểm.'),
      for (final order in wallet.orders)
        Card(
          key: ValueKey(order.id),
          child: ExpansionTile(
            title: Text(order.productName),
            subtitle: Text(
              '${order.marketplaceName} · ${order.statusLabel}\n${order.orderNumber}',
            ),
            children: [
              for (final entry in entriesByOrder[order.id] ?? <_LedgerEntry>[])
                ListTile(
                  title: Text(entry.label),
                  subtitle: switch (entry.reason) {
                    final reason? => Text(reason),
                    null => null,
                  },
                ),
              TextButton(
                onPressed: busy
                    ? null
                    : () => Navigator.of(context).pushNamed<void>(
                        ComplaintsScreen.createRoute,
                        arguments: (
                          marketplaceId: order.marketplaceId,
                          orderNumber: order.orderNumber,
                        ),
                      ),
                child: const Text('Khiếu nại đơn này'),
              ),
              if (order.status == 'pending' || order.status == 'approved')
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
                  child: Wrap(
                    spacing: 8,
                    children: [
                      if (order.status == 'pending') ...[
                        OutlinedButton(
                          onPressed: busy
                              ? null
                              : () => _simulateSettlement(order, 'approved'),
                          child: const Text('Mô phỏng duyệt điểm'),
                        ),
                        OutlinedButton(
                          onPressed: busy
                              ? null
                              : () => _simulateSettlement(order, 'rejected'),
                          child: const Text('Mô phỏng từ chối điểm'),
                        ),
                      ],
                      OutlinedButton(
                        onPressed: busy
                            ? null
                            : () => _simulateSettlement(order, 'returned'),
                        child: const Text('Mô phỏng hoàn dòng này'),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      const SizedBox(height: 24),
      Text('Lịch sử điểm', style: heading),
      if (wallet.entries.isEmpty) const Text('Chưa có bút toán.'),
      for (final entry in wallet.entries)
        Card(
          child: ListTile(
            title: Text(entry.label),
            subtitle: Text([entry.source, ?entry.reason].join('\n')),
            onTap: entry.complaintId != null
                ? () => Navigator.of(context).pushNamed<void>(
                    '${ComplaintsScreen.route}/${entry.complaintId}',
                  )
                : entry.checkInId != null
                ? () async {
                    await Navigator.of(
                      context,
                    ).pushNamed<void>(LoyaltyCheckInScreen.route);
                    if (mounted) _refresh();
                  }
                : entry.missionParticipationId != null
                ? () async {
                    await Navigator.of(
                      context,
                    ).pushNamed<void>(DailyMissionsScreen.route);
                    if (mounted) _refresh();
                  }
                : entry.communityMissionClaimId != null
                ? () async {
                    await Navigator.of(context).pushNamed<void>(
                      CommunityMissionsScreen.claimRoute(
                        entry.communityMissionClaimId!,
                      ),
                    );
                    if (mounted) _refresh();
                  }
                : entry.referralRewardId != null
                ? () async {
                    await Navigator.of(
                      context,
                    ).pushNamed<void>(ReferralsScreen.route);
                    if (mounted) _refresh();
                  }
                : entry.dealShareOrderId != null
                ? () async {
                    await Navigator.of(context).pushNamed<void>(
                      DealSharesScreen.location(
                        campaignKey: entry.dealShareCampaignKey,
                      ),
                    );
                    if (mounted) _refresh();
                  }
                : entry.rewardEventPlayId != null
                ? () async {
                    await Navigator.of(context).pushNamed<void>(
                      RewardEventsScreen.location(
                        eventKey: entry.rewardEventKey,
                      ),
                    );
                    if (mounted) _refresh();
                  }
                : null,
          ),
        ),
    ];
  }
}

class _Wallet {
  _Wallet(Map<String, dynamic> data)
    : available = data['balances']['available'] as int,
      pending = data['balances']['pending'] as int,
      heldPoints = data['heldPoints'] as int? ?? 0,
      pointsDebt = data['pointsDebt'] as int,
      orders = (data['orders'] as List).cast<Map<String, dynamic>>().map(
        _OrderLine.new,
      ),
      entries = (data['entries'] as List)
          .cast<Map<String, dynamic>>()
          .map(_LedgerEntry.new)
          .toList();

  final int available;
  final int pending;
  final int heldPoints;
  final int pointsDebt;
  final Iterable<_OrderLine> orders;
  final List<_LedgerEntry> entries;
}

class _OrderLine {
  _OrderLine(Map<String, dynamic> data)
    : id = data['id'] as String,
      productName = data['productName'] as String,
      marketplaceId = data['marketplaceId'] as String,
      marketplaceName = data['marketplaceName'] as String,
      orderNumber = data['orderNumber'] as String,
      sourceVersion = data['sourceVersion'] as int,
      status = data['status'] as String;

  final String id;
  final String productName;
  final String marketplaceId;
  final String marketplaceName;
  final String orderNumber;
  final int sourceVersion;
  final String status;

  String get statusLabel => switch (status) {
    'approved' => 'Đã duyệt điểm',
    'rejected' => 'Bị từ chối',
    'returned' => 'Đã hoàn hàng',
    _ => 'Chờ duyệt',
  };
}

class _LedgerEntry {
  _LedgerEntry(Map<String, dynamic> data)
    : balance = data['balance'] as String,
      points = data['points'] as int,
      source =
          (data['orderNumber'] ??
                  data['giftTitle'] ??
                  data['complaintCode'] ??
                  data['checkInTitle'] ??
                  data['missionTitle'] ??
                  data['communityMissionTitle'] ??
                  data['referralTitle'] ??
                  data['dealShareTitle'] ??
                  data['rewardEventTitle'])
              as String,
      orderLineId = data['orderLineId'] as String?,
      complaintId = data['complaintId'] as String?,
      checkInId = data['checkInId'] as String?,
      missionParticipationId = data['missionParticipationId'] as String?,
      communityMissionClaimId = data['communityMissionClaimId'] as String?,
      referralRewardId = data['referralRewardId'] as String?,
      dealShareOrderId = data['dealShareOrderId'] as String?,
      dealShareCampaignKey = data['dealShareCampaignKey'] as String?,
      rewardEventPlayId = data['rewardEventPlayId'] as String?,
      rewardEventKey = data['rewardEventKey'] as String?,
      reason = data['reason'] as String?;

  final String balance;
  final int points;
  final String source;
  final String? orderLineId;
  final String? complaintId;
  final String? checkInId;
  final String? missionParticipationId;
  final String? communityMissionClaimId;
  final String? referralRewardId;
  final String? dealShareOrderId;
  final String? dealShareCampaignKey;
  final String? rewardEventPlayId;
  final String? rewardEventKey;
  final String? reason;

  String get label {
    final amount = points > 0 ? '+$points' : '$points';
    final status = balance == 'pending' ? 'chờ duyệt' : 'khả dụng';
    return '$amount điểm $status';
  }
}
