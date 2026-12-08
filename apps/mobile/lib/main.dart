import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart' show defaultTargetPlatform, kIsWeb;
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'affiliate_purchase_screen.dart';
import 'api_server_dialog.dart';
import 'assistant_api.dart';
import 'assistant_screen.dart';
import 'auth_session.dart';
import 'browse_screen.dart';
import 'community_api.dart';
import 'community_missions_screen.dart';
import 'community_screen.dart';
import 'complaints_screen.dart';
import 'daily_missions_screen.dart';
import 'deal_shares_screen.dart';
import 'device_notifications.dart';
import 'home_catalog.dart';
import 'home_screen.dart';
import 'loyalty_checkin_screen.dart';
import 'notification_inbox_screen.dart';
import 'notification_settings_screen.dart';
import 'notifications_api.dart';
import 'offer_details_screen.dart';
import 'points_wallet_screen.dart';
import 'price_comparison_api.dart';
import 'price_comparison_screen.dart';
import 'referrals_screen.dart';
import 'reward_events_screen.dart';
import 'rewards_screen.dart';
import 'sale_clock_screen.dart';
import 'sale_reminders.dart';
import 'share_inbox.dart';
import 'widget_marketplace_screen.dart';

void main() {
  runApp(const NotiApp());
}

class NotiApp extends StatefulWidget {
  const NotiApp({super.key});

  @override
  State<NotiApp> createState() => _NotiAppState();
}

class _NotiAppState extends State<NotiApp> with WidgetsBindingObserver {
  static const _widgetChannel = MethodChannel('noti/widget_shortcuts');

