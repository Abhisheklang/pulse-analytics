import Foundation
import Combine

@MainActor
final class PulseViewModel: ObservableObject {
    @Published var serverURL: String = ""
    @Published var username: String = ""
    @Published var password: String = ""
    @Published var token: String? = nil
    @Published var currentUser: PulseUser? = nil
    @Published var isAuthenticated: Bool = false
    @Published var isLoading: Bool = false
    @Published var errorMessage: String? = nil
    @Published var lastUpdated: Date? = nil
    @Published var websites: [Website] = []
    @Published var selectedWebsiteId: String? = nil
    @Published var period: TimePeriod = .d7
    @Published var activeVisitors: Int = 0
    @Published var stats: WebsiteStats? = nil
    @Published var series: [TimeSeriesPoint] = []
    @Published var topPages: [MetricRow] = []
    @Published var topReferrers: [MetricRow] = []
    @Published var topCountries: [MetricRow] = []
    @Published var topDevices: [MetricRow] = []
    @Published var topBrowsers: [MetricRow] = []
    @Published var recentEvents: [PulseEvent] = []
    @Published var realtime: RealtimeResponse? = nil

    private var pollingTask: Task<Void, Never>?

    init() { restoreSession() }

    var selectedWebsite: Website? { websites.first { $0.id == selectedWebsiteId } }
    var effectiveBaseURL: URL? { try? PulseAPI.normalizedBaseURL(from: serverURL) }
    var bounceRate: Double {
        guard let stats, stats.visits.value > 0 else { return 0 }
        return min(100, (stats.bounces.value / stats.visits.value) * 100)
    }
    var avgVisitDuration: Double {
        guard let stats, stats.visits.value > 0 else { return 0 }
        return stats.totaltime.value / stats.visits.value
    }

    func restoreSession() {
        if let v = KeychainStore.serverURL() { serverURL = v }
        if let v = KeychainStore.username() { username = v }
        if let v = KeychainStore.selectedWebsiteID() { selectedWebsiteId = v }
        if let t = KeychainStore.token(), !t.isEmpty, effectiveBaseURL != nil {
            token = t; isAuthenticated = true; errorMessage = nil; startPolling(); Task { await refreshAll() }
        } else {
            token = nil; isAuthenticated = false
        }
    }

    func signIn() async {
        let url = serverURL.trimmingCharacters(in: .whitespacesAndNewlines)
        let user = username.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !url.isEmpty, !user.isEmpty, !password.isEmpty else { errorMessage = "Enter your server URL, username, and password."; return }
        serverURL = url; username = user; isLoading = true; errorMessage = nil
        defer { isLoading = false }
        do {
            let response = try await PulseAPI(baseURL: url).login(baseURL: url, username: user, password: password)
            token = response.token; currentUser = response.user; isAuthenticated = true
            KeychainStore.setServerURL(effectiveBaseURL?.absoluteString ?? url)
            KeychainStore.setUsername(user); KeychainStore.setToken(response.token)
            password = ""; startPolling(); await refreshAll()
        } catch PulseAPIError.unauthorized {
            token = nil; isAuthenticated = false; errorMessage = "Invalid username or password."
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func signOut() {
        stopPolling()
        token = nil; currentUser = nil; isAuthenticated = false; password = ""; errorMessage = nil
        websites = []; selectedWebsiteId = nil; activeVisitors = 0; stats = nil; series = []
        topPages = []; topReferrers = []; topCountries = []; topDevices = []; topBrowsers = []
        recentEvents = []; realtime = nil; lastUpdated = nil
        KeychainStore.deleteToken(); KeychainStore.deleteSelectedWebsiteID()
    }

    func refreshAll() async {
        guard isAuthenticated, let api = makeAPI() else { return }
        isLoading = true; defer { isLoading = false }
        do {
            websites = try await api.websites()
            if selectedWebsiteId == nil || !websites.contains(where: { $0.id == selectedWebsiteId }) {
                selectedWebsiteId = websites.first?.id
                if let id = selectedWebsiteId { KeychainStore.setSelectedWebsiteID(id) } else { KeychainStore.deleteSelectedWebsiteID() }
            }
            guard let id = selectedWebsiteId else { return }
            activeVisitors = try await api.active(websiteId: id).visitors
            stats = try await api.stats(websiteId: id, period: period)
            series = try await api.pageviews(websiteId: id, period: period)
            topPages = try await api.metrics(websiteId: id, period: period, type: "path", limit: 10)
            topReferrers = try await api.metrics(websiteId: id, period: period, type: "referrer", limit: 10)
            topCountries = try await api.metrics(websiteId: id, period: period, type: "country", limit: 10)
            topDevices = try await api.metrics(websiteId: id, period: period, type: "device", limit: 10)
            topBrowsers = try await api.metrics(websiteId: id, period: period, type: "browser", limit: 10)
            recentEvents = try await api.events(websiteId: id, period: period, pageSize: 30).data
            realtime = try await api.realtime(websiteId: id)
            lastUpdated = Date(); errorMessage = nil
        } catch PulseAPIError.unauthorized {
            signOut(); errorMessage = "Your session expired. Please sign in again."
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func refreshRealtime() async {
        guard isAuthenticated, let id = selectedWebsiteId, let api = makeAPI() else { return }
        do {
            let response = try await api.realtime(websiteId: id)
            realtime = response; activeVisitors = response.active; lastUpdated = Date()
        } catch PulseAPIError.unauthorized {
            signOut(); errorMessage = "Your session expired. Please sign in again."
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func makeAPI() -> PulseAPI? {
        guard let token, !token.isEmpty, !serverURL.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        return PulseAPI(baseURL: serverURL, token: token)
    }
    private func startPolling() {
        stopPolling()
        pollingTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(10))
                if Task.isCancelled { break }
                await self?.refreshRealtime()
            }
        }
    }
    private func stopPolling() { pollingTask?.cancel(); pollingTask = nil }
}
