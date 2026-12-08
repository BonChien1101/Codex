import 'package:dio/dio.dart';

import 'price_format.dart';

class HomeCatalog {
  HomeCatalog.fromJson(Map<String, dynamic> json)
    : marketplaces = _readShortcuts(json['marketplaces'] as List<dynamic>),
      categories = _readShortcuts(json['categories'] as List<dynamic>),
      offers = (json['offers'] as List<dynamic>)
          .cast<Map<String, dynamic>>()
          .map(HomeOffer.fromJson)
          .toList(),
      nextCursor = json['nextCursor'] as String?;

  final Map<String, String> marketplaces;
  final Map<String, String> categories;
  final List<HomeOffer> offers;
  final String? nextCursor;

  static Future<HomeCatalog> load(Dio api) async {
    final response = await api.get<Map<String, dynamic>>('/home');
    return HomeCatalog.fromJson(response.data!);
  }

  static Future<HomeCatalog> loadDeals(
    Dio api, {
    String? marketplace,
    String? category,
    String? cursor,
    String? query,
  }) async {
    final response = await api.get<Map<String, dynamic>>(
      '/deals',
      queryParameters: {
        'marketplace': ?marketplace,
        'category': ?category,
        'cursor': ?cursor,
        'q': ?query,
      },
    );
    return HomeCatalog.fromJson(response.data!);
  }

  static Map<String, String> _readShortcuts(List<dynamic> rows) => {
    for (final row in rows.cast<Map<String, dynamic>>())
      row['id'] as String: row['name'] as String,
  };
}

enum OfferKind { deal, voucher }

class HomeOffer {
  HomeOffer.fromJson(Map<String, dynamic> json)
    : id = json['id'] as String,
      kind = OfferKind.values.byName(json['kind'] as String),
      title = json['title'] as String,
      description = json['description'] as String,
      marketplaceId = json['marketplaceId'] as String,
      categoryId = json['categoryId'] as String,
      priceVnd = json['priceVnd'] as int?,
      voucherCode = json['voucherCode'] as String?,
      startsAt = json['startsAt'] == null
          ? null
          : DateTime.parse(json['startsAt'] as String),
      expiresAt = DateTime.parse(json['expiresAt'] as String),
      expired = json['expired'] as bool;

  final String id;
  final OfferKind kind;
  final String title;
  final String description;
  final String marketplaceId;
  final String categoryId;
  final int? priceVnd;
  final String? voucherCode;
  final DateTime? startsAt;
  final DateTime expiresAt;
  final bool expired;

  String? get priceLabel {
    final price = priceVnd;
    return price == null ? null : formatPriceVnd(price);
  }
}
