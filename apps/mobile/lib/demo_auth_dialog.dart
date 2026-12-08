import 'package:material_ui/material_ui.dart';

class DemoAuthDialog extends StatefulWidget {
  const DemoAuthDialog({
    super.key,
    required this.title,
    required this.failureMessage,
    required this.onVerify,
    this.description,
  });

  final String title;
  final String failureMessage;
  final Future<void> Function(String) onVerify;
  final String? description;

  @override
  State<DemoAuthDialog> createState() => _DemoAuthDialogState();
}

class _DemoAuthDialogState extends State<DemoAuthDialog> {
  bool _verifying = false;
  bool _failed = false;

  Future<void> _verify(String credential) async {
    setState(() {
      _verifying = true;
      _failed = false;
    });
    try {
      await widget.onVerify(credential);
    } catch (_) {
      if (mounted) {
        setState(() {
          _verifying = false;
          _failed = true;
        });
      }
      return;
    }
    if (mounted) {
      Navigator.of(context).pop();
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_verifying,
      child: AlertDialog(
        title: Text(widget.title),
        scrollable: true,
        content: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            if (widget.description case final description?) ...[
              Text(description),
              const SizedBox(height: 12),
            ],
            OutlinedButton(
              onPressed: _verifying ? null : () => _verify('demo-a'),
              child: const Text('Tài khoản A'),
            ),
            OutlinedButton(
              onPressed: _verifying ? null : () => _verify('demo-b'),
              child: const Text('Tài khoản B'),
            ),
            OutlinedButton(
              onPressed: _verifying ? null : () => _verify('demo-c'),
              child: const Text('Tài khoản C'),
            ),
            TextButton(
              onPressed: _verifying ? null : () => _verify('invalid-demo'),
              child: const Text('Mô phỏng lỗi'),
            ),
            if (_verifying) const LinearProgressIndicator(),
            if (_failed) Text(widget.failureMessage),
          ],
        ),
        actions: [
          TextButton(
            onPressed: _verifying ? null : () => Navigator.of(context).pop(),
            child: const Text('Hủy'),
          ),
        ],
      ),
    );
  }
}
