import 'package:dio/dio.dart';
import 'package:material_ui/material_ui.dart';

class SmokeResult {
  const SmokeResult({required this.message, required this.jobId});

  final String message;
  final String jobId;
}

Future<SmokeResult> runLocalSmoke(Dio api) async {
  final health = await api.get<Map<String, dynamic>>('/health');
  final fixture = health.data!['fixture'] as Map<String, dynamic>;
  final fixtureId = fixture['id'] as String;

  final queued = await api.post<Map<String, dynamic>>('/local/smoke');
  final jobId = queued.data!['id'] as String;

  final elapsed = Stopwatch()..start();
  while (elapsed.elapsed < const Duration(seconds: 20)) {
    final response = await api.get<Map<String, dynamic>>('/local/smoke/$jobId');
    final job = response.data!;

    if (job['status'] == 'failed') {
      throw StateError('Worker báo lỗi cho tác vụ $jobId');
    }
    if (job['status'] == 'completed') {
      if (job['result'] != fixtureId) {
        throw StateError('Kết quả worker không khớp với dữ liệu mẫu');
      }
      return SmokeResult(message: fixture['message'] as String, jobId: jobId);
    }

    await Future<void>.delayed(const Duration(milliseconds: 250));
  }

  throw StateError('Hết thời gian chờ worker xử lý tác vụ $jobId');
}

class SmokeCheck extends StatefulWidget {
  const SmokeCheck({super.key, required this.api});

  final Dio api;

  @override
  State<SmokeCheck> createState() => _SmokeCheckState();
}

class _SmokeCheckState extends State<SmokeCheck> {
  Future<SmokeResult>? _check;

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<SmokeResult>(
      future: _check,
      builder: (context, snapshot) {
        final checking = snapshot.connectionState == ConnectionState.waiting;
        final result = snapshot.data;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            FilledButton(
              onPressed: checking
                  ? null
                  : () => setState(() {
                      _check = runLocalSmoke(widget.api);
                    }),
              child: const Text('Kiểm tra kết nối'),
            ),
            if (checking) const LinearProgressIndicator(),
            if (!checking && snapshot.hasError)
              Text('Kiểm tra thất bại. ${snapshot.error}'),
            if (!checking && result != null) ...[
              const SizedBox(height: 16),
              Text(result.message),
              const Text('Tác vụ Redis đã hoàn tất'),
              SelectableText('Mã tác vụ ${result.jobId}'),
            ],
          ],
        );
      },
    );
  }
}
