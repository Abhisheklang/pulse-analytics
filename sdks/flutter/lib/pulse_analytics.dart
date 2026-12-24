/// Pulse Flutter SDK. Original implementation against the Pulse
/// ingestion API: POST /api/send, POST /api/batch, and
/// GET /api/pulse/experiments/config for flag and experiment variants.
/// No cookies are read, set, or sent; the session cache token returned
/// by the server is kept in memory only.
library pulse_analytics;

import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:http/http.dart' as http;

/// FNV-1a over UTF-8 bytes, mapped to [0, 1). Deterministic.
double pulseHashRatio(String text) {
  var hash = 2166136261;
  for (final byte in utf8.encode(text)) {
    hash ^= byte;
    hash = (hash * 16777619) & 0xFFFFFFFF;
  }
  return hash / 4294967296.0;
}

class PulseConfig {
  const PulseConfig({
    required this.websiteId,
    this.baseUrl = 'http://localhost:3000',
    this.apiKey,
    this.distinctId,
    this.userAgent,
    this.language,
    this.hostname,
    this.optOut = false,
    this.flushAt = 20,
    this.flushInterval = const Duration(seconds: 10),
    this.timeout = const Duration(seconds: 5),
    this.maxRetries = 3,
    this.retryBase = const Duration(milliseconds: 250),
    this.recordExposure = true,
    this.flagCacheTtl = const Duration(seconds: 60),
    this.onError,
  });

  final String websiteId;
  final String baseUrl;
  final String? apiKey;
  final String? distinctId;
  final String? userAgent;
  final String? language;
  final String? hostname;
  final bool optOut;
  final int flushAt;
  final Duration flushInterval;
  final Duration timeout;
  final int maxRetries;
  final Duration retryBase;
  final bool recordExposure;
  final Duration flagCacheTtl;
  final void Function(Object error, List<Map<String, dynamic>> items)? onError;
}

class Pulse {
  Pulse(this.config, {http.Client? client})
      : _client = client ?? http.Client(),
        _distinctId = config.distinctId,
        _optedOut = config.optOut {
    if (config.websiteId.isEmpty) {
      throw ArgumentError('Pulse: websiteId is required');
    }
    if (config.flushInterval > Duration.zero) {
      _timer = Timer.periodic(config.flushInterval, (_) => flush());
    }
  }

  static const String version = '1.2.4';

  final PulseConfig config;
  final http.Client _client;
  final List<Map<String, dynamic>> _queue = [];
  final Set<String> _exposed = {};
  final Random _random = Random();
  String? _distinctId;
  Map<String, dynamic>? _group;
  String? _cache;
  String _salt = _newSalt();
  bool _optedOut;
  bool _closed = false;
  DateTime? _flagCacheAt;
  List<dynamic>? _flagCache;
  Timer? _timer;
  String? _currentScreen;

  static String _newSalt() =>
      '${DateTime.now().microsecondsSinceEpoch.toRadixString(36)}'
      '-${Random().nextInt(1 << 30).toRadixString(36)}';

  bool setOptOut(bool value) {
    _optedOut = value;
    if (value) {
      _queue.clear();
      _exposed.clear();
    }
    return _optedOut;
  }

  bool optOut() => setOptOut(true);
  bool optIn() => setOptOut(false);
  bool get isOptedOut => _optedOut;

  void reset() {
    _distinctId = null;
    _group = null;
    _cache = null;
    _salt = _newSalt();
    _exposed.clear();
    _currentScreen = null;
  }

  bool _enqueue(String type, Map<String, dynamic> payload) {
    if (_optedOut || _closed) return false;
    final body = <String, dynamic>{
      'website': config.websiteId,
      'id': _distinctId,
      'salt': _salt,
      'cache': _cache,
      'language': config.language,
      'hostname': config.hostname,
      ...payload,
    }..removeWhere((key, value) => value == null);
    _queue.add({'type': type, 'payload': body});
    if (_queue.length >= config.flushAt.clamp(1, 100)) {
      unawaited(flush());
    }
    return true;
  }

  Map<String, dynamic> _withGroup(Map<String, dynamic>? data) {
    return {...?_group, ...?data};
  }

