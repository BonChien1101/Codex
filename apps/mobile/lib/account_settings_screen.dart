import 'package:material_ui/material_ui.dart';

import 'auth_session.dart';
import 'demo_auth_dialog.dart';

class AccountSettingsScreen extends StatefulWidget {
  const AccountSettingsScreen({super.key, required this.session});

  final AuthSession session;

  @override
  State<AccountSettingsScreen> createState() => _AccountSettingsScreenState();
}

class _AccountSettingsScreenState extends State<AccountSettingsScreen> {
  final _form = GlobalKey<FormState>();
  late final TextEditingController _displayName;
  late ThemeMode _themeMode;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final account = widget.session.account!;
    _displayName = TextEditingController(text: account.displayName);
    _themeMode = account.themeMode;
  }

  @override
  void dispose() {
    _displayName.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    final name = _displayName.text.trim();
    setState(() => _saving = true);
    String message;
    try {
      await widget.session.updateSettings(name, _themeMode);
      message = 'Đã lưu thay đổi.';
      if (mounted) _displayName.text = name;
    } catch (_) {
      message = 'Không thể lưu thay đổi. Hãy thử lại.';
    }
    if (mounted) {
      setState(() => _saving = false);
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(message)));
    }
  }

  void _requestDeletion() {
    showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (context) => DemoAuthDialog(
        title: 'Xác thực lại',
        description: 'Chọn lại tài khoản đang đăng nhập để gửi yêu cầu xóa.',
        failureMessage:
            'Xác thực lại thất bại. Hãy chọn tài khoản đang đăng nhập.',
        onVerify: widget.session.requestDeletion,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Cài đặt tài khoản')),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 560),
            child: ListenableBuilder(
              listenable: widget.session,
              builder: (context, _) {
                final account = widget.session.account;
                if (account == null) {
                  return const Padding(
                    padding: EdgeInsets.all(24),
                    child: Text('Phiên đã hết hạn. Hãy quay lại và đăng nhập.'),
                  );
                }
                final heading = Theme.of(context).textTheme.titleLarge;
                return Form(
                  key: _form,
                  child: ListView(
                    padding: const EdgeInsets.all(24),
                    children: [
                      Text('Hồ sơ', style: heading),
                      const SizedBox(height: 12),
                      TextFormField(
                        controller: _displayName,
                        enabled: !_saving,
                        decoration: const InputDecoration(
                          labelText: 'Tên hiển thị',
                        ),
                        validator: (value) {
                          final name = value!.trim();
                          if (name.isEmpty ||
                              name.length > 80 ||
                              name.contains('\u0000')) {
                            return 'Nhập tên hiển thị từ 1 đến 80 ký tự.';
                          }
                          return null;
                        },
                      ),
                      const SizedBox(height: 16),
                      DropdownButtonFormField<ThemeMode>(
                        initialValue: _themeMode,
                        decoration: const InputDecoration(
                          labelText: 'Giao diện',
                        ),
                        items: const [
                          DropdownMenuItem(
                            value: ThemeMode.light,
                            child: Text('Sáng'),
                          ),
                          DropdownMenuItem(
                            value: ThemeMode.dark,
                            child: Text('Tối'),
                          ),
                          DropdownMenuItem(
                            value: ThemeMode.system,
                            child: Text('Theo máy'),
                          ),
                        ],
                        onChanged: _saving
                            ? null
                            : (mode) => _themeMode = mode!,
                      ),
                      const SizedBox(height: 16),
                      Align(
                        alignment: Alignment.centerLeft,
                        child: FilledButton(
                          onPressed: _saving ? null : _save,
                          child: Text(_saving ? 'Đang lưu…' : 'Lưu thay đổi'),
                        ),
                      ),
                      if (_saving) ...[
                        const SizedBox(height: 8),
                        const LinearProgressIndicator(),
                      ],
                      const Divider(height: 40),
                      Text('Quyền riêng tư', style: heading),
                      const SizedBox(height: 12),
                      if (account.hasDeletionRequest)
                        const Text(
                          'Đã gửi yêu cầu xóa tài khoản. Đang chờ xử lý.',
                        )
                      else
                        Align(
                          alignment: Alignment.centerLeft,
                          child: OutlinedButton(
                            onPressed: _saving ? null : _requestDeletion,
                            child: const Text('Yêu cầu xóa tài khoản'),
                          ),
                        ),
                    ],
                  ),
                );
              },
            ),
          ),
        ),
      ),
    );
  }
}
