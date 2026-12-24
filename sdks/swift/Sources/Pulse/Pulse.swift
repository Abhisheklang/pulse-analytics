import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// Pulse Swift SDK. Original implementation against the Pulse ingestion
// API: POST /api/send, POST /api/batch, and
// GET /api/pulse/experiments/config for flag and experiment variants.
// No cookies are read, set, or sent; the session cache token returned
// by the server is kept in memory only.

public struct PulseConfig {
    public var websiteId: String
    public var baseUrl: String = "http://localhost:3000"
    public var apiKey: String?
    public var distinctId: String?
    public var userAgent: String?
    public var language: String?
    public var hostname: String?
    public var optOut: Bool = false
    public var flushAt: Int = 20
    public var flushInterval: TimeInterval = 5
    public var timeout: TimeInterval = 5
    public var maxRetries: Int = 3
    public var retryBase: TimeInterval = 0.25
    public var recordExposure: Bool = true
    public var flagCacheTtl: TimeInterval = 60

    public init(websiteId: String) {
        self.websiteId = websiteId
    }
}

/// FNV-1a over UTF-8 bytes, mapped to [0, 1). Deterministic.
public func pulseHashRatio(_ text: String) -> Double {
    var hash: UInt32 = 2166136261
    for byte in text.utf8 {
        hash ^= UInt32(byte)
        hash = hash &* 16777619
    }
    return Double(hash) / 4294967296.0
}

public final class Pulse {
    public static let version = "1.2.4"

    private let config: PulseConfig
    private let session: URLSession
    private let lock = NSLock()
    private var queue: [[String: Any]] = []
    private var distinctId: String?
    private var groupContext: [String: Any]?
    private var cache: String?
    private var salt = UUID().uuidString
    private var optedOut: Bool
    private var closed = false
    private var exposed = Set<String>()
    private var flagCache: (at: Date, experiments: [[String: Any]])?
    private var timerTask: Task<Void, Never>?