  bool pageview({
    String url = '/',
    String? title,
    String? referrer,
    String? hostname,
    String? screen,
    int? status,
    Map<String, dynamic>? data,
  }) {
    return _enqueue('event', {
      'url': url,
      'title': title,
      'referrer': referrer,
      'hostname': hostname ?? Uri.tryParse(url)?.host ?? config.hostname,
      'screen': screen,
      'status': status,
      if (data != null) 'data': _withGroup(data),
    });
  }

  /// A screen view is a pageview with a screen path. Repeated views of
  /// the current screen are skipped.
  bool screen(String name, {Map<String, dynamic>? properties}) {
    if (name.isEmpty) {
      throw ArgumentError('Pulse: screen(name) needs a screen name');
    }
    if (name == _currentScreen) return false;
    _currentScreen = name;
    final path = name.startsWith('/') ? name : '/$name';
    return pageview(url: path, title: name, data: properties);
  }

  bool track(String name, [Map<String, dynamic>? data, String url = '/']) {
    if (name.isEmpty) {
      throw ArgumentError('Pulse: track(name, data) needs a name');
    }
    return _enqueue('event', {
      'name': name,
      'data': _withGroup(data),
      'url': url,
    });
  }

  bool event(String name, [Map<String, dynamic>? data]) => track(name, data);

  bool identify(String id, [Map<String, dynamic>? properties]) {
    if (id.isEmpty) {
      throw ArgumentError('Pulse: identify(id) needs an id');
    }
    _distinctId = id;
    return _enqueue('identify', {'id': id, 'data': properties});
  }

  bool group(String groupType, String groupId,
      [Map<String, dynamic>? properties]) {
    if (groupType.isEmpty || groupId.isEmpty) {
      throw ArgumentError('Pulse: group(type, id) needs both values');
    }
    _group = {'groupType': groupType, 'groupId': groupId};
    return track('group-identify', properties);
  }

  bool revenue(double amount,
      {String currency = 'USD',
      String name = 'revenue',
      Map<String, dynamic>? data}) {
    if (!amount.isFinite) {
      throw ArgumentError('Pulse: revenue(amount) needs a finite number');
    }
    return track(name, {...?data, 'revenue': amount, 'currency': currency});
  }

  /// Records one AI generation. Prompt and response text are not sent
  /// unless the caller puts them in data on purpose.
  bool aiGeneration({
    String? model,
    String? provider,
    int? promptTokens,
    int? completionTokens,
    double? latencyMs,
    double? cost,
    String? currency,
    String? traceId,
    Map<String, dynamic>? data,
  }) {
    final merged = <String, dynamic>{
      ...?data,
      'model': model,
      'provider': provider,
      'promptTokens': promptTokens,
      'completionTokens': completionTokens,
      if (promptTokens != null && completionTokens != null)
        'totalTokens': promptTokens + completionTokens,
      'latencyMs': latencyMs,
      'cost': cost,
      'currency': currency,
      'traceId': traceId,
    }..removeWhere((key, value) => value == null);
    return track('ai-generation', merged);
  }

  String get _baseUrl => config.baseUrl.replaceAll(RegExp(r'/+$'), '');

  Map<String, String> get _headers => {
        'content-type': 'application/json',
        'user-agent': config.userAgent ?? 'pulse-flutter-sdk/$version',
        if (config.apiKey != null) 'x-pulse-api-key': config.apiKey!,
        if (config.apiKey != null)
          'authorization': 'Bearer ${config.apiKey}',
      };

