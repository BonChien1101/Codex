import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import 'account_panel.dart';
import 'auth_session.dart';
import 'browse_screen.dart';

class WidgetMarketplaceScreen extends StatefulWidget {
  const WidgetMarketplaceScreen({
    super.key,
    required this.session,
    required this.destination,
  });

  static const route = '/widget-marketplace';

  final AuthSession session;
  final Uri destination;

  @override
  State<WidgetMarketplaceScreen> createState() =>
      _WidgetMarketplaceScreenState();
}

class _WidgetMarketplaceScreenState extends State<WidgetMarketplaceScreen> {
  bool _attempted = false;
  bool _opening = false;
  bool _failed = false;

  bool get _signedIn =>
      widget.session.status == SessionStatus.ready &&
      widget.session.account != null;

  Future<void> _open() async {
    if (!_signedIn || _opening) return;
    setState(() {
      _attempted = true;
      _opening = true;
      _failed = false;
    });
    var opened = false;
    try {
      opened = await launchUrl(
        widget.destination,
        mode: LaunchMode.externalApplication,
      );
    } catch (_) {
      // The launcher can fail when the device has no browser available.
    }
    if (!mounted) return;
    setState(() {
      _opening = false;
      _failed = !opened;
    });
  }

  @override
  Widget build(BuildContext context) {
    final current = ModalRoute.isCurrentOf(context) == true;
    return ListenableBuilder(
      listenable: widget.session,
      builder: (context, _) {
        if (current && _signedIn && !_attempted) {
          // Wait until the login dialog has closed before opening the browser.
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted &&
                !_attempted &&
                ModalRoute.isCurrentOf(this.context) == true) {
              _open();
            }
          });
        }
        return BrowseScreen(
          title: 'Mở sàn mẫu',
          children: [
            if (!_signedIn) ...[
              if (widget.session.status != SessionStatus.restoring)
                const Text('Đăng nhập để mở Shopee mô phỏng.'),
              AccountPanel(session: widget.session),
            ] else ...[
              FilledButton(
                onPressed: _opening ? null : _open,
                child: const Text('Mở Shopee mô phỏng'),
              ),
              if (_failed) const Text('Không thể mở sàn mẫu. Hãy thử lại.'),
            ],
          ],
        );
      },
    );
  }
}
