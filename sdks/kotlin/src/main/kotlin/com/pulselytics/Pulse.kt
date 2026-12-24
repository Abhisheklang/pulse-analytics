package com.pulselytics

import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URI
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

/**
 * Pulse Kotlin SDK. Original implementation against the Pulse
 * ingestion API: POST /api/send, POST /api/batch, and
 * GET /api/pulse/experiments/config for flag and experiment variants.
 * JDK only, no dependencies. No cookies are read, set, or sent; the
 * session cache token returned by the server is kept in memory only.
 */
class Pulse(private val config: Config) : AutoCloseable {

    data class Config(
        val websiteId: String,
        val baseUrl: String = "http://localhost:3000",
        val apiKey: String? = null,
        val distinctId: String? = null,
        val userAgent: String? = null,
        val language: String? = null,
        val hostname: String? = null,
        val optOut: Boolean = false,
        val flushAt: Int = 20,
        val flushIntervalMs: Long = 5000,
        val timeoutMs: Int = 5000,
        val maxRetries: Int = 3,
        val retryBaseMs: Long = 250,
        val recordExposure: Boolean = true,
        val flagCacheTtlMs: Long = 60000,
        val onError: ((Exception, List<Map<String, Any?>>) -> Unit)? = null,
    )

    private val lock = Any()
    private val queue = mutableListOf<Map<String, Any?>>()
    private val exposed = mutableSetOf<String>()
    private var distinctId: String? = config.distinctId
    private var groupContext: Map<String, Any?>? = null
    private var cache: String? = null
    private var salt: String = UUID.randomUUID().toString()
    private var optedOut: Boolean = config.optOut
    private var closed: Boolean = false
    private var flagCacheAt: Long = 0
    private var flagCache: List<Map<String, Any?>>? = null
    private var timer: ScheduledExecutorService? = null

    init {
        require(config.websiteId.isNotEmpty()) { "Pulse: websiteId is required" }
        if (config.flushIntervalMs > 0) {
            timer = Executors.newSingleThreadScheduledExecutor { runnable ->
                Thread(runnable, "pulse-flush").apply { isDaemon = true }
            }
            timer?.scheduleAtFixedRate(
                { flush() }, config.flushIntervalMs, config.flushIntervalMs,
                TimeUnit.MILLISECONDS,
            )
        }
    }

    fun setOptOut(value: Boolean): Boolean {
        synchronized(lock) {
            optedOut = value
            if (value) {
                queue.clear()
                exposed.clear()
            }
        }
        return value
    }

    fun optOut(): Boolean = setOptOut(true)
    fun optIn(): Boolean = setOptOut(false)
    fun isOptedOut(): Boolean = synchronized(lock) { optedOut }

    fun reset() {
        synchronized(lock) {
            distinctId = null
            groupContext = null
            cache = null
            salt = UUID.randomUUID().toString()
            exposed.clear()
        }
    }

    private fun enqueue(type: String, payload: Map<String, Any?>): Boolean {
        val ready: Boolean
        synchronized(lock) {
            if (optedOut || closed) return false
            val body = linkedMapOf<String, Any?>(
                "website" to config.websiteId,
                "id" to distinctId,
                "salt" to salt,
                "cache" to cache,
                "language" to config.language,
                "hostname" to config.hostname,
            )
            body.putAll(payload)
            body.entries.removeIf { it.value == null }
            queue.add(mapOf("type" to type, "payload" to body))
            ready = queue.size >= config.flushAt.coerceIn(1, 100)
        }
        if (ready) {
            Thread({ flush() }, "pulse-flush-now").apply { isDaemon = true }.start()
        }
        return true
    }

    private fun withGroup(data: Map<String, Any?>?): Map<String, Any?> {
        val merged = linkedMapOf<String, Any?>()
        synchronized(lock) { groupContext?.let { merged.putAll(it) } }
        data?.let { merged.putAll(it) }
        return merged
    }

    fun pageview(
        url: String = "/",
        title: String? = null,
        referrer: String? = null,
        hostname: String? = null,
        screen: String? = null,
        status: Int? = null,
        data: Map<String, Any?>? = null,
    ): Boolean {
        val payload = linkedMapOf<String, Any?>(
            "url" to url,
            "title" to title,
            "referrer" to referrer,
            "hostname" to (hostname ?: hostnameOf(url) ?: config.hostname),
            "screen" to screen,
            "status" to status,
        )
        if (data != null) payload["data"] = withGroup(data)
        return enqueue("event", payload)
    }

    /** A screen view is a pageview with a screen path. */
    fun screen(name: String, properties: Map<String, Any?>? = null): Boolean {
        val path = if (name.startsWith("/")) name else "/$name"
        return pageview(url = path, title = name, data = properties)
    }