  Future<String> _request(String method, String url, [Object? payload]) async {
    Object lastError = StateError('Pulse: request failed');
    for (var attempt = 0; attempt <= config.maxRetries; attempt++) {
      if (attempt > 0) {
        final backoff = config.retryBase * (1 << (attempt - 1));
        await Future<void>.delayed(
            backoff + Duration(milliseconds: _random.nextInt(100)));
      }
      try {
        final uri = Uri.parse(url);
        final response = method == 'GET'
            ? await _client.get(uri, headers: _headers).timeout(config.timeout)
            : await _client
                .post(uri, headers: _headers, body: jsonEncode(payload))
                .timeout(config.timeout);
        if (response.statusCode == 429 || response.statusCode >= 500) {
          lastError =
              StateError('Pulse: request failed with ${response.statusCode}');
          continue;
        }
        if (response.statusCode >= 400) {
          throw StateError(
              'Pulse: request failed with ${response.statusCode}');
        }
        return response.body;
      } on StateError catch (error) {
        final message = error.message;
        if (message.startsWith('Pulse: request failed with 4') &&
            !message.endsWith('429')) {
          rethrow;
        }
        lastError = error;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  }

  Future<List<dynamic>> fetchFlags({bool force = false}) async {
    if (_optedOut) return [];
    final cachedAt = _flagCacheAt;
    if (!force &&
        _flagCache != null &&
        cachedAt != null &&
        DateTime.now().difference(cachedAt) < config.flagCacheTtl) {
      return _flagCache!;
    }
    final encoded = Uri.encodeQueryComponent(config.websiteId);
    final body = await _request(
        'GET', '$_baseUrl/api/pulse/experiments/config?websiteId=$encoded');
    final parsed = jsonDecode(body) as Map<String, dynamic>;
    final experiments = parsed['experiments'] as List<dynamic>? ?? [];
    _flagCache = experiments;
    _flagCacheAt = DateTime.now();
    return experiments;
  }

  /// Assigned variant name for a flag or experiment key, or null.
  Future<String?> evaluateFlag(String key, {String? distinctId}) async {
    if (_optedOut) return null;
    List<dynamic> experiments;
    try {
      experiments = await fetchFlags();
    } catch (_) {
      return null;
    }
    Map<String, dynamic>? found;
    for (final item in experiments) {
      if (item is Map<String, dynamic> && item['key'] == key) {
        found = item;
        break;
      }
    }
    final variants = found?['variants'] as List<dynamic>?;
    if (variants == null || variants.isEmpty) return null;
    final visitor = distinctId ?? _distinctId ?? _salt;
    var total = 0.0;
    for (final variant in variants) {
      total += ((variant as Map)['weight'] as num?)?.toDouble() ?? 0;
    }
    String? chosen;
    if (total <= 0) {
      chosen = (variants.first as Map)['name'] as String?;
    } else {
      var roll =
          pulseHashRatio('${config.websiteId}:$key:$visitor') * total;
      chosen = (variants.last as Map)['name'] as String?;
      for (final variant in variants) {
        roll -= ((variant as Map)['weight'] as num?)?.toDouble() ?? 0;
        if (roll <= 0) {
          chosen = variant['name'] as String?;
          break;
        }
      }
    }
    if (config.recordExposure &&
        chosen != null &&
        _exposed.add('$key:$chosen')) {
      track('experiment-exposure', {'experiment': key, 'variant': chosen});
    }
    return chosen;
  }

  Future<bool> isFlagEnabled(String key, {String? distinctId}) async {
    final variant = await evaluateFlag(key, distinctId: distinctId);
    return variant == 'true' ||
        variant == 'on' ||
        variant == 'enabled' ||
        variant == 'treatment';
  }

  Future<int> _sendBatch(List<Map<String, dynamic>> items) async {
    if (items.length == 1) {
      final body = await _request('POST', '$_baseUrl/api/send', items.first);
      final parsed = jsonDecode(body);
      if (parsed is Map && parsed['cache'] is String) {
        _cache = parsed['cache'] as String;
      }
      return 1;
    }
    final body = await _request('POST', '$_baseUrl/api/batch', items);
    final parsed = jsonDecode(body);
    if (parsed is List) {
      for (final result in parsed) {
        if (result is Map && result['cache'] is String) {
          _cache = result['cache'] as String;
        }
      }
    }
    return items.length;
  }

  /// Sends everything queued. Returns counts; never throws.
  Future<({int sent, int dropped})> flush() async {
    var sent = 0;
    var dropped = 0;
    while (!_optedOut && _queue.isNotEmpty) {
      final take = _queue.length > 100 ? 100 : _queue.length;
      final items = _queue.sublist(0, take);
      _queue.removeRange(0, take);
      try {
        sent += await _sendBatch(items);
      } catch (error) {
        dropped += items.length;
        config.onError?.call(error, items);
      }
    }
    return (sent: sent, dropped: dropped);
  }

  Future<({int sent, int dropped})> shutdown() async {
    final result = await flush();
    _closed = true;
    _timer?.cancel();
    return result;
  }
}
