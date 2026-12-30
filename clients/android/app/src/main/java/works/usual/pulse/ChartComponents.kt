package works.usual.pulse
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
private fun buildSmoothPath(p: List<Offset>): Path {
    val path = Path(); if (p.isEmpty()) return path
    if (p.size == 1) { path.moveTo(p[0].x, p[0].y); return path }
    path.moveTo(p[0].x, p[0].y)
    for (i in 1 until p.size) {
        val a = p[i - 1]; val b = p[i]
        val m = Offset((a.x + b.x) / 2f, (a.y + b.y) / 2f)
        if (i == 1) path.lineTo(m.x, m.y) else path.quadraticTo(a.x, a.y, m.x, m.y)
    }
    path.lineTo(p.last().x, p.last().y); return path
}
@Composable
fun TrafficLineChart(points: List<TimeSeriesPoint>, hourly: Boolean, modifier: Modifier = Modifier) {
    val cs = MaterialTheme.colorScheme; val measurer = rememberTextMeasurer()
    Column(modifier.fillMaxWidth()) {
        if (points.isEmpty()) {
            Box(Modifier.fillMaxWidth().height(210.dp), Alignment.Center) {
                Text("No traffic data yet", style = MaterialTheme.typography.bodyMedium, color = cs.onSurfaceVariant)
            }
        } else {
            Row(Modifier.padding(bottom = 8.dp), Arrangement.spacedBy(16.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Box(Modifier.size(10.dp).clip(CircleShape).background(cs.primary)); Text("Pageviews", style = MaterialTheme.typography.labelSmall, color = cs.onSurfaceVariant)
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Box(Modifier.size(10.dp).clip(CircleShape).background(cs.tertiary)); Text("Visitors", style = MaterialTheme.typography.labelSmall, color = cs.onSurfaceVariant)
                }
            }
            Canvas(Modifier.fillMaxWidth().height(210.dp)) {
                val maxY = points.maxOf { maxOf(it.pageviews, it.visitors) }.coerceAtLeast(1).toFloat()
                val l = 48.dp.toPx(); val r = size.width - 12.dp.toPx(); val t = 22.dp.toPx(); val b = size.height - 6.dp.toPx()
                val style = TextStyle(fontSize = 11.sp, color = cs.onSurfaceVariant)
                fun x(i: Int) = if (points.size == 1) (l + r) / 2f else l + (r - l) * (i.toFloat() / (points.size - 1))
                fun y(v: Int) = b - (v.toFloat() / maxY) * (b - t)
                for (k in 0..4) {
                    val yy = t + (b - t) * (k / 4f)
                    drawLine(cs.outlineVariant.copy(alpha = .6f), Offset(l, yy), Offset(r, yy), strokeWidth = 1.dp.toPx())
                    val txt = (maxY * (1f - k / 4f)).toInt().toString()
                    val res = measurer.measure(txt, style)
                    drawText(measurer, txt, Offset(l - res.size.width - 8.dp.toPx(), yy - res.size.height / 2f), style)
                }
                val pv = points.mapIndexed { i, p -> Offset(x(i), y(p.pageviews)) }
                val vi = points.mapIndexed { i, p -> Offset(x(i), y(p.visitors)) }
                val pvPath = buildSmoothPath(pv)
                drawPath(Path().apply { addPath(pvPath, Offset.Zero); lineTo(pv.last().x, b); lineTo(pv.first().x, b); close() },
                    Brush.verticalGradient(listOf(cs.primary.copy(alpha = .35f), cs.primary.copy(alpha = 0f)), t, b))
                val stroke = Stroke(2.5.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round)
                drawPath(buildSmoothPath(vi), cs.tertiary, style = stroke); drawPath(pvPath, cs.primary, style = stroke)
                drawCircle(cs.primary, 3.5.dp.toPx(), pv.last()); drawCircle(cs.tertiary, 3.5.dp.toPx(), vi.last())
            }
            Row(Modifier.fillMaxWidth().padding(top = 8.dp), if (points.size == 1) Arrangement.Center else Arrangement.SpaceBetween) {
                Text(shortTimeLabel(points.first().x, hourly), style = MaterialTheme.typography.labelSmall, color = cs.onSurfaceVariant)
                if (points.size > 2) Text(shortTimeLabel(points[points.size / 2].x, hourly), style = MaterialTheme.typography.labelSmall, color = cs.onSurfaceVariant)
                if (points.size > 1) Text(shortTimeLabel(points.last().x, hourly), style = MaterialTheme.typography.labelSmall, color = cs.onSurfaceVariant)
            }
        }
    }
}
@Composable
fun MetricBreakdownCard(title: String, rows: List<MetricRow>, emptyText: String, modifier: Modifier = Modifier) {
    val cs = MaterialTheme.colorScheme; val max = rows.maxOfOrNull { it.y }?.coerceAtLeast(1) ?: 1
    ElevatedCard(modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), Arrangement.spacedBy(12.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            if (rows.isEmpty()) Text(emptyText, style = MaterialTheme.typography.bodyMedium, color = cs.onSurfaceVariant)
            else rows.forEach { row ->
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                        Text(row.x, Modifier.weight(1f).padding(end = 12.dp), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(row.y.toString(), style = MaterialTheme.typography.bodyMedium.copy(fontFeatureSettings = "tnum"), fontWeight = FontWeight.Bold)
                    }
                    Box(Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp)).background(cs.surfaceVariant)) {
                        Box(Modifier.fillMaxWidth((row.y.toFloat() / max).coerceIn(0f, 1f)).height(8.dp).clip(RoundedCornerShape(4.dp)).background(cs.primary))
                    }
                }
            }
        }
    }
}
@Composable
fun KpiCard(label: String, value: String, delta: Int?, accentLive: Boolean = false, modifier: Modifier = Modifier) {
    val cs = MaterialTheme.colorScheme
    ElevatedCard(modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (accentLive) Box(Modifier.size(8.dp).clip(CircleShape).background(Color(0xFF10B981)))
                Text(label, style = MaterialTheme.typography.labelMedium, color = cs.onSurfaceVariant)
                if (accentLive) Text("LIVE", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold, color = cs.tertiary)
            }
            Text(value, style = MaterialTheme.typography.headlineMedium.copy(fontFeatureSettings = "tnum"), fontWeight = FontWeight.Bold)
            if (delta != null) {
                val positive = delta >= 0
                Surface(shape = RoundedCornerShape(16.dp), color = if (positive) cs.tertiaryContainer else cs.errorContainer) {
                    Row(Modifier.padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        Icon(if (positive) Icons.Filled.Check else Icons.Filled.Warning, null, Modifier.size(14.dp), tint = if (positive) cs.onTertiaryContainer else cs.onErrorContainer)
                        Text(if (positive) "+$delta%" else "$delta%", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold, color = if (positive) cs.onTertiaryContainer else cs.onErrorContainer)
                    }
                }
            }
        }
    }
}