    fun track(
        name: String,
        data: Map<String, Any?>? = null,
        url: String = "/",
    ): Boolean {
        require(name.isNotEmpty()) { "Pulse: track(name, data) needs a name" }
        return enqueue(
            "event",
            mapOf("name" to name, "data" to withGroup(data), "url" to url),
        )
    }

    fun event(name: String, data: Map<String, Any?>? = null): Boolean =
        track(name, data)

    fun identify(id: String, properties: Map<String, Any?>? = null): Boolean {
        require(id.isNotEmpty()) { "Pulse: identify(id) needs an id" }
        synchronized(lock) { distinctId = id }
        return enqueue("identify", mapOf("id" to id, "data" to properties))
    }

    fun group(
        groupType: String,
        groupId: String,
        properties: Map<String, Any?>? = null,
    ): Boolean {
        require(groupType.isNotEmpty() && groupId.isNotEmpty()) {
            "Pulse: group(type, id) needs both values"
        }
        synchronized(lock) {
            groupContext = mapOf("groupType" to groupType, "groupId" to groupId)
        }
        return track("group-identify", properties)
    }

    fun revenue(
        amount: Double,
        currency: String = "USD",
        name: String = "revenue",
        data: Map<String, Any?>? = null,
    ): Boolean {
        require(amount.isFinite()) { "Pulse: revenue(amount) needs a finite number" }
        val merged = linkedMapOf<String, Any?>()
        data?.let { merged.putAll(it) }
        merged["revenue"] = amount
        merged["currency"] = currency
        return track(name, merged)
    }

    /**
     * Records one AI generation. Prompt and response text are not sent
     * unless the caller puts them in data on purpose.
     */
    fun aiGeneration(
        model: String? = null,
        provider: String? = null,
        promptTokens: Long? = null,
        completionTokens: Long? = null,
        latencyMs: Double? = null,
        cost: Double? = null,
        currency: String? = null,
        traceId: String? = null,
        data: Map<String, Any?>? = null,
    ): Boolean {
        val merged = linkedMapOf<String, Any?>()
        data?.let { merged.putAll(it) }
        merged["model"] = model
        merged["provider"] = provider
        merged["promptTokens"] = promptTokens
        merged["completionTokens"] = completionTokens
        if (promptTokens != null && completionTokens != null) {
            merged["totalTokens"] = promptTokens + completionTokens
        }
        merged["latencyMs"] = latencyMs
        merged["cost"] = cost
        merged["currency"] = currency
        merged["traceId"] = traceId
        merged.entries.removeIf { it.value == null }
        return track("ai-generation", merged)
    }

    @Suppress("UNCHECKED_CAST")
    fun fetchFlags(force: Boolean = false): List<Map<String, Any?>> {
        if (isOptedOut()) return emptyList()
        synchronized(lock) {
            val cached = flagCache
            if (!force && cached != null &&
                System.currentTimeMillis() - flagCacheAt < config.flagCacheTtlMs
            ) {
                return cached
            }
        }
        val encoded = URLEncoder.encode(config.websiteId, StandardCharsets.UTF_8)
        val body = request(
            "GET", "${baseUrl()}/api/pulse/experiments/config?websiteId=$encoded",
            null,
        )
        val parsed = Json.parse(body) as? Map<String, Any?>
        val experiments = (parsed?.get("experiments") as? List<*>)
            ?.filterIsInstance<Map<String, Any?>>() ?: emptyList()
        synchronized(lock) {
            flagCache = experiments
            flagCacheAt = System.currentTimeMillis()
        }
        return experiments
    }

    /** Assigned variant name for a flag or experiment key, or null. */
    @Suppress("UNCHECKED_CAST")
    fun evaluateFlag(key: String, visitorId: String? = null): String? {
        if (isOptedOut()) return null
        val found = try {
            fetchFlags().firstOrNull { it["key"] == key }
        } catch (error: Exception) {
            config.onError?.invoke(error, emptyList())
            null
        } ?: return null
        val variants = (found["variants"] as? List<*>)
            ?.filterIsInstance<Map<String, Any?>>()
        if (variants.isNullOrEmpty()) return null
        val visitor = visitorId ?: synchronized(lock) { distinctId ?: salt }
        val total = variants.sumOf { (it["weight"] as? Number)?.toDouble() ?: 0.0 }
        val chosen: String? = if (total <= 0.0) {
            variants[0]["name"] as? String
        } else {
            var roll = hashRatio("${config.websiteId}:$key:$visitor") * total
            var pick = variants.last()["name"] as? String
            for (variant in variants) {
                roll -= (variant["weight"] as? Number)?.toDouble() ?: 0.0
                if (roll <= 0.0) {
                    pick = variant["name"] as? String
                    break
                }
            }
            pick
        }
        if (config.recordExposure && chosen != null) {
            val fresh = synchronized(lock) { exposed.add("$key:$chosen") }
            if (fresh) {
                track(
                    "experiment-exposure",
                    mapOf("experiment" to key, "variant" to chosen),
                )
            }
        }
        return chosen
    }

