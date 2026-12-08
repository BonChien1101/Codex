import 'package:dio/dio.dart';

class PriceComparisonApi {
  const PriceComparisonApi(this._api);

  static const _path = '/price-comparison';
  final Dio _api;

  Future<List<PriceProduct>> search(String query) async {
    final response = await _api.get<Map<String, dynamic>>(
      _path,
      queryParameters: {'q': query},
    );
    return _readRows(response.data!['products'], PriceProduct.fromJson);
  }

  Future<PriceComparison> compare(String productId, String packageId) async {
    final response = await _api.get<Map<String, dynamic>>(
      '$_path/$productId/$packageId',
    );
    return PriceComparison.fromJson(response.data!);
  }
}

class PriceProduct {
  PriceProduct.fromJson(Map<String, dynamic> json)
    : id = json['id'] as String,
      name = json['name'] as String,
      packages = _readRows(json['packages'], PricePackage.fromJson);

  final String id;
  final String name;
  final List<PricePackage> packages;
}

class PricePackage {
  PricePackage.fromJson(Map<String, dynamic> json)
    : id = json['id'] as String,
      label = json['label'] as String;

  final String id;
  final String label;
}

class PriceComparison {
  PriceComparison.fromJson(Map<String, dynamic> json)
    : window = ObservationWindow.fromJson(
        json['window'] as Map<String, dynamic>,
      ),
      channels = _readRows(json['channels'], ChannelPrices.fromJson);

  final ObservationWindow window;
  final List<ChannelPrices> channels;
}

class ObservationWindow {
  ObservationWindow.fromJson(Map<String, dynamic> json)
    : days = json['days'] as int,
      from = DateTime.parse(json['from'] as String),
      to = DateTime.parse(json['to'] as String);

  final int days;
  final DateTime from;
  final DateTime to;
}

enum PriceChannel { supermarket, marketplace }

class ChannelPrices {
  ChannelPrices.fromJson(Map<String, dynamic> json)
    : channel = PriceChannel.values.byName(json['channel'] as String),
      sampleCount = json['sampleCount'] as int,
      lowestVnd = json['lowestVnd'] as int?,
      popularVnd = (json['popularVnd'] as List<dynamic>).cast<int>(),
      observations = _readRows(json['observations'], PriceObservation.fromJson);

  final PriceChannel channel;
  final int sampleCount;
  final int? lowestVnd;
  final List<int> popularVnd;
  final List<PriceObservation> observations;
}

class PriceObservation {
  PriceObservation.fromJson(Map<String, dynamic> json)
    : source = json['source'] as String,
      observedOn = DateTime.parse(json['observedOn'] as String),
      priceVnd = json['priceVnd'] as int?,
      stale = json['stale'] as bool;

  final String source;
  final DateTime observedOn;
  final int? priceVnd;
  final bool stale;
}

List<T> _readRows<T>(
  List<dynamic> rows,
  T Function(Map<String, dynamic>) read,
) => rows.cast<Map<String, dynamic>>().map(read).toList();
