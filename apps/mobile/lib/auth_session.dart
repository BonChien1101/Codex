import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:material_ui/material_ui.dart' show ThemeMode;

class Account {
  const Account({
    this.id,
    this.role,
    required this.displayName,
    required this.savedItem,
    required this.themeMode,
    required this.hasDeletionRequest,
  });

  factory Account.fromJson(Map<String, dynamic> json) {
    return Account(
      id: json['id'] as String?,
      role: json['role'] as String?,
      displayName: json['displayName'] as String,
      savedItem: json['savedItem'] as String,
      themeMode: ThemeMode.values.byName(json['themeMode'] as String),
      hasDeletionRequest: json['deletionRequestedAt'] != null,
    );
  }

  final String? id;
  final String? role;
  final String displayName;
  final String savedItem;
  final ThemeMode themeMode;
  final bool hasDeletionRequest;

  String get storageScope => id ?? displayName;
  bool get isCustomer => role == null || role == 'customer';
}

enum SessionStatus { restoring, restoreFailed, ready, signingOut }

class AuthSession extends ChangeNotifier {
  AuthSession(this._api);

  static const _storage = FlutterSecureStorage();
  static const _storageKey = 'noti.sessionToken';
  static const _endpoint = '/auth/session';

  final Dio _api;
  SessionStatus _status = SessionStatus.restoring;
  Account? _account;
  String? _token;
  bool _disposed = false;

  SessionStatus get status => _status;
  Account? get account => _account;

  Future<void> restore() async {
    _setStatus(SessionStatus.restoring);
    try {
      final token = await _storage.read(key: _storageKey);
      if (token != null) {
        await _restoreAccount(token);
      }
    } catch (_) {
      _setStatus(SessionStatus.restoreFailed);
      return;
    }
    _setStatus(SessionStatus.ready);
  }

  Future<void> _restoreAccount(String token) async {
    try {
      final response = await _api.get<Map<String, dynamic>>(
        _endpoint,
        options: _authorization(token),
      );
      _account = _readAccount(response.data!);
      _token = token;
    } on DioException catch (error) {
      if (error.response?.statusCode != 401) {
        rethrow;
      }
      await _clearStoredToken(token);
    }
  }

  Future<void> signIn(String credential) async {
    final response = await _api.post<Map<String, dynamic>>(
      _endpoint,
      data: {'credential': credential},
    );
    final data = response.data!;
    final account = _readAccount(data);
    final token = data['token'] as String;
    await _storage.write(key: _storageKey, value: token);
    _token = token;
    _account = account;
    _setStatus(SessionStatus.ready);
  }

  Future<void> signOut() async {
    final token = _token!;
    _setStatus(SessionStatus.signingOut);
    try {
      await _api.delete<void>(_endpoint, options: _authorization(token));
      _token = null;
      _account = null;
      await _clearStoredToken(token);
    } finally {
      _setStatus(SessionStatus.ready);
    }
  }

  Future<void> updateSettings(String displayName, ThemeMode themeMode) {
    return _updateAccount(
      (authorization) => _api.patch<Map<String, dynamic>>(
        '/account/settings',
        data: {'displayName': displayName, 'themeMode': themeMode.name},
        options: authorization,
      ),
    );
  }

  Future<void> requestDeletion(String credential) {
    return _updateAccount(
      (authorization) => _api.post<Map<String, dynamic>>(
        '/account/deletion-request',
        data: {'credential': credential},
        options: authorization,
      ),
    );
  }

  Future<void> _updateAccount(
    Future<Response<Map<String, dynamic>>> Function(Options) request,
  ) async {
    final token = _token;
    final response = await authorized(request);
    if (_token == token) {
      _account = _readAccount(response.data!);
      _setStatus(SessionStatus.ready);
    }
  }

  Future<T> authorized<T>(Future<T> Function(Options) request) async {
    final token = _token;
    if (token == null || _status != SessionStatus.ready) {
      throw StateError('An active session is required.');
    }

    try {
      return await request(_authorization(token));
    } on DioException catch (error) {
      if (error.response?.statusCode == 401 && _token == token) {
        _token = null;
        _account = null;
        _setStatus(SessionStatus.ready);
        await _clearStoredToken(token);
      }
      rethrow;
    }
  }

  Future<void> _clearStoredToken(String token) async {
    if (await _storage.read(key: _storageKey) == token) {
      await _storage.delete(key: _storageKey);
    }
  }

  Account _readAccount(Map<String, dynamic> data) =>
      Account.fromJson(data['account'] as Map<String, dynamic>);

  Options _authorization(String token) =>
      Options(headers: {'Authorization': 'Bearer $token'});

  void _setStatus(SessionStatus status) {
    _status = status;
    if (!_disposed) {
      notifyListeners();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
