import 'package:material_ui/material_ui.dart';

import 'browse_screen.dart';
import 'price_comparison_api.dart';
import 'price_format.dart';

class PriceSearchScreen extends StatefulWidget {
  const PriceSearchScreen({super.key, required this.api});

  static const route = '/price-comparison';
  final PriceComparisonApi api;

  @override
  State<PriceSearchScreen> createState() => _PriceSearchScreenState();
}

class _PriceSearchScreenState extends State<PriceSearchScreen> {
  final _controller = TextEditingController();
  String _query = '';
  late Future<List<PriceProduct>> _results = widget.api.search(_query);

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _search(String text) {
    FocusScope.of(context).unfocus();
    setState(() {
      _query = text.trim();
      _results = widget.api.search(_query);
    });
  }

  void _open(PriceProduct product, PricePackage size) {
    Navigator.of(context).push<void>(
      MaterialPageRoute<void>(
        builder: (context) =>
            _PriceDetailsScreen(api: widget.api, product: product, size: size),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return BrowseScreen(
      title: 'So sánh giá',
      children: [
        TextField(
          controller: _controller,
          maxLength: 120,
          textInputAction: TextInputAction.search,
          onSubmitted: _search,
          decoration: InputDecoration(
            labelText: 'Tìm mặt hàng',
            border: const OutlineInputBorder(),
            counterText: '',
            suffixIcon: IconButton(
              tooltip: 'Tìm kiếm',
              onPressed: () => _search(_controller.text),
              icon: const Icon(Icons.search),
            ),
          ),
        ),
        const SizedBox(height: 16),
        FutureBuilder<List<PriceProduct>>(
          future: _results,
          builder: (context, snapshot) {
            if (snapshot.connectionState != ConnectionState.done) {
              return const LinearProgressIndicator(
                semanticsLabel: 'Đang tìm mặt hàng',
              );
            }
            if (snapshot.hasError) {
              return _PriceLoadError(
                message: 'Không thể tìm mặt hàng.',
                onRetry: () => _search(_query),
              );
            }
            final products = snapshot.requireData;
            if (products.isEmpty) {
              return const Text('Không tìm thấy mặt hàng phù hợp.');
            }
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Chọn quy cách để xem giá'),
                const SizedBox(height: 8),
                for (final product in products)
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            product.name,
                            style: Theme.of(context).textTheme.titleMedium,
                          ),
                          const SizedBox(height: 8),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: [
                              for (final size in product.packages)
                                OutlinedButton(
                                  onPressed: () => _open(product, size),
                                  child: Text(size.label),
                                ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            );
          },
        ),
      ],
    );
  }
}

class _PriceDetailsScreen extends StatefulWidget {
  const _PriceDetailsScreen({
    required this.api,
    required this.product,
    required this.size,
  });

  final PriceComparisonApi api;
  final PriceProduct product;
  final PricePackage size;

  @override
  State<_PriceDetailsScreen> createState() => _PriceDetailsScreenState();
}

class _PriceDetailsScreenState extends State<_PriceDetailsScreen> {
  late Future<PriceComparison> _request = _load();

  Future<PriceComparison> _load() =>
      widget.api.compare(widget.product.id, widget.size.id);

  @override
  Widget build(BuildContext context) {
    return BrowseScreen(
      title: 'Giá theo quy cách',
      children: [
        Text(
          widget.product.name,
          style: Theme.of(context).textTheme.titleLarge,
        ),
        Text(widget.size.label),
        const SizedBox(height: 12),
        FutureBuilder<PriceComparison>(
          future: _request,
          builder: (context, snapshot) {
            if (snapshot.connectionState != ConnectionState.done) {
              return const LinearProgressIndicator(
                semanticsLabel: 'Đang tải giá',
              );
            }
            if (snapshot.hasError) {
              return _PriceLoadError(
                message: 'Không thể tải thông tin giá.',
                onRetry: () => setState(() => _request = _load()),
              );
            }
            final comparison = snapshot.requireData;
            final window = comparison.window;
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'Khoảng quan sát ${window.days} ngày · '
                  '${_dateLabel(window.from)} – ${_dateLabel(window.to)}',
                ),
                const Text(
                  'Dữ liệu mẫu. Giá trên sàn là giá giao dịch đã ghi nhận.',
                ),
                const SizedBox(height: 12),
                for (final channel in comparison.channels)
                  _PriceChannelCard(prices: channel),
              ],
            );
          },
        ),
      ],
    );
  }
}

class _PriceChannelCard extends StatelessWidget {
  const _PriceChannelCard({required this.prices});

  final ChannelPrices prices;

  @override
  Widget build(BuildContext context) {
    final title = switch (prices.channel) {
      PriceChannel.supermarket => 'Giá siêu thị',
      PriceChannel.marketplace => 'Giá giao dịch trên sàn',
    };
    final lowest = prices.lowestVnd;
    final popular = prices.popularVnd;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 4),
            if (lowest == null)
              const Text('Chưa có giá trong khoảng quan sát.')
            else ...[
              Text('Giá thấp nhất · ${formatPriceVnd(lowest)}'),
              Text(
                popular.isEmpty
                    ? 'Giá phổ biến · Chưa có mức giá lặp lại'
                    : 'Giá phổ biến · ${popular.map(formatPriceVnd).join(', ')}',
              ),
              Text('${prices.sampleCount} mẫu giá trong khoảng quan sát'),
            ],
            if (prices.observations.isNotEmpty) const Divider(height: 20),
            for (final entry in prices.observations)
              _ObservationRow(entry: entry),
          ],
        ),
      ),
    );
  }
}

class _ObservationRow extends StatelessWidget {
  const _ObservationRow({required this.entry});

  final PriceObservation entry;

  @override
  Widget build(BuildContext context) {
    final price = entry.priceVnd;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Wrap(
        spacing: 8,
        children: [
          Text('${entry.source} · ${_dateLabel(entry.observedOn)}'),
          Text(price == null ? 'Chưa ghi nhận giá' : formatPriceVnd(price)),
          if (entry.stale)
            Text(
              'Dữ liệu cũ',
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
        ],
      ),
    );
  }
}

class _PriceLoadError extends StatelessWidget {
  const _PriceLoadError({required this.message, required this.onRetry});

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

String _dateLabel(DateTime date) => '${date.day}/${date.month}/${date.year}';
