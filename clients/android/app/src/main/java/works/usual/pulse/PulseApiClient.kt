package works.usual.pulse

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.ZoneId

class PulseApiException(
    val statusCode: Int,
    message: String,
    val unauthorized: Boolean = statusCode == 401
) : Exception(message)

class PulseApiClient {

    fun normalizeBaseUrl(raw: String): String = Companion.normalizeBaseUrl(raw)

    suspend fun login(baseUrl: String, username: String, password: String): LoginResponse =
        withContext(Dispatchers.IO) {
            val payload = JSONObject().put("username", username).put("password", password).toString()
            parseLogin(execute("POST", buildUrl(baseUrl, "/api/auth/login"), null, payload))
        }

    suspend fun websites(baseUrl: String, token: String): List<Website> =
        withContext(Dispatchers.IO) { parseWebsites(execute("GET", buildUrl(baseUrl, "/api/websites"), token, null)) }

    suspend fun activeVisitors(baseUrl: String, token: String, websiteId: String): Int =
        withContext(Dispatchers.IO) {
            parseActiveVisitors(execute("GET", buildUrl(baseUrl, "/api/websites/${seg(websiteId)}/active"), token, null))
        }

    suspend fun stats(
        baseUrl: String, token: String, websiteId: String, period: TimePeriod,
        timezone: String = ZoneId.systemDefault().id
    ): WebsiteStats = withContext(Dispatchers.IO) {
        val q = linkedMapOf("period" to period.apiValue, "timezone" to timezone)
        parseStats(execute("GET", buildUrl(baseUrl, "/api/websites/${seg(websiteId)}/stats", q), token, null))
    }

    suspend fun pageviews(
        baseUrl: String, token: String, websiteId: String, period: TimePeriod,
        timezone: String = ZoneId.systemDefault().id
    ): List<TimeSeriesPoint> = withContext(Dispatchers.IO) {
        val q = linkedMapOf("period" to period.apiValue, "unit" to period.chartUnit, "timezone" to timezone)
        parseTimeSeries(execute("GET", buildUrl(baseUrl, "/api/websites/${seg(websiteId)}/pageviews", q), token, null))
    }

    suspend fun metrics(
        baseUrl: String, token: String, websiteId: String, period: TimePeriod, type: String, limit: Int = 10
    ): List<MetricRow> = withContext(Dispatchers.IO) {
        val q = linkedMapOf("period" to period.apiValue, "type" to type, "limit" to limit.toString())
        parseMetrics(execute("GET", buildUrl(baseUrl, "/api/websites/${seg(websiteId)}/metrics", q), token, null))
    }

    suspend fun events(
        baseUrl: String, token: String, websiteId: String, period: TimePeriod, pageSize: Int = 30
    ): List<PulseEvent> = withContext(Dispatchers.IO) {
        val q = linkedMapOf("period" to period.apiValue, "pageSize" to pageSize.toString())
        parseEvents(execute("GET", buildUrl(baseUrl, "/api/websites/${seg(websiteId)}/events", q), token, null))
    }

    suspend fun realtime(baseUrl: String, token: String, websiteId: String): RealtimeData =
        withContext(Dispatchers.IO) {
            parseRealtime(execute("GET", buildUrl(baseUrl, "/api/realtime/${seg(websiteId)}"), token, null))
        }

