import 'package:material_ui/material_ui.dart';

import 'account_settings_screen.dart';
import 'auth_session.dart';
import 'complaints_screen.dart';
import 'demo_auth_dialog.dart';
import 'notification_inbox_screen.dart';
import 'points_wallet_screen.dart';
import 'rewards_screen.dart';

class AccountPanel extends StatelessWidget {
  const AccountPanel({super.key, required this.session});

  final AuthSession session;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: session,
      builder: (context, _) {
        final account = session.account;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (session.status == SessionStatus.restoring) ...[
              const Text('Đang khôi phục phiên…'),
              const LinearProgressIndicator(),
            ] else if (session.status == SessionStatus.restoreFailed) ...[
              const Text('Không thể khôi phục phiên.'),
              TextButton(
                onPressed: session.restore,
                child: const Text('Thử lại'),
              ),
            ] else if (account == null) ...[
              const Text('Đang duyệt với tư cách khách'),
              FilledButton(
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
            ] else ...[
              Text(account.displayName),
              Text('Đã lưu: ${account.savedItem}'),
              TextButton.icon(
                onPressed: session.status == SessionStatus.ready
                    ? () => Navigator.of(
                        context,
                      ).pushNamed<void>(NotificationInboxScreen.route)
                    : null,
                icon: const Icon(Icons.notifications_outlined),
                label: const Text('Hộp thông báo'),
              ),
              TextButton(
                onPressed: session.status == SessionStatus.ready
                    ? () =>
                          Navigator.of(context)
                              .pushNamed<void>(PointsWalletScreen.route)
                    : null,
                child: const Text('Ví điểm'),
              ),
              TextButton(
                onPressed: session.status == SessionStatus.ready
                    ? () => Navigator.of(context)
                          .pushNamed<void>(ComplaintsScreen.route)
                    : null,
                child: const Text('Khiếu nại đơn'),
              ),
              TextButton(
                onPressed: session.status == SessionStatus.ready
                    ? () =>
                          Navigator.of(context)
                              .pushNamed<void>(RewardsScreen.catalogRoute)
                    : null,
                child: const Text('Đổi quà'),
              ),
              TextButton(
                onPressed: session.status == SessionStatus.ready
                    ? () => Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (context) =>
                              AccountSettingsScreen(session: session),
                        ),
                      )
                    : null,
                child: const Text('Cài đặt tài khoản'),
              ),
              OutlinedButton(
                onPressed: session.status == SessionStatus.signingOut
                    ? null
                    : () async {
                        try {
                          await session.signOut();
                        } catch (_) {
                          if (context.mounted) {
                            final message = session.account == null
                                ? 'Đã đăng xuất. Chưa thể xóa phiên trên thiết bị.'
                                : 'Không thể đăng xuất. Hãy thử lại.';
                            ScaffoldMessenger.of(context)
                                .showSnackBar(SnackBar(content: Text(message)));
                          }
                        }
                      },
                child: const Text('Đăng xuất'),
              ),
            ],
          ],
        );
      },
    );
  }
}