    public init(config: PulseConfig) {
        precondition(!config.websiteId.isEmpty, "Pulse: websiteId is required")
        self.config = config
        self.distinctId = config.distinctId
        self.optedOut = config.optOut
        let sessionConfig = URLSessionConfiguration.ephemeral
        sessionConfig.httpCookieStorage = nil
        sessionConfig.httpShouldSetCookies = false
        sessionConfig.timeoutIntervalForRequest = config.timeout
        self.session = URLSession(configuration: sessionConfig)
        if config.flushInterval > 0 {
            timerTask = Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(
                        nanoseconds: UInt64(config.flushInterval * 1_000_000_000))
                    guard let self, !self.isClosed else { break }
                    _ = await self.flush()
                }
            }
        }
    }

    deinit { timerTask?.cancel() }

    private var isClosed: Bool {
        lock.lock()
        defer { lock.unlock() }
        return closed
    }

    @discardableResult
    public func setOptOut(_ value: Bool) -> Bool {
        lock.lock()
        optedOut = value
        if value {
            queue = []
            exposed = []
        }
        lock.unlock()
        return value
    }

    @discardableResult public func optOut() -> Bool { setOptOut(true) }
    @discardableResult public func optIn() -> Bool { setOptOut(false) }

    public func isOptedOut() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return optedOut
    }

    public func reset() {
        lock.lock()
        distinctId = nil
        groupContext = nil
        cache = nil
        salt = UUID().uuidString
        exposed = []
        lock.unlock()
    }

    @discardableResult
    private func enqueue(type: String, payload: [String: Any]) -> Bool {
        lock.lock()
        if optedOut || closed {
            lock.unlock()
            return false
        }
        var body: [String: Any] = [
            "website": config.websiteId,
            "salt": salt,
        ]
        if let distinctId { body["id"] = distinctId }
        if let cache { body["cache"] = cache }
        if let language = config.language { body["language"] = language }
        if let hostname = config.hostname { body["hostname"] = hostname }
        for (key, value) in payload { body[key] = value }
        queue.append(["type": type, "payload": body])
        let ready = queue.count >= max(1, min(100, config.flushAt))
        lock.unlock()
        if ready {
            Task { _ = await self.flush() }
        }
        return true
    }

    private func withGroup(_ data: [String: Any]?) -> [String: Any] {
        lock.lock()
        var merged = groupContext ?? [:]
        lock.unlock()
        for (key, value) in data ?? [:] { merged[key] = value }
        return merged
    }

    @discardableResult
    public func pageview(url: String = "/", title: String? = nil,
                         referrer: String? = nil, hostname: String? = nil,
                         screen: String? = nil, status: Int? = nil,
                         data: [String: Any]? = nil) -> Bool {
        var payload: [String: Any] = ["url": url]
        if let title { payload["title"] = title }
        if let referrer { payload["referrer"] = referrer }
        if let host = hostname ?? URL(string: url)?.host ?? config.hostname {
            payload["hostname"] = host
        }
        if let screen { payload["screen"] = screen }
        if let status { payload["status"] = status }
        if let data { payload["data"] = withGroup(data) }
        return enqueue(type: "event", payload: payload)
    }

    /// A screen view is a pageview with a screen path.
    @discardableResult
    public func screen(_ name: String, properties: [String: Any]? = nil) -> Bool {
        let path = name.hasPrefix("/") ? name : "/" + name
        return pageview(url: path, title: name, data: properties)
    }

    @discardableResult
    public func track(_ name: String, data: [String: Any]? = nil,
                      url: String = "/") -> Bool {
        precondition(!name.isEmpty, "Pulse: track(name, data) needs a name")
        return enqueue(type: "event", payload: [
            "name": name, "data": withGroup(data), "url": url,
        ])
    }

    @discardableResult
    public func event(_ name: String, data: [String: Any]? = nil) -> Bool {
        track(name, data: data)
    }

    @discardableResult
    public func identify(_ id: String, properties: [String: Any]? = nil) -> Bool {
        precondition(!id.isEmpty, "Pulse: identify(id) needs an id")
        lock.lock()
        distinctId = id
        lock.unlock()
        var payload: [String: Any] = ["id": id]
        if let properties { payload["data"] = properties }
        return enqueue(type: "identify", payload: payload)
    }

    @discardableResult
    public func group(_ groupType: String, groupId: String,
                      properties: [String: Any]? = nil) -> Bool {
        precondition(!groupType.isEmpty && !groupId.isEmpty,
                     "Pulse: group(type, id) needs both values")
        lock.lock()
        groupContext = ["groupType": groupType, "groupId": groupId]
        lock.unlock()
        return track("group-identify", data: properties)
    }

    @discardableResult
    public func revenue(_ amount: Double, currency: String = "USD",
                        name: String = "revenue",
                        data: [String: Any]? = nil) -> Bool {
        precondition(amount.isFinite, "Pulse: revenue(amount) needs a finite number")
        var merged = data ?? [:]
        merged["revenue"] = amount
        merged["currency"] = currency
        return track(name, data: merged)
    }

    /// Records one AI generation. Prompt and response text are not sent
    /// unless the caller puts them in data on purpose.
    @discardableResult
    public func aiGeneration(model: String? = nil, provider: String? = nil,
                             promptTokens: Int? = nil,
                             completionTokens: Int? = nil,
                             latencyMs: Double? = nil, cost: Double? = nil,
                             currency: String? = nil, traceId: String? = nil,
                             data: [String: Any]? = nil) -> Bool {
        var merged = data ?? [:]
        if let model { merged["model"] = model }
        if let provider { merged["provider"] = provider }
        if let promptTokens { merged["promptTokens"] = promptTokens }
        if let completionTokens { merged["completionTokens"] = completionTokens }
        if let promptTokens, let completionTokens {
            merged["totalTokens"] = promptTokens + completionTokens
        }
        if let latencyMs { merged["latencyMs"] = latencyMs }
        if let cost { merged["cost"] = cost }
        if let currency { merged["currency"] = currency }
        if let traceId { merged["traceId"] = traceId }
        return track("ai-generation", data: merged)
    }

    private var baseUrl: String {
        var value = config.baseUrl
        while value.hasSuffix("/") { value.removeLast() }
        return value
    }

    private func request(method: String, url: String,
                         payload: Any?) async throws -> Data {
        var lastError: Error = NSError(
            domain: "Pulse", code: -1,
            userInfo: [NSLocalizedDescriptionKey: "Pulse: request failed"])
        for attempt in 0...max(0, config.maxRetries) {
            if attempt > 0 {
                let delay = config.retryBase * pow(2.0, Double(attempt - 1))
                try? await Task.sleep(
                    nanoseconds: UInt64(delay * 1_000_000_000))
            }
            guard let endpoint = URL(string: url) else {
                throw NSError(domain: "Pulse", code: -2,
                              userInfo: [NSLocalizedDescriptionKey:
                                            "Pulse: invalid baseUrl"])
            }
            var request = URLRequest(url: endpoint)
            request.httpMethod = method
            request.timeoutInterval = config.timeout
            request.httpShouldHandleCookies = false
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.setValue(config.userAgent ?? "pulse-swift-sdk/\(Pulse.version)",
                             forHTTPHeaderField: "User-Agent")
            if let apiKey = config.apiKey {
                request.setValue(apiKey, forHTTPHeaderField: "x-pulse-api-key")
                request.setValue("Bearer \(apiKey)",
                                 forHTTPHeaderField: "Authorization")
            }
            if let payload {
                request.httpBody = try JSONSerialization.data(
                    withJSONObject: payload)
            }
            do {
                let (data, response) = try await session.data(for: request)
                let status = (response as? HTTPURLResponse)?.statusCode ?? 0
                if status == 429 || status >= 500 {
                    lastError = NSError(
                        domain: "Pulse", code: status,
                        userInfo: [NSLocalizedDescriptionKey:
                                      "Pulse: request failed with \(status)"])
                    continue
                }
                if status >= 400 {
                    throw NSError(
                        domain: "Pulse", code: status,
                        userInfo: [NSLocalizedDescriptionKey:
                                      "Pulse: request failed with \(status)"])
                }
                return data
            } catch let error as NSError where error.domain == "Pulse"
                && error.code >= 400 && error.code != 429 && error.code < 500 {
                throw error
            } catch {
                lastError = error
            }
        }
        throw lastError
    }

    public func fetchFlags(force: Bool = false) async throws -> [[String: Any]] {
        if isOptedOut() { return [] }
        lock.lock()
        if !force, let cached = flagCache,
           Date().timeIntervalSince(cached.at) < config.flagCacheTtl {
            let experiments = cached.experiments
            lock.unlock()
            return experiments
        }
        lock.unlock()
        let encoded = config.websiteId.addingPercentEncoding(
            withAllowedCharacters: .urlQueryAllowed) ?? config.websiteId
        let data = try await request(
            method: "GET",
            url: "\(baseUrl)/api/pulse/experiments/config?websiteId=\(encoded)",
            payload: nil)
        let parsed = (try? JSONSerialization.jsonObject(with: data))
            as? [String: Any]
        let experiments = parsed?["experiments"] as? [[String: Any]] ?? []
        lock.lock()
        flagCache = (at: Date(), experiments: experiments)
        lock.unlock()
        return experiments
    }

    /// Assigned variant name for a flag or experiment key, or nil.
    public func evaluateFlag(_ key: String,
                             distinctId visitorId: String? = nil) async -> String? {
        if isOptedOut() { return nil }
        guard let experiments = try? await fetchFlags(),
              let found = experiments.first(where: { $0["key"] as? String == key }),
              let variants = found["variants"] as? [[String: Any]],
              !variants.isEmpty else {
            return nil
        }
        lock.lock()
        let visitor = visitorId ?? distinctId ?? salt
        lock.unlock()
        let total = variants.reduce(0.0) {
            $0 + (($1["weight"] as? NSNumber)?.doubleValue ?? 0)
        }
        let chosen: String?
        if total <= 0 {
            chosen = variants[0]["name"] as? String
        } else {
            var roll = pulseHashRatio(
                "\(config.websiteId):\(key):\(visitor)") * total
            var pick = variants[variants.count - 1]["name"] as? String
            for variant in variants {
                roll -= (variant["weight"] as? NSNumber)?.doubleValue ?? 0
                if roll <= 0 {
                    pick = variant["name"] as? String
                    break
                }
            }
            chosen = pick
        }
        if config.recordExposure, let chosen {
            lock.lock()
            let fresh = exposed.insert("\(key):\(chosen)").inserted
            lock.unlock()
            if fresh {
                track("experiment-exposure",
                      data: ["experiment": key, "variant": chosen])
            }
        }
        return chosen
    }

    public func isFlagEnabled(_ key: String,
                              distinctId visitorId: String? = nil) async -> Bool {
        let variant = await evaluateFlag(key, distinctId: visitorId)
        return variant == "true" || variant == "on"
            || variant == "enabled" || variant == "treatment"
    }

    private func sendBatch(_ items: [[String: Any]]) async throws -> Int {
        if items.count == 1 {
            let data = try await request(
                method: "POST", url: "\(baseUrl)/api/send", payload: items[0])
            if let parsed = (try? JSONSerialization.jsonObject(with: data))
                as? [String: Any], let token = parsed["cache"] as? String {
                lock.lock()
                cache = token
                lock.unlock()
            }
            return 1
        }
        let data = try await request(
            method: "POST", url: "\(baseUrl)/api/batch", payload: items)
        if let results = (try? JSONSerialization.jsonObject(with: data))
            as? [[String: Any]] {
            for result in results {
                if let token = result["cache"] as? String {
                    lock.lock()
                    cache = token
                    lock.unlock()
                }
            }
        }
        return items.count
    }

    /// Sends everything queued. Returns counts; never throws.
    @discardableResult
    public func flush() async -> (sent: Int, dropped: Int) {
        var sent = 0
        var dropped = 0
        while true {
            lock.lock()
            if optedOut || queue.isEmpty {
                lock.unlock()
                return (sent: sent, dropped: dropped)
            }
            let items = Array(queue.prefix(100))
            queue.removeFirst(items.count)
            lock.unlock()
            do {
                sent += try await sendBatch(items)
            } catch {
                dropped += items.count
            }
        }
    }

    @discardableResult
    public func shutdown() async -> (sent: Int, dropped: Int) {
        let result = await flush()
        lock.lock()
        closed = true
        lock.unlock()
        timerTask?.cancel()
        return result
    }
}