    private fun execute(method: String, urlString: String, token: String?, jsonBody: String?): String {
        var connection: HttpURLConnection? = null
        try {
            connection = URL(urlString).openConnection() as HttpURLConnection
            connection.requestMethod = method
            connection.connectTimeout = 10000
            connection.readTimeout = 10000
            connection.useCaches = false
            connection.setRequestProperty("Accept", "application/json")
            if (!token.isNullOrBlank()) connection.setRequestProperty("Authorization", "Bearer $token")
            if (jsonBody != null) {
                connection.doInput = true
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                connection.outputStream.bufferedWriter(Charsets.UTF_8).use { it.write(jsonBody) }
            } else {
                connection.doInput = true
            }
            val status = connection.responseCode
            if (status in 200..299) {
                return connection.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            }
            val errorBody = try {
                connection.errorStream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            } catch (ignored: Exception) {
                ""
            }
            var parsed = ""
            if (errorBody.isNotBlank()) {
                try {
                    val err = JSONObject(errorBody)
                    parsed = err.str("message").ifBlank { err.str("error") }
                } catch (ignored: Exception) {
                    parsed = ""
                }
            }
            val message = when {
                parsed.isNotBlank() -> parsed
                errorBody.isNotBlank() -> errorBody.trim().take(200)
                else -> "HTTP $status"
            }
            throw PulseApiException(status, message)
        } catch (e: PulseApiException) {
            throw e
        } catch (e: IOException) {
            throw PulseApiException(0, e.message ?: "Network error")
        } finally {
            connection?.disconnect()
        }
    }

    private fun buildUrl(baseUrl: String, path: String, query: Map<String, String> = emptyMap()): String {
        val base = Companion.normalizeBaseUrl(baseUrl)
        if (query.isEmpty()) return "$base$path"
        val qs = query.entries.joinToString("&") { (k, v) ->
            "${URLEncoder.encode(k, Charsets.UTF_8.name())}=${URLEncoder.encode(v, Charsets.UTF_8.name())}"
        }
        return "$base$path?$qs"
    }

    private fun seg(value: String): String =
        URLEncoder.encode(value, Charsets.UTF_8.name()).replace("+", "%20")

    private fun JSONObject.str(key: String): String {
        val v = opt(key) ?: return ""
        return if (v == JSONObject.NULL) "" else v.toString()
    }

    private fun JSONObject.strFirst(vararg keys: String): String {
        for (k in keys) str(k).takeIf { it.isNotEmpty() }?.let { return it }
        return ""
    }

    private fun JSONObject.num(key: String): Double {
        val v = opt(key) ?: return 0.0
        if (v == JSONObject.NULL) return 0.0
        return when (v) {
            is Number -> v.toDouble()
            is String -> v.toDoubleOrNull() ?: 0.0
            else -> 0.0
        }
    }

    private fun JSONObject.numFirst(vararg keys: String): Double {
        for (k in keys) if (has(k) && opt(k) != JSONObject.NULL && opt(k) != null) return num(k)
        return 0.0
    }

    private fun JSONObject.int(key: String): Int {
        val v = opt(key) ?: return 0
        if (v == JSONObject.NULL) return 0
        return when (v) {
            is Number -> v.toInt()
            is String -> v.toIntOrNull() ?: v.toDoubleOrNull()?.toInt() ?: 0
            else -> 0
        }
    }

    private fun JSONObject.intFirst(vararg keys: String): Int {
        for (k in keys) if (has(k) && opt(k) != JSONObject.NULL && opt(k) != null) return int(k)
        return 0
    }

    private fun JSONObject.obj(key: String): JSONObject? = opt(key) as? JSONObject

    private fun parseLogin(body: String): LoginResponse {
        return try {
            val root = JSONObject(body)
            val userObj = root.obj("user")
            val user = if (userObj != null) {
                PulseUser(
                    id = userObj.str("id"),
                    username = userObj.str("username"),
                    role = userObj.str("role"),
                    displayName = userObj.strFirst("displayName", "display_name", "name")
                )
            } else {
                PulseUser(username = root.str("username"))
            }
            LoginResponse(token = root.str("token"), user = user)
        } catch (e: Exception) {
            LoginResponse()
        }
    }

