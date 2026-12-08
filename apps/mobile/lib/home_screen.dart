import 'package:dio/dio.dart';
import 'package:material_ui/material_ui.dart';

import 'account_panel.dart';
import 'affiliate_purchase_screen.dart';
import 'api_server_dialog.dart';
import 'assistant_screen.dart';
import 'auth_session.dart';
import 'browse_screen.dart';
import 'community_api.dart';
import 'community_missions_screen.dart';
import 'daily_missions_screen.dart';
import 'deal_shares_screen.dart';
import 'home_catalog.dart';
import 'local_smoke.dart';
import 'loyalty_checkin_screen.dart';
import 'offer_details_screen.dart';
import 'price_comparison_screen.dart';
import 'referrals_screen.dart';
import 'reward_events_screen.dart';
import 'sale_clock_screen.dart';

class HomeScreen extends StatelessWidget {
  const HomeScreen({
    super.key,
    required this.session,
    required this.api,
    this.onApiServerChanged,
  });

  final AuthSession session;
  final Dio api;
  final VoidCallback? onApiServerChanged;

  @override
  Widget build(BuildContext context) {
    return BrowseScreen(
      title: 'Noti',
      actions: [
        TextButton(
          onPressed: () => AffiliatePurchaseScreen.open(context),
          child: const Text('Dán link'),
        ),
        TextButton(
          onPressed: () => Navigator.of(context).pushNamed<void>('/deals'),
          child: const Text('Deal Feed'),
        ),
        const _CommunityButton(),
        IconButton(
          tooltip: 'Máy chủ API',
          onPressed: () async {
            final changed = await ApiServerConfig.showConfigDialog(
              context,
              api,
            );
            if (changed) onApiServerChanged?.call();
          },
          icon: const Icon(Icons.dns_outlined),
        ),
      ],
      children: [
        AccountPanel(session: session),
        const Divider(height: 32),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            OutlinedButton.icon(
              onPressed: () =>
                  Navigator.of(context)
                      .pushNamed<void>(PriceSearchScreen.route),
              icon: const Icon(Icons.compare_arrows),
              label: const Text('So sánh giá'),
            ),
            OutlinedButton.icon(
              onPressed: () =>
                  Navigator.of(context).pushNamed<void>(SaleClockScreen.route),
              icon: const Icon(Icons.timer_outlined),
              label: const Text('Đồng hồ săn sale'),
            ),
            OutlinedButton.icon(
              onPressed: () => Navigator.of(
                context,
              ).pushNamed<void>(LoyaltyCheckInScreen.route),
              icon: const Icon(Icons.event_available_outlined),
              label: const Text('Điểm danh & hạng'),
            ),
            OutlinedButton.icon(
              onPressed: () => Navigator.of(
                context,
              ).pushNamed<void>(DailyMissionsScreen.route),
              icon: const Icon(Icons.task_alt_outlined),
              label: const Text('Nhiệm vụ hằng ngày'),
            ),
            OutlinedButton.icon(
              onPressed: () => Navigator.of(
                context,
              ).pushNamed<void>(CommunityMissionsScreen.route),
              icon: const Icon(Icons.verified_outlined),
              label: const Text('Nhiệm vụ cộng đồng'),
            ),
            OutlinedButton.icon(
              onPressed: () => Navigator.of(
                context,
              ).pushNamed<void>(ReferralsScreen.route),
              icon: const Icon(Icons.person_add_alt_1_outlined),
              label: const Text('Giới thiệu bạn bè'),
            ),
            OutlinedButton.icon(
              onPressed: () => Navigator.of(
                context,
              ).pushNamed<void>(DealSharesScreen.route),
              icon: const Icon(Icons.emoji_events_outlined),
              label: const Text('Chia sẻ deal & Bảng vàng'),
            ),
            OutlinedButton.icon(
              onPressed: () => Navigator.of(
                context,
              ).pushNamed<void>(RewardEventsScreen.route),
              icon: const Icon(Icons.casino_outlined),
              label: const Text('Sự kiện có thưởng'),
            ),
            OutlinedButton.icon(
              onPressed: () =>
                  Navigator.of(context).pushNamed<void>(AssistantScreen.route),
              icon: const Icon(Icons.support_agent_outlined),
              label: const Text('Trợ lý & Trợ giúp'),
            ),
          ],
        ),
        const SizedBox(height: 16),
        HomeOffers(
          api: api,
          onOfferTap: (offer) => OfferDetailsScreen.open(context, offer.id),
        ),
        const Divider(height: 32),
        SmokeCheck(api: api),
      ],
    );
  }
}

class DealFeedScreen extends StatefulWidget {
  const DealFeedScreen({
    super.key,
    required this.api,
    required this.onOfferTap,
  });

  final Dio api;
  final ValueChanged<HomeOffer> onOfferTap;

  @override
  State<DealFeedScreen> createState() => _DealFeedScreenState();
}

class _DealFeedScreenState extends State<DealFeedScreen> {
  HomeCatalog? _catalog;
  final _offers = <HomeOffer>[];
  final _searchController = TextEditingController();
  String? _nextCursor;
  String? _marketplace;
  String? _category;
  String? _query;
  int _requestId = 0;
  bool _loading = false;
  bool _hasError = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  void _search(String value) {
    final query = value.trim();
    _query = query.isEmpty ? null : query;
    _load();
  }

