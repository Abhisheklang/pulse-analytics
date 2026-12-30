package works.usual.pulse

import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

@Stable
class PulseAppState(
    private val store: SecureStore,
    private val api: PulseApiClient,
    private val scope: CoroutineScope,
) {
    var serverUrl by mutableStateOf("")
    var username by mutableStateOf("admin")
    var password by mutableStateOf("")

    var token by mutableStateOf<String?>(null)
        private set
    var isAuthenticated by mutableStateOf(false)
        private set
    var isLoading by mutableStateOf(false)
        private set
    var isRefreshing by mutableStateOf(false)
        private set
    var errorMessage by mutableStateOf<String?>(null)
        private set
    var lastUpdatedText by mutableStateOf<String?>(null)
        private set
    var websites by mutableStateOf<List<Website>>(emptyList())
        private set
    var selectedWebsiteId by mutableStateOf<String?>(null)
        private set
    var period by mutableStateOf(TimePeriod.H24)
        private set
    var activeVisitors by mutableStateOf(0)
        private set
    var stats by mutableStateOf<WebsiteStats?>(null)
        private set
    var series by mutableStateOf<List<TimeSeriesPoint>>(emptyList())
        private set
    var topPages by mutableStateOf<List<MetricRow>>(emptyList())
        private set
    var topReferrers by mutableStateOf<List<MetricRow>>(emptyList())
        private set
    var topCountries by mutableStateOf<List<MetricRow>>(emptyList())
        private set
    var topDevices by mutableStateOf<List<MetricRow>>(emptyList())
        private set
    var topBrowsers by mutableStateOf<List<MetricRow>>(emptyList())
        private set
    var recentEvents by mutableStateOf<List<PulseEvent>>(emptyList())
        private set
    var realtime by mutableStateOf<RealtimeData?>(null)
        private set

    val selectedWebsite: Website?
        get() = websites.firstOrNull { it.id == selectedWebsiteId } ?: websites.firstOrNull()

    private var pollingJob: Job? = null

    fun restore() {
        store.getServerUrl()?.let { serverUrl = it }
        store.getUsername()?.takeIf { it.isNotBlank() }?.let { username = it }
        token = store.getToken()
        selectedWebsiteId = store.getSelectedWebsiteId()
        errorMessage = null
        if (serverUrl.isNotBlank() && !token.isNullOrBlank()) {
            isAuthenticated = true
            refreshAll()
            startRealtimePolling()
        } else {
            isAuthenticated = false
        }
    }

    fun signIn() {
        val normalized = api.normalizeBaseUrl(serverUrl)
        if (normalized.isBlank() || username.isBlank() || password.isBlank()) {
            errorMessage = "Please enter a server URL, username and password."
            return
        }
        val loginUsername = username
        val loginPassword = password
        isLoading = true
        errorMessage = null
        scope.launch {
            try {
                val response = api.login(normalized, loginUsername, loginPassword)
                val newToken = response.token
                serverUrl = normalized
                token = newToken
                store.setServerUrl(normalized)
                store.setUsername(loginUsername)
                store.setToken(newToken)
                password = ""
                isAuthenticated = true
                errorMessage = null
                isLoading = false
                refreshAll()
                startRealtimePolling()
            } catch (e: PulseApiException) {
                isLoading = false
                errorMessage = e.message?.takeIf { it.isNotBlank() } ?: "Sign-in failed."
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                isLoading = false
                errorMessage = e.message?.takeIf { it.isNotBlank() } ?: "Sign-in failed."
            }
        }
    }

    fun signOut() {
        stopRealtimePolling()
        store.clearAuth()
        token = null
        isAuthenticated = false
        isLoading = false
        isRefreshing = false
        errorMessage = null
        lastUpdatedText = null
        websites = emptyList()
        selectedWebsiteId = null
        activeVisitors = 0
        stats = null
        series = emptyList()
        topPages = emptyList()
        topReferrers = emptyList()
        topCountries = emptyList()
        topDevices = emptyList()
        topBrowsers = emptyList()
        recentEvents = emptyList()
        realtime = null
        password = ""
    }

    fun selectWebsite(id: String) {
        selectedWebsiteId = id
        store.setSelectedWebsiteId(id)
        refreshAll()
    }

    fun selectPeriod(p: TimePeriod) {
        period = p
        refreshAll()
    }

    fun refreshAll() {
        if (!isAuthenticated) return
        val baseUrl = serverUrl
        val authToken = token
        if (baseUrl.isBlank() || authToken.isNullOrBlank()) return
        if (websites.isEmpty()) {
            isLoading = true
        } else {
            isRefreshing = true
        }
        errorMessage = null
        scope.launch {
            try {
                val fetchedWebsites = api.websites(baseUrl, authToken)
                websites = fetchedWebsites
                if (fetchedWebsites.isEmpty()) {
                    selectedWebsiteId = null
                    activeVisitors = 0
                    stats = null
                    series = emptyList()
                    topPages = emptyList()
                    topReferrers = emptyList()
                    topCountries = emptyList()
                    topDevices = emptyList()
                    topBrowsers = emptyList()
                    recentEvents = emptyList()
                    realtime = null
                    lastUpdatedText = LocalTime.now().format(DateTimeFormatter.ofPattern("HH:mm:ss"))
                    return@launch
                }
                val effectiveId = selectedWebsiteId?.takeIf { id ->
                    fetchedWebsites.any { it.id == id }
                } ?: fetchedWebsites.first().id
                if (selectedWebsiteId != effectiveId) {
                    selectedWebsiteId = effectiveId
                    store.setSelectedWebsiteId(effectiveId)
                }
                val currentPeriod = period
                coroutineScope {
                    val visitorsDeferred = async { api.activeVisitors(baseUrl, authToken, effectiveId) }
                    val statsDeferred = async { api.stats(baseUrl, authToken, effectiveId, currentPeriod) }
                    val seriesDeferred = async { api.pageviews(baseUrl, authToken, effectiveId, currentPeriod) }
                    val topPagesDeferred = async { api.metrics(baseUrl, authToken, effectiveId, currentPeriod, "path") }
                    val topReferrersDeferred = async { api.metrics(baseUrl, authToken, effectiveId, currentPeriod, "referrer") }
                    val topCountriesDeferred = async { api.metrics(baseUrl, authToken, effectiveId, currentPeriod, "country") }
                    val topDevicesDeferred = async { api.metrics(baseUrl, authToken, effectiveId, currentPeriod, "device") }
                    val topBrowsersDeferred = async { api.metrics(baseUrl, authToken, effectiveId, currentPeriod, "browser") }
                    val eventsDeferred = async { api.events(baseUrl, authToken, effectiveId, currentPeriod) }
                    val realtimeDeferred = async { api.realtime(baseUrl, authToken, effectiveId) }

                    val fetchedActiveVisitors = visitorsDeferred.await()
                    val fetchedStats = statsDeferred.await()
                    val fetchedSeries = seriesDeferred.await()
                    val fetchedTopPages = topPagesDeferred.await()
                    val fetchedTopReferrers = topReferrersDeferred.await()
                    val fetchedTopCountries = topCountriesDeferred.await()
                    val fetchedTopDevices = topDevicesDeferred.await()
                    val fetchedTopBrowsers = topBrowsersDeferred.await()
                    val fetchedRecentEvents = eventsDeferred.await()
                    val fetchedRealtime = realtimeDeferred.await()

                    activeVisitors = fetchedActiveVisitors
                    stats = fetchedStats
                    series = fetchedSeries
                    topPages = fetchedTopPages
                    topReferrers = fetchedTopReferrers
                    topCountries = fetchedTopCountries
                    topDevices = fetchedTopDevices
                    topBrowsers = fetchedTopBrowsers
                    recentEvents = fetchedRecentEvents
                    realtime = fetchedRealtime
                    lastUpdatedText = LocalTime.now().format(DateTimeFormatter.ofPattern("HH:mm:ss"))
                    errorMessage = null
                }
            } catch (e: PulseApiException) {
                if (e.unauthorized) {
                    signOut()
                    errorMessage = "Session expired. Please sign in again."
                } else {
                    errorMessage = e.message?.takeIf { it.isNotBlank() } ?: "Request failed."
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                errorMessage = e.message?.takeIf { it.isNotBlank() } ?: "Request failed."
            } finally {
                isLoading = false
                isRefreshing = false
            }
        }
    }

    fun refreshRealtime() {
        if (!isAuthenticated) return
        val baseUrl = serverUrl
        val authToken = token
        val websiteId = selectedWebsiteId
        if (baseUrl.isBlank() || authToken.isNullOrBlank() || websiteId == null) return
        scope.launch {
            try {
                val (fetchedActiveVisitors, fetchedRealtime) = coroutineScope {
                    val visitorsDeferred = async { api.activeVisitors(baseUrl, authToken, websiteId) }
                    val realtimeDeferred = async { api.realtime(baseUrl, authToken, websiteId) }
                    visitorsDeferred.await() to realtimeDeferred.await()
                }
                activeVisitors = fetchedActiveVisitors
                realtime = fetchedRealtime
            } catch (e: PulseApiException) {
                if (e.unauthorized) {
                    signOut()
                    errorMessage = "Session expired. Please sign in again."
                } else {
                    errorMessage = e.message?.takeIf { it.isNotBlank() } ?: "Refresh failed."
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                errorMessage = e.message?.takeIf { it.isNotBlank() } ?: "Refresh failed."
            }
        }
    }

    fun startRealtimePolling() {
        if (pollingJob?.isActive == true) return
        pollingJob = scope.launch {
            while (isActive) {
                delay(10_000)
                if (isAuthenticated && selectedWebsiteId != null) {
                    refreshRealtime()
                }
            }
        }
    }

    fun stopRealtimePolling() {
        pollingJob?.cancel()
        pollingJob = null
    }
}