  final _navigator = GlobalKey<NavigatorState>();
  final _messenger = GlobalKey<ScaffoldMessengerState>();
  final _api = Dio(
    BaseOptions(
      baseUrl: const String.fromEnvironment(
        'API_BASE_URL',
        defaultValue: 'http://127.0.0.1:3000',
      ),
      connectTimeout: const Duration(seconds: 5),
      receiveTimeout: const Duration(seconds: 5),
    ),
  );
  late final AuthSession _session;
  late final CommunityApi _community;
  late final NotificationsApi _notifications;
  late final ShareInbox _shareInbox;
  late final SaleReminders _saleReminders;
  late final AppLifecycleListener _lifecycle;
  Uri? _pendingWidgetUri;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _session = AuthSession(_api)..restore();
    _restoreCustomApiUrl();
    _community = CommunityApi(_api, _session);
    _notifications = NotificationsApi(_api, _session);
    _shareInbox = ShareInbox((text) {
      _navigator.currentState?.pushNamed<void>('/purchase', arguments: text);
    })..start();
    _saleReminders = SaleReminders(
      onDelivered: _showReminder,
      session: _session,
    );
    _lifecycle = AppLifecycleListener(onResume: _saleReminders.check);
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
      _widgetChannel.setMethodCallHandler((call) async {
        if (call.method == 'widgetUrlAvailable') await _readWidgetUrl();
      });
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final initial =
          _pendingWidgetUri ??
          Uri.tryParse(
            WidgetsBinding.instance.platformDispatcher.defaultRouteName,
          );
      if (initial != null && _widgetRoute(initial) != null) {
        _openWidgetUrl(initial);
      }
      if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
        _readWidgetUrl();
      }
      DeviceNotifications.onReminderTap(_openReminderOffer);
      _saleReminders.start();
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
      _widgetChannel.setMethodCallHandler(null);
    }
    _lifecycle.dispose();
    _saleReminders.dispose();
    DeviceNotifications.onReminderTap(null);
    _shareInbox.dispose();
    _session.dispose();
    _api.close(force: true);
    super.dispose();
  }

  Future<void> _restoreCustomApiUrl() async {
    final updated = await ApiServerConfig.restoreInto(_api);
    if (!updated || !mounted) return;
    setState(() {});
    _session.restore();
  }

  static String? _widgetRoute(Uri uri) {
    if (uri.scheme == 'noti' &&
        uri.host == 'share' &&
        uri.pathSegments.length == 1 &&
        uri.pathSegments.first.isNotEmpty) {
      return DealSharesScreen.shareOpenLocation(uri.pathSegments.first);
    }
    return switch (uri.toString()) {
      'noti://widget/create-link' => '/purchase',
      'noti://widget/marketplace' => WidgetMarketplaceScreen.route,
      _ => null,
    };
  }

  Future<void> _readWidgetUrl() async {
    if (_navigator.currentState == null) return;
    try {
      final url = await _widgetChannel.invokeMethod<String>('takeWidgetUrl');
      if (mounted && url != null) _openWidgetUrl(Uri.parse(url));
    } on MissingPluginException {
      // The Android activity supplies the channel when the app is installed.
    } on PlatformException catch (error) {
      debugPrint('Could not read the widget shortcut (${error.code}).');
    }
  }

  void _openWidgetUrl(Uri uri) {
    final route = _widgetRoute(uri);
    if (route == null) return;
    final navigator = _navigator.currentState;
    if (navigator == null) {
      _pendingWidgetUri = uri;
      return;
    }
    _pendingWidgetUri = null;
    navigator.pushNamed<void>(route);
  }

  @override
  Future<bool> didPushRouteInformation(
    RouteInformation routeInformation,
  ) async {
    final uri = routeInformation.uri;
    if (uri.scheme != 'noti') return false;
    _openWidgetUrl(uri);
    return true;
  }

  void _openReminderOffer(String offerId) {
    if (mounted) {
      _navigator.currentState?.pushNamed<void>(
        OfferDetailsScreen.location(offerId),
      );
    }
  }

  Future<void> _showReminder(SaleReminder item) async {
    final shown = await DeviceNotifications.show(
      item.id,
      item.title,
      reminderOffer: item.offerId,
    );
    if (!mounted || shown) return;
    _messenger.currentState?.showSnackBar(
      SnackBar(
        content: Text('Đến giờ săn sale · ${item.title}'),
        action: SnackBarAction(
          label: 'Mở deal',
          onPressed: () => _openReminderOffer(item.offerId),
        ),
      ),
    );
  }

  Route<void>? _route(RouteSettings settings) {
    final uri = Uri.tryParse(settings.name ?? '');
    if (uri != null && uri.path == '/purchase') {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => AffiliatePurchaseScreen(
          api: _api,
          session: _session,
          offerId: uri.queryParameters['offer'],
          shareOpenId: uri.queryParameters['shareOpen'],
          sharedText: settings.arguments as String?,
        ),
      );
    }
    if (uri?.path == '/deals') {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => DealFeedScreen(
          api: _api,
          onOfferTap: (offer) => OfferDetailsScreen.open(context, offer.id),
        ),
      );
    }
    final path = uri?.path;
    final segments = uri?.pathSegments;
    if (path == WidgetMarketplaceScreen.route) {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => WidgetMarketplaceScreen(
          session: _session,
          destination: Uri.parse(_api.options.baseUrl)
              .resolve('/affiliate/mock-marketplace'),
        ),
      );
    }
    if (path == SaleClockScreen.route) {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => SaleClockScreen(
          api: _api,
          reminders: _saleReminders,
          session: _session,
          offer: settings.arguments as HomeOffer?,
        ),
      );
    }
    if (path == NotificationInboxScreen.route ||
        path == NotificationSettingsScreen.route) {
      final settingsPage = path == NotificationSettingsScreen.route;
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => ListenableBuilder(
          listenable: _session,
          builder: (context, _) {
            if (_session.status == SessionStatus.restoring ||
                _session.account == null) {
              return BrowseScreen(
                title: settingsPage ? 'Cài đặt thông báo' : 'Hộp thông báo',
                children: _session.status == SessionStatus.restoring
                    ? const [LinearProgressIndicator()]
                    : const [Text('Hãy đăng nhập để xem thông báo.')],
              );
            }
            return settingsPage
                ? NotificationSettingsScreen(api: _notifications)
                : NotificationInboxScreen(
                    api: _notifications,
                    catalogApi: _api,
                  );
          },
        ),
      );
    }
    if (path == PriceSearchScreen.route) {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => PriceSearchScreen(api: PriceComparisonApi(_api)),
      );
    }
    if (path == AssistantScreen.route) {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => AssistantScreen(
          api: AssistantApi(_api),
          session: _session,
          reminders: _saleReminders,
        ),
      );
    }
    if (segments != null &&
        segments.length == 3 &&
        segments[0] == 'assistant' &&
        segments[1] == 'guides' &&
        segments[2].isNotEmpty) {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => AssistantGuideScreen(
          api: AssistantApi(_api),
          guideId: segments[2],
        ),
      );
    }
    if (path == CommunityPost.feedRoute) {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => CommunityFeedScreen(community: _community),
      );
    }
    if (segments != null &&
        segments.length == 3 &&
        segments[0] == 'community' &&
        segments[1] == 'posts') {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) =>
            CommunityPostScreen(community: _community, postId: segments.last),
      );
    }
    if (path == PointsWalletScreen.route) {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => PointsWalletScreen(api: _api, session: _session),
      );
    }
    if (path == LoyaltyCheckInScreen.route) {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) =>
            LoyaltyCheckInScreen(api: _api, session: _session),
      );
    }
    if (path == DailyMissionsScreen.route) {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => DailyMissionsScreen(api: _api, session: _session),
      );
    }
    if (path == CommunityMissionsScreen.route ||
        path == CommunityMissionsScreen.createRoute) {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => CommunityMissionsScreen(
          api: _api,
          session: _session,
          creating: path == CommunityMissionsScreen.createRoute,
        ),
      );
    }
    if (path == ReferralsScreen.route) {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => ReferralsScreen(api: _api, session: _session),
      );
    }
    if (path == DealSharesScreen.route) {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => DealSharesScreen(
          api: _api,
          session: _session,
          initialCampaignKey: uri?.queryParameters['campaign'],
          initialOfferId: uri?.queryParameters['offer'],
        ),
      );
    }
    if (path == RewardEventsScreen.route) {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => RewardEventsScreen(
          api: _api,
          session: _session,
          initialEventKey: uri?.queryParameters['event'],
        ),
      );
    }
    if (segments != null &&
        segments.length == 2 &&
        segments.first == 'share' &&
        segments.last.isNotEmpty) {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => DealSharesScreen(
          api: _api,
          session: _session,
          initialShareCode: segments.last,
        ),
      );
    }
    if (segments != null &&
        segments.length == 4 &&
        segments[0] == 'loyalty' &&
        segments[1] == 'community-missions' &&
        segments[2] == 'claims' &&
        segments[3].isNotEmpty) {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => CommunityMissionsScreen(
          api: _api,
          session: _session,
          claimId: segments[3],
        ),
      );
    }
    if (segments != null &&
        segments.firstOrNull == 'order-complaints' &&
        segments.length <= 2) {
      final creating = path == ComplaintsScreen.createRoute;
      final subject = settings.arguments;
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => ComplaintsScreen(
          api: _api,
          session: _session,
          creating: creating,
          order: creating && subject is ComplaintOrder ? subject : null,
          gift: creating && subject is ComplaintGift ? subject : null,
          caseId: creating ? null : segments.elementAtOrNull(1),
        ),
      );
    }
    if (path == RewardsScreen.catalogRoute ||
        path == RewardsScreen.giftsRoute) {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => RewardsScreen(
          api: _api,
          session: _session,
          showGifts: path == RewardsScreen.giftsRoute,
        ),
      );
    }
    if (segments == null ||
        segments.length != 2 ||
        segments.first != 'offers' ||
        segments.last.isEmpty) {
      return null;
    }
    return MaterialPageRoute<void>(
      settings: settings,
      builder: (context) => OfferDetailsScreen(
        api: _api,
        offerId: segments.last,
        session: _session,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: _session,
      child: HomeScreen(
        key: ValueKey(_api.options.baseUrl),
        session: _session,
        api: _api,
        onApiServerChanged: () {
          setState(() {});
          _session.restore();
        },
      ),
      builder: (context, home) => MaterialApp(
        debugShowCheckedModeBanner: false,
        title: 'Noti',
        theme: ThemeData.light(),
        darkTheme: ThemeData.dark(),
        themeMode: _session.account?.themeMode ?? ThemeMode.system,
        home: home,
        navigatorKey: _navigator,
        scaffoldMessengerKey: _messenger,
        onGenerateRoute: _route,
      ),
    );
  }
}