  Future<void> _load({String? cursor}) async {
    final requestId = ++_requestId;
    setState(() {
      _loading = true;
      _hasError = false;
      if (cursor == null) {
        _offers.clear();
        _nextCursor = null;
      }
    });

    try {
      final page = await HomeCatalog.loadDeals(
        widget.api,
        marketplace: _marketplace,
        category: _category,
        cursor: cursor,
        query: _query,
      );
      if (!mounted || requestId != _requestId) return;
      setState(() {
        _catalog = page;
        _offers.addAll(page.offers);
        _nextCursor = page.nextCursor;
        _loading = false;
      });
    } catch (_) {
      if (!mounted || requestId != _requestId) return;
      setState(() {
        _hasError = true;
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final catalog = _catalog;
    final searching = _query != null;
    return BrowseScreen(
      title: 'Deal Feed',
      onRefresh: _load,
      actions: [
        const _CommunityButton(),
        IconButton(
          tooltip: 'Làm mới',
          onPressed: _load,
          icon: const Icon(Icons.refresh),
        ),
      ],
      children: [
        TextField(
          controller: _searchController,
          textInputAction: TextInputAction.search,
          onSubmitted: _search,
          decoration: InputDecoration(
            labelText: 'Tìm deal hoặc mã voucher',
            border: const OutlineInputBorder(),
            suffixIcon: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (searching)
                  IconButton(
                    tooltip: 'Xóa từ khóa',
                    onPressed: () {
                      _searchController.clear();
                      _search('');
                    },
                    icon: const Icon(Icons.clear),
                  ),
                IconButton(
                  tooltip: 'Tìm kiếm',
                  onPressed: () {
                    FocusScope.of(context).unfocus();
                    _search(_searchController.text);
                  },
                  icon: const Icon(Icons.search),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        if (catalog != null) ...[
          _Shortcuts(
            label: 'Sàn',
            options: catalog.marketplaces,
            selected: _marketplace,
            onChanged: (value) {
              _marketplace = value;
              _load();
            },
          ),
          const SizedBox(height: 8),
          _Shortcuts(
            label: 'Danh mục',
            options: catalog.categories,
            selected: _category,
            onChanged: (value) {
              _category = value;
              _load();
            },
          ),
          if (_marketplace != null || _category != null)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                onPressed: () {
                  _marketplace = null;
                  _category = null;
                  _load();
                },
                child: const Text('Bỏ bộ lọc'),
              ),
            ),
          const Divider(height: 24),
          for (final offer in _offers)
            _OfferCard(
              offer: offer,
              catalog: catalog,
              onTap: widget.onOfferTap,
            ),
        ],
        if (_loading) ...[
          Text(
            searching
                ? 'Đang tìm ưu đãi…'
                : _offers.isEmpty
                ? 'Đang tải Deal Feed…'
                : 'Đang tải thêm deal…',
          ),
          const SizedBox(height: 8),
          const LinearProgressIndicator(),
        ] else if (_hasError)
          _OfferMessage(
            message: _offers.isEmpty
                ? 'Không thể tải Deal Feed.'
                : searching
                ? 'Không thể tải thêm kết quả.'
                : 'Không thể tải thêm deal.',
            action: 'Thử lại',
            onPressed: () => _load(cursor: _nextCursor),
          )
        else if (_offers.isEmpty)
          Text(
            searching
                ? 'Không tìm thấy deal hoặc voucher phù hợp.'
                : 'Không có deal phù hợp.',
          )
        else if (_nextCursor != null)
          TextButton(
            onPressed: () => _load(cursor: _nextCursor),
            child: const Text('Tải thêm'),
          ),
      ],
    );
  }
}

class _CommunityButton extends StatelessWidget {
  const _CommunityButton();

  @override
  Widget build(BuildContext context) => TextButton(
    onPressed: () =>
        Navigator.of(context).pushNamed<void>(CommunityPost.feedRoute),
    child: const Text('Cộng đồng'),
  );
}

class HomeOffers extends StatefulWidget {
  const HomeOffers({super.key, required this.api, required this.onOfferTap});

  final Dio api;
  final ValueChanged<HomeOffer> onOfferTap;

  @override
  State<HomeOffers> createState() => _HomeOffersState();
}

class _HomeOffersState extends State<HomeOffers> {
  Future<HomeCatalog>? _request;
  String? _marketplace;
  String? _category;
  bool _expired = false;

  void _reload() => setState(() => _request = null);

  void _clearFilters() => setState(() {
    _marketplace = null;
    _category = null;
    _expired = false;
  });

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<HomeCatalog>(
      future: _request ??= HomeCatalog.load(widget.api),
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Đang tải ưu đãi…'),
              SizedBox(height: 8),
              LinearProgressIndicator(),
            ],
          );
        }
        if (snapshot.hasError) {
          return _OfferMessage(
            message: 'Không thể tải ưu đãi.',
            action: 'Thử lại',
            onPressed: _reload,
          );
        }

        final catalog = snapshot.requireData;
        if (catalog.offers.isEmpty) {
          return _OfferMessage(
            message: 'Chưa có deal hoặc voucher.',
            action: 'Tải lại',
            onPressed: _reload,
          );
        }

        final visible = catalog.offers.where(
          (offer) =>
              offer.expired == _expired &&
              (_marketplace == null || offer.marketplaceId == _marketplace) &&
              (_category == null || offer.categoryId == _category),
        );
        final heading = Theme.of(context).textTheme.titleLarge;

        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(child: Text('Lối tắt', style: heading)),
                IconButton(
                  tooltip: 'Làm mới ưu đãi',
                  onPressed: _reload,
                  icon: const Icon(Icons.refresh),
                ),
              ],
            ),
            const SizedBox(height: 8),
            _Shortcuts(
              label: 'Sàn',
              options: catalog.marketplaces,
              selected: _marketplace,
              onChanged: (value) => setState(() => _marketplace = value),
            ),
            const SizedBox(height: 8),
            _Shortcuts(
              label: 'Danh mục',
              options: catalog.categories,
              selected: _category,
              onChanged: (value) => setState(() => _category = value),
            ),
            const Divider(height: 24),
            Wrap(
              spacing: 8,
              children: [
                ChoiceChip(
                  label: const Text('Còn hạn'),
                  selected: !_expired,
                  onSelected: (_) => setState(() => _expired = false),
                ),
                ChoiceChip(
                  label: const Text('Đã hết hạn'),
                  selected: _expired,
                  onSelected: (_) => setState(() => _expired = true),
                ),
              ],
            ),
            if (visible.isEmpty)
              if (_marketplace != null || _category != null)
                _OfferMessage(
                  message: 'Không có ưu đãi phù hợp.',
                  action: 'Bỏ bộ lọc',
                  onPressed: _clearFilters,
                )
              else
                Text(
                  _expired
                      ? 'Chưa có ưu đãi hết hạn.'
                      : 'Chưa có ưu đãi còn hạn.',
                ),
            for (final kind in OfferKind.values)
              _OfferSection(
                kind: kind,
                offers: visible.where((offer) => offer.kind == kind),
                catalog: catalog,
                onOfferTap: widget.onOfferTap,
              ),
          ],
        );
      },
    );
  }
}