    private fun parseWebsites(body: String): List<Website> {
        return try {
            val arr = JSONArray(body)
            buildList {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    add(Website(id = o.str("id"), name = o.str("name"), domain = o.str("domain")))
                }
            }
        } catch (e: Exception) {
            emptyList()
        }
    }

    private fun parseActiveVisitors(body: String): Int {
        return try {
            JSONObject(body).intFirst("visitors", "active", "activeVisitors")
        } catch (e: Exception) {
            0
        }
    }

    private fun parsePair(root: JSONObject, vararg keys: String): MetricPair {
        for (k in keys) {
            val o = root.obj(k) ?: continue
            return MetricPair(value = o.num("value"), prev = o.numFirst("prev", "previous", "prevValue"))
        }
        return MetricPair()
    }

    private fun parseStats(body: String): WebsiteStats {
        return try {
            val root = JSONObject(body)
            WebsiteStats(
                pageviews = parsePair(root, "pageviews"),
                visitors = parsePair(root, "visitors"),
                visits = parsePair(root, "visits"),
                bounces = parsePair(root, "bounces"),
                totaltime = parsePair(root, "totaltime", "totalTime", "total_time")
            )
        } catch (e: Exception) {
            WebsiteStats()
        }
    }

    private fun parseTimeSeries(body: String): List<TimeSeriesPoint> {
        return try {
            val arr = JSONArray(body)
            buildList {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    add(
                        TimeSeriesPoint(
                            x = o.strFirst("x", "label", "time", "date"),
                            pageviews = o.int("pageviews"),
                            visitors = o.int("visitors")
                        )
                    )
                }
            }
        } catch (e: Exception) {
            emptyList()
        }
    }

    private fun parseMetrics(body: String): List<MetricRow> {
        return try {
            val arr = JSONArray(body)
            buildList {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    add(MetricRow(x = o.strFirst("x", "label", "name"), y = o.intFirst("y", "count", "value")))
                }
            }
        } catch (e: Exception) {
            emptyList()
        }
    }

    private fun parseEvents(body: String): List<PulseEvent> {
        val arr: JSONArray = try {
            if (body.trim().startsWith("[")) {
                JSONArray(body)
            } else {
                val root = JSONObject(body)
                (root.opt("data") as? JSONArray) ?: (root.opt("events") as? JSONArray) ?: JSONArray()
            }
        } catch (e: Exception) {
            return emptyList()
        }
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                add(
                    PulseEvent(
                        id = o.str("id"),
                        createdAt = o.strFirst("createdAt", "created_at", "timestamp", "time"),
                        eventType = o.strFirst("eventType", "event_type", "type"),
                        eventName = o.strFirst("eventName", "event_name", "name"),
                        urlPath = o.strFirst("urlPath", "url_path", "path", "url"),
                        pageTitle = o.strFirst("pageTitle", "page_title", "title"),
                        referrerDomain = o.strFirst("referrerDomain", "referrer_domain", "referrer"),
                        country = o.str("country"),
                        browser = o.str("browser"),
                        os = o.str("os"),
                        device = o.str("device")
                    )
                )
            }
        }
    }

    private fun parseRealtime(body: String): RealtimeData {
        return try {
            val root = JSONObject(body)
            val totalsObj = root.obj("totals")
            val totals = if (totalsObj != null) {
                RealtimeTotals(
                    pageviews = totalsObj.int("pageviews"),
                    visitors = totalsObj.int("visitors"),
                    visits = totalsObj.int("visits"),
                    events = totalsObj.int("events")
                )
            } else {
                RealtimeTotals()
            }
            val seriesArr = (root.opt("series") as? JSONArray) ?: JSONArray()
            val series = buildList {
                for (i in 0 until seriesArr.length()) {
                    val o = seriesArr.optJSONObject(i) ?: continue
                    add(
                        TimeSeriesPoint(
                            x = o.strFirst("x", "label", "time", "date"),
                            pageviews = o.int("pageviews"),
                            visitors = o.int("visitors")
                        )
                    )
                }
            }
            RealtimeData(active = root.intFirst("active", "visitors"), totals = totals, series = series)
        } catch (e: Exception) {
            RealtimeData()
        }
    }

    companion object {
        fun normalizeBaseUrl(raw: String): String {
            var trimmed = raw.trim()
            if (trimmed.isEmpty()) return ""
            if (!trimmed.startsWith("http://", ignoreCase = true) &&
                !trimmed.startsWith("https://", ignoreCase = true)
            ) {
                trimmed = "https://$trimmed"
            }
            while (trimmed.endsWith("/") && trimmed.length > 1) trimmed = trimmed.dropLast(1)
            return trimmed
        }
    }
}
