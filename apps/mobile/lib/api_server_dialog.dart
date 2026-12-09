import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:material_ui/material_ui.dart';

class ApiServerConfig {
  static const _storageKey = 'noti_custom_api_base_url';
  static const _compiledBaseUrl = String.fromEnvironment('API_BASE_URL');
  static const _storage = FlutterSecureStorage();

  static String get defaultBaseUrl {
    if (_compiledBaseUrl.isNotEmpty) {
      return _stripTrailingSlash(_compiledBaseUrl);
    }
    if (kIsWeb && Uri.base.path.startsWith('/app')) {
      return _stripTrailingSlash(Uri.base.origin);
    }
    return 'http://127.0.0.1:3000';
  }

  static Future<bool> restoreInto(Dio api) async {
    try {
      final saved = (await _storage.read(key: _storageKey))?.trim();
      if (saved != null && saved.isNotEmpty && _isValidHttpUrl(saved)) {
        final normalized = _stripTrailingSlash(saved);
        if (api.options.baseUrl != normalized) {
          api.options.baseUrl = normalized;
          return true;
        }
      }
    } catch (_) {
      // Ignore secure storage unavailable in headless widget tests.
    }
    return false;
  }

  static Future<void> saveAndApply(Dio api, String? customUrl) async {
    final trimmed = customUrl?.trim() ?? '';
    final nextUrl = trimmed.isEmpty
        ? defaultBaseUrl
        : _stripTrailingSlash(trimmed);
    api.options.baseUrl = nextUrl;
    try {
      if (trimmed.isEmpty) {
        await _storage.delete(key: _storageKey);
      } else {
        await _storage.write(key: _storageKey, value: nextUrl);
      }
    } catch (_) {
      // Runtime Dio baseUrl still updates even if storage fails.
    }
  }

  static bool _isValidHttpUrl(String raw) {
    final uri = Uri.tryParse(raw);
    return uri != null &&
        (uri.scheme == 'http' || uri.scheme == 'https') &&
        uri.host.isNotEmpty;
  }

  static String _stripTrailingSlash(String url) =>
      url.endsWith('/') ? url.substring(0, url.length - 1) : url;

  static Future<bool> showConfigDialog(BuildContext context, Dio api) async {
    final controller = TextEditingController(text: api.options.baseUrl);
    String? errorText;
    final changed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (dialogContext, setDialogState) => AlertDialog(
          title: const Text('Máy chủ API'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Nhập địa chỉ IP mạng Wi-Fi của máy chạy API (ví dụ http://192.168.41.36:3000) hoặc domain HTTPS.',
              ),
              const SizedBox(height: 12),
              TextField(
                controller: controller,
                keyboardType: TextInputType.url,
                decoration: InputDecoration(
                  labelText: 'API Base URL',
                  hintText: 'http://192.168.41.36:3000',
                  border: const OutlineInputBorder(),
                  errorText: errorText,
                ),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(false),
              child: const Text('Hủy'),
            ),
            TextButton(
              onPressed: () async {
                await saveAndApply(api, null);
                if (dialogContext.mounted) {
                  Navigator.of(dialogContext).pop(true);
                }
              },
              child: const Text('Mặc định'),
            ),
            FilledButton(
              onPressed: () async {
                final input = controller.text.trim();
                if (!_isValidHttpUrl(input)) {
                  setDialogState(() {
                    errorText = 'Hãy nhập URL hợp lệ bắt đầu bằng http:// hoặc https://';
                  });
                  return;
                }
                await saveAndApply(api, input);
                if (dialogContext.mounted) {
                  Navigator.of(dialogContext).pop(true);
                }
              },
              child: const Text('Lưu kết nối'),
            ),
          ],
        ),
      ),
    );
    controller.dispose();
    return changed == true;
  }
}