class _Shortcuts extends StatelessWidget {
  const _Shortcuts({
    required this.label,
    required this.options,
    required this.selected,
    required this.onChanged,
  });

  final String label;
  final Map<String, String> options;
  final String? selected;
  final ValueChanged<String?> onChanged;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: Theme.of(context).textTheme.titleSmall),
        Wrap(
          spacing: 8,
          children: [
            for (final option in options.entries)
              FilterChip(
                label: Text(option.value),
                selected: option.key == selected,
                onSelected: (checked) => onChanged(checked ? option.key : null),
              ),
          ],
        ),
      ],
    );
  }
}

class _OfferSection extends StatelessWidget {
  const _OfferSection({
    required this.kind,
    required this.offers,
    required this.catalog,
    required this.onOfferTap,
  });

  final OfferKind kind;
  final Iterable<HomeOffer> offers;
  final HomeCatalog catalog;
  final ValueChanged<HomeOffer> onOfferTap;

  @override
  Widget build(BuildContext context) {
    if (offers.isEmpty) return const SizedBox.shrink();
    final isDeal = kind == OfferKind.deal;
    return Padding(
      padding: const EdgeInsets.only(top: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            isDeal ? 'Deal' : 'Voucher',
            style: Theme.of(context).textTheme.titleLarge,
          ),
          const SizedBox(height: 4),
          for (final offer in offers)
            _OfferCard(offer: offer, catalog: catalog, onTap: onOfferTap),
        ],
      ),
    );
  }
}

class _OfferCard extends StatelessWidget {
  const _OfferCard({
    required this.offer,
    required this.catalog,
    required this.onTap,
  });

  final HomeOffer offer;
  final HomeCatalog catalog;
  final ValueChanged<HomeOffer> onTap;

  @override
  Widget build(BuildContext context) {
    final source =
        '${catalog.marketplaces[offer.marketplaceId]} · '
        '${catalog.categories[offer.categoryId]}';
    final value =
        offer.priceLabel ??
        (offer.expired ? 'Mã đã hết hạn' : 'Mã ${offer.voucherCode}');
    return Card(
      child: ListTile(
        leading: Icon(
          offer.kind == OfferKind.deal
              ? Icons.local_offer_outlined
              : Icons.confirmation_number_outlined,
        ),
        title: Text(offer.title),
        subtitle: Text('$source\n$value'),
        isThreeLine: true,
        trailing: const Icon(Icons.chevron_right),
        onTap: () => onTap(offer),
      ),
    );
  }
}

class _OfferMessage extends StatelessWidget {
  const _OfferMessage({
    required this.message,
    required this.action,
    required this.onPressed,
  });

  final String message;
  final String action;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(message),
        TextButton(onPressed: onPressed, child: Text(action)),
      ],
    );
  }
}
