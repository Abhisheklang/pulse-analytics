import Foundation

struct LoginResponse: Codable, Sendable, Equatable {
    var token: String
    var user: PulseUser
    var twoFactorSetupRequired: Bool?
}

struct PulseUser: Codable, Sendable, Equatable, Identifiable {
    var id: String
    var username: String
    var role: String
    var displayName: String?
}

struct Website: Codable, Sendable, Equatable, Identifiable {
    var id: String
    var name: String
    var domain: String?
}

struct ActiveVisitors: Codable, Sendable, Equatable {
    var visitors: Int
}

struct MetricPair: Codable, Sendable, Equatable {
    var value: Double
    var prev: Double
}

typealias MetricValue = MetricPair

struct WebsiteStats: Codable, Sendable, Equatable {
    var pageviews: MetricPair
    var visitors: MetricPair
    var visits: MetricPair
    var bounces: MetricPair
    var totaltime: MetricPair
}

struct TimeSeriesPoint: Codable, Sendable, Equatable, Identifiable {
    var x: String
    var pageviews: Int
    var visitors: Int

    var id: String { x }
    var parsedDate: Date? { PulseFormat.parseISO(x) }
}

struct MetricRow: Codable, Sendable, Equatable, Identifiable {
    var x: String
    var y: Int

    var id: String { x }
}

struct PulseEvent: Codable, Sendable, Equatable, Identifiable {
    var id: String
    var createdAt: String
    var eventType: Int
    var eventName: String?
    var urlPath: String?
    var pageTitle: String?
    var referrerDomain: String?
    var country: String?
    var browser: String?
    var os: String?
    var device: String?

    var parsedDate: Date? { PulseFormat.parseISO(createdAt) }
}

struct EventsResponse: Codable, Sendable, Equatable {
    var data: [PulseEvent]
    var count: Int
}

struct RealtimeTotals: Codable, Sendable, Equatable {
    var pageviews: Int
    var visitors: Int
    var visits: Int
    var events: Int
}

struct RealtimeResponse: Codable, Sendable, Equatable {
    var active: Int
    var totals: RealtimeTotals
    var series: [TimeSeriesPoint]
}

enum TimePeriod: String, CaseIterable, Identifiable, Sendable {
    case h24 = "24h"
    case d7 = "7d"
    case d30 = "30d"
    case d90 = "90d"

    var id: String { rawValue }

    var label: String {
        switch self {
        case .h24: return "24 Hours"
        case .d7: return "7 Days"
        case .d30: return "30 Days"
        case .d90: return "90 Days"
        }
    }
    var chartUnit: String { self == .h24 ? "hour" : "day" }
}

enum PulseFormat: Sendable {
    static func parseISO(_ s: String) -> Date? {
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return nil }
        let f1 = ISO8601DateFormatter(); f1.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f1.date(from: t) { return d }
        let f2 = ISO8601DateFormatter(); f2.formatOptions = [.withInternetDateTime]
        if let d = f2.date(from: t) { return d }
        let fmts = ["yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", "yyyy-MM-dd'T'HH:mm:ss'Z'", "yyyy-MM-dd'T'HH:mm:ssXXX", "yyyy-MM-dd HH:mm:ss"].map { fmt -> DateFormatter in
            let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.timeZone = TimeZone(secondsFromGMT: 0); f.dateFormat = fmt; return f
        }
        for f in fmts { if let d = f.date(from: t) { return d } }
        return nil
    }
    static func compactInt(_ v: Int) -> String {
        if v < 0 { return "-" + compactInt(-v) }
        if v >= 1_000_000 { let d = Double(v) / 1_000_000; return d == d.rounded() ? "\(Int(d))M" : String(format: "%.1fM", d) }
        if v >= 1_000 { let d = Double(v) / 1_000; return d == d.rounded() ? "\(Int(d))K" : String(format: "%.1fK", d) }
        return "\(v)"
    }
    static func duration(seconds: Double) -> String {
        guard seconds.isFinite, seconds > 0 else { return "0s" }
        let total = Int(seconds.rounded()); let h = total / 3600; let m = (total % 3600) / 60; let s = total % 60
        if h > 0 { return "\(h)h \(m)m \(s)s" }
        if m > 0 { return "\(m)m \(s)s" }
        return "\(s)s"
    }
    static func deltaPercent(current: Double, prev: Double) -> Int? {
        guard prev != 0, current.isFinite, prev.isFinite else { return nil }
        return Int(((current - prev) / prev * 100).rounded())
    }
    static func relativeTime(_ date: Date) -> String {
        let s = Date().timeIntervalSince(date)
        if s < 5 { return "just now" }
        if s < 60 { return "\(Int(s))s ago" }
        if s < 3600 { return "\(Int(s / 60))m ago" }
        if s < 86400 { return "\(Int(s / 3600))h ago" }
        if s < 86400 * 30 { return "\(Int(s / 86400))d ago" }
        let f = DateFormatter(); f.dateStyle = .medium; f.timeStyle = .none; return f.string(from: date)
    }
}