    fun isFlagEnabled(key: String, visitorId: String? = null): Boolean =
        evaluateFlag(key, visitorId) in setOf("true", "on", "enabled", "treatment")

    private fun baseUrl(): String = config.baseUrl.trimEnd('/')

    private fun hostnameOf(url: String): String? = try {
        URI.create(url).host
    } catch (error: IllegalArgumentException) {
        null
    }

    private fun request(method: String, url: String, jsonBody: String?): String {
        var lastError: Exception = RuntimeException("Pulse: request failed")
        for (attempt in 0..config.maxRetries) {
            if (attempt > 0) {
                Thread.sleep(config.retryBaseMs * (1L shl (attempt - 1)))
            }
            var connection: HttpURLConnection? = null
            try {
                connection = URI.create(url).toURL()
                    .openConnection() as HttpURLConnection
                connection.requestMethod = method
                connection.connectTimeout = config.timeoutMs
                connection.readTimeout = config.timeoutMs
                connection.instanceFollowRedirects = false
                connection.setRequestProperty("content-type", "application/json")
                connection.setRequestProperty(
                    "user-agent", config.userAgent ?: "pulse-kotlin-sdk/$VERSION",
                )
                config.apiKey?.let { apiKey ->
                    connection.setRequestProperty("x-pulse-api-key", apiKey)
                    connection.setRequestProperty("authorization", "Bearer $apiKey")
                }
                if (jsonBody != null) {
                    connection.doOutput = true
                    OutputStreamWriter(connection.outputStream, StandardCharsets.UTF_8)
                        .use { it.write(jsonBody) }
                }
                val status = connection.responseCode
                val stream = if (status >= 400) connection.errorStream
                    else connection.inputStream
                val body = stream?.bufferedReader(StandardCharsets.UTF_8)
                    ?.readText() ?: ""
                if (status == 429 || status >= 500) {
                    lastError = RuntimeException("Pulse: request failed with $status")
                    continue
                }
                if (status >= 400) {
                    throw RuntimeException("Pulse: request failed with $status")
                }
                return body
            } catch (error: RuntimeException) {
                // 4xx other than 429 will not succeed on retry.
                val status = error.message?.takeLast(3)?.toIntOrNull()
                if (error.message?.startsWith("Pulse: request failed") == true &&
                    status != null && status in 400..499 && status != 429
                ) {
                    throw error
                }
                lastError = error
            } catch (error: Exception) {
                lastError = error
            } finally {
                connection?.disconnect()
            }
        }
        throw lastError
    }

    @Suppress("UNCHECKED_CAST")
    private fun sendBatch(items: List<Map<String, Any?>>): Int {
        if (items.size == 1) {
            val body = request("POST", "${baseUrl()}/api/send", Json.write(items[0]))
            val parsed = Json.parse(body) as? Map<String, Any?>
            (parsed?.get("cache") as? String)?.let { token ->
                synchronized(lock) { cache = token }
            }
            return 1
        }
        val body = request("POST", "${baseUrl()}/api/batch", Json.write(items))
        val parsed = Json.parse(body) as? List<*>
        parsed?.forEach { result ->
            ((result as? Map<String, Any?>)?.get("cache") as? String)?.let { token ->
                synchronized(lock) { cache = token }
            }
        }
        return items.size
    }

    /** Sends everything queued. Returns sent to dropped; never throws. */
    fun flush(): Pair<Int, Int> {
        var sent = 0
        var dropped = 0
        while (true) {
            val items: List<Map<String, Any?>>
            synchronized(lock) {
                if (optedOut || queue.isEmpty()) return sent to dropped
                val take = minOf(100, queue.size)
                items = queue.subList(0, take).toList()
                repeat(take) { queue.removeAt(0) }
            }
            try {
                sent += sendBatch(items)
            } catch (error: Exception) {
                dropped += items.size
                config.onError?.invoke(error, items)
            }
        }
    }

    fun shutdown(): Pair<Int, Int> {
        val result = flush()
        synchronized(lock) { closed = true }
        timer?.shutdownNow()
        return result
    }

    override fun close() {
        shutdown()
    }

    companion object {
        const val VERSION = "1.2.4"

        /** FNV-1a over UTF-8 bytes, mapped to [0, 1). Deterministic. */
        fun hashRatio(text: String): Double {
            var hash = 2166136261L
            for (byte in text.toByteArray(StandardCharsets.UTF_8)) {
                hash = hash xor (byte.toLong() and 0xFFL)
                hash = (hash * 16777619L) and 0xFFFFFFFFL
            }
            return hash / 4294967296.0
        }
    }
}
