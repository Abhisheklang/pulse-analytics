package works.usual.pulse

import kotlin.math.roundToLong

import java.time.Instant
import java.time.LocalDateTime
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt

data class PulseUser(
    val id: String = "",
    val username: String = "",
    val role: String = "",
    val displayName: String = ""
)

data class LoginResponse(
    val token: String = "",
    val user: PulseUser = PulseUser()
)

data class Website(
    val id: String = "",
    val name: String = "",
    val domain: String = ""
)

data class MetricPair(
    val value: Double = 0.0,
    val prev: Double = 0.0
)

data class WebsiteStats(
    val pageviews: MetricPair = MetricPair(),
    val visitors: MetricPair = MetricPair(),
    val visits: MetricPair = MetricPair(),
    val bounces: MetricPair = MetricPair(),
    val totaltime: MetricPair = MetricPair()
)

data class TimeSeriesPoint(
    val x: String = "",
    val pageviews: Int = 0,
    val visitors: Int = 0
)

data class MetricRow(
    val x: String = "",
    val y: Int = 0
)

data class PulseEvent(
    val id: String = "",
    val createdAt: String = "",
    val eventType: String = "",
    val eventName: String = "",
    val urlPath: String = "",
    val pageTitle: String = "",
    val referrerDomain: String = "",
    val country: String = "",
    val browser: String = "",
    val os: String = "",
    val device: String = ""
)

data class RealtimeTotals(
    val pageviews: Int = 0,
    val visitors: Int = 0,
    val visits: Int = 0,
    val events: Int = 0
)

data class RealtimeData(
    val active: Int = 0,
    val totals: RealtimeTotals = RealtimeTotals(),
    val series: List<TimeSeriesPoint> = emptyList()
)

enum class TimePeriod(val apiValue: String, val label: String, val chartUnit: String) {
    H24("24h", "24h", "hour"),
    D7("7d", "7d", "day"),
    D30("30d", "30d", "day"),
    D90("90d", "90d", "day")
}

fun formatDuration(seconds: Double): String {
    if (!seconds.isFinite() || seconds <= 0.0) return "0s"
    val totalSeconds = seconds.roundToLong()
    return when {
        totalSeconds < 60L -> "${totalSeconds}s"
        totalSeconds < 3600L -> {
            val minutes = totalSeconds / 60L
            val secs = totalSeconds % 60L
            if (secs == 0L) "${minutes}m" else "${minutes}m ${secs}s"
        }
        else -> {
            val hours = totalSeconds / 3600L
            val minutes = (totalSeconds % 3600L) / 60L
            if (minutes == 0L) "${hours}h" else "${hours}h ${minutes}m"
        }
    }
}

fun deltaPercent(current: Double, prev: Double): Int? {
    if (prev == 0.0 || !prev.isFinite() || !current.isFinite()) return null
    return ((current - prev) / prev * 100.0).roundToInt()
}

fun shortTimeLabel(iso: String, hourly: Boolean): String {
    if (iso.isBlank()) return ""
    val fallback = iso.take(16).replace('T', ' ')
    val instant: Instant? = try {
        Instant.parse(iso)
    } catch (e: Exception) {
        null
    }
    val zoned: ZonedDateTime = try {
        when {
            instant != null -> instant.atZone(ZoneId.systemDefault())
            else -> {
                try {
                    OffsetDateTime.parse(iso).toZonedDateTime()
                } catch (e: Exception) {
                    try {
                        LocalDateTime.parse(iso).atZone(ZoneId.systemDefault())
                    } catch (e2: Exception) {
                        return fallback
                    }
                }
            }
        }
    } catch (e: Exception) {
        return fallback
    }
    return if (hourly) {
        zoned.format(DateTimeFormatter.ofPattern("HH:mm", Locale.US))
    } else {
        zoned.format(DateTimeFormatter.ofPattern("d MMM", Locale.US))
    }
}
