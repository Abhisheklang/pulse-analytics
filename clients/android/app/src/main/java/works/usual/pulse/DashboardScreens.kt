package works.usual.pulse
import android.net.Uri
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.*
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
@Composable private fun InfoChip(text: String) {
    val cs = MaterialTheme.colorScheme
    Surface(shape = RoundedCornerShape(16.dp), color = cs.surfaceVariant) {
        Text(text, Modifier.padding(horizontal = 10.dp, vertical = 6.dp), style = MaterialTheme.typography.labelSmall, color = cs.onSurfaceVariant)
    }
}
@Composable
fun LoginScreen(state: PulseAppState) {
    val cs = MaterialTheme.colorScheme
    var visible by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Box(Modifier.size(72.dp).clip(CircleShape).background(cs.primary), Alignment.Center) { Text("P", style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.ExtraBold, color = cs.onPrimary) }
            Text("Pulse Analytics", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
            Text("Sign in to your Pulse server", style = MaterialTheme.typography.bodyMedium, color = cs.onSurfaceVariant)
            ElevatedCard(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(20.dp), Arrangement.spacedBy(16.dp)) {
                    Text("Sign In", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                    OutlinedTextField(state.serverUrl, { state.serverUrl = it }, Modifier.fillMaxWidth(), label = { Text("Server URL") }, placeholder = { Text("https://analytics.example.com") }, leadingIcon = { Icon(Icons.Filled.Info, "Server") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next), singleLine = true)
                    OutlinedTextField(state.username, { state.username = it }, Modifier.fillMaxWidth(), label = { Text("Username") }, leadingIcon = { Icon(Icons.Filled.Person, "Username") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Text, imeAction = ImeAction.Next), singleLine = true)
                    OutlinedTextField(state.password, { state.password = it }, Modifier.fillMaxWidth(), label = { Text("Password") }, leadingIcon = { Icon(Icons.Filled.Lock, "Password") },
                        trailingIcon = { TextButton({ visible = !visible }) { Text(if (visible) "Hide" else "Show") } },
                        visualTransformation = if (visible) VisualTransformation.None else PasswordVisualTransformation(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done), singleLine = true)
                    state.errorMessage?.let { error ->
                        Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp), color = cs.errorContainer) {
                            Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Icon(Icons.Filled.Warning, "Error", tint = cs.onErrorContainer); Text(error, style = MaterialTheme.typography.bodyMedium, color = cs.onErrorContainer)
                            }
                        }
                    }
                    Button({ state.signIn() }, Modifier.fillMaxWidth().height(52.dp), enabled = !state.isLoading && state.serverUrl.isNotBlank() && state.username.isNotBlank() && state.password.isNotBlank()) {
                        if (state.isLoading) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = cs.onPrimary) else Text("Sign In", fontWeight = FontWeight.SemiBold)
                    }
                }
            }
            Text("Powered by Pulse Analytics · github.com/Abhisheklang/pulse-analytics", style = MaterialTheme.typography.bodySmall, color = cs.onSurfaceVariant, textAlign = TextAlign.Center)
        }
    }
}
@Composable
fun OverviewTab(state: PulseAppState) {
    val cs = MaterialTheme.colorScheme; val stats = state.stats
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), Arrangement.spacedBy(16.dp)) {
        Row(Modifier.horizontalScroll(rememberScrollState()), Arrangement.spacedBy(8.dp)) {
            TimePeriod.entries.forEach { p ->
                FilterChip(state.period == p, { state.selectPeriod(p) }, label = { Text(p.label) })
            }
        }
        Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp), color = cs.primaryContainer) {
            Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(Modifier.size(10.dp).clip(CircleShape).background(Color(0xFF10B981)))
                Column(Modifier.weight(1f)) { Text("Active Now", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, color = cs.onPrimaryContainer); Text("Visitors online right now", style = MaterialTheme.typography.bodySmall, color = cs.onPrimaryContainer) }
                Text(state.activeVisitors.toString(), style = MaterialTheme.typography.headlineSmall.copy(fontFeatureSettings = "tnum"), fontWeight = FontWeight.Bold, color = cs.onPrimaryContainer)
            }
        }
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                KpiCard("Visitors", stats?.visitors?.value?.toInt()?.toString() ?: "-", stats?.let { deltaPercent(it.visitors.value, it.visitors.prev) }, modifier = Modifier.weight(1f))
                KpiCard("Pageviews", stats?.pageviews?.value?.toInt()?.toString() ?: "-", stats?.let { deltaPercent(it.pageviews.value, it.pageviews.prev) }, modifier = Modifier.weight(1f))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                KpiCard("Visits", stats?.visits?.value?.toInt()?.toString() ?: "-", stats?.let { deltaPercent(it.visits.value, it.visits.prev) }, modifier = Modifier.weight(1f))
                KpiCard("Avg. Time", stats?.let { if (it.visits.value > 0) formatDuration(it.totaltime.value / it.visits.value) else "0s" } ?: "-", stats?.let { deltaPercent(it.totaltime.value, it.totaltime.prev) }, modifier = Modifier.weight(1f))
            }
            KpiCard("Bounces", stats?.bounces?.value?.toInt()?.toString() ?: "-", stats?.let { deltaPercent(it.bounces.value, it.bounces.prev) })
        }
        ElevatedCard(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), Arrangement.spacedBy(12.dp)) {
                Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) { Text("Traffic", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold); Text(state.period.label, style = MaterialTheme.typography.bodyMedium, color = cs.onSurfaceVariant) }
                TrafficLineChart(state.series, state.period == TimePeriod.H24, Modifier.fillMaxWidth())
            }
        }
        MetricBreakdownCard("Top Pages", state.topPages, "No page data yet")
        MetricBreakdownCard("Top Referrers", state.topReferrers, "No referrer data yet")
        MetricBreakdownCard("Top Countries", state.topCountries, "No country data yet")
        MetricBreakdownCard("Top Devices", state.topDevices, "No device data yet")
        MetricBreakdownCard("Top Browsers", state.topBrowsers, "No browser data yet")
    }
}
@Composable
fun RealtimeTab(state: PulseAppState) {
    val cs = MaterialTheme.colorScheme; val totals = state.realtime?.totals
    val series = state.realtime?.series?.takeIf { it.isNotEmpty() } ?: state.series
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), Arrangement.spacedBy(16.dp)) {
        ElevatedCard(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(20.dp), Arrangement.spacedBy(12.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Box(Modifier.size(12.dp).clip(CircleShape).background(Color(0xFF10B981)))
                    Column(Modifier.weight(1f)) { Text("Live", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold); Text("Realtime traffic", style = MaterialTheme.typography.bodyMedium, color = cs.onSurfaceVariant) }
                    if (state.isRefreshing) CircularProgressIndicator(Modifier.size(24.dp))
                }
                Text((state.realtime?.active ?: state.activeVisitors).toString(), style = MaterialTheme.typography.headlineLarge.copy(fontFeatureSettings = "tnum"), fontWeight = FontWeight.Bold)
                Text("Active visitors", style = MaterialTheme.typography.labelLarge, color = cs.onSurfaceVariant)
                state.lastUpdatedText?.let { Text("Last updated: $it", style = MaterialTheme.typography.bodySmall, color = cs.onSurfaceVariant) }
            }
        }
        ElevatedCard(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), Arrangement.spacedBy(12.dp)) {
                Text("Last 30 minutes", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                TrafficLineChart(series, true, Modifier.fillMaxWidth())
            }
        }
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                KpiCard("Pageviews", totals?.pageviews?.toString() ?: "0", null, modifier = Modifier.weight(1f))
                KpiCard("Visitors", totals?.visitors?.toString() ?: "0", null, modifier = Modifier.weight(1f))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                KpiCard("Visits", totals?.visits?.toString() ?: "0", null, modifier = Modifier.weight(1f))
                KpiCard("Events", totals?.events?.toString() ?: "0", null, modifier = Modifier.weight(1f))
            }
        }
        Text("Recent Activity", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        if (state.recentEvents.isEmpty()) Text("No recent events yet.", style = MaterialTheme.typography.bodyMedium, color = cs.onSurfaceVariant)
        else state.recentEvents.take(20).forEach { event ->
            ElevatedCard(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), Arrangement.spacedBy(6.dp)) {
                    Text(event.urlPath.ifBlank { event.eventName.ifBlank { event.pageTitle.ifBlank { "Event" } } }, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (event.pageTitle.isNotBlank()) Text(event.pageTitle, style = MaterialTheme.typography.bodyMedium, color = cs.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Row(Modifier.horizontalScroll(rememberScrollState()), Arrangement.spacedBy(8.dp)) {
                        event.country.takeIf { it.isNotBlank() }?.let { InfoChip(it) }
                        event.browser.takeIf { it.isNotBlank() }?.let { InfoChip(it) }
                        event.os.takeIf { it.isNotBlank() }?.let { InfoChip(it) }
                        event.device.takeIf { it.isNotBlank() }?.let { InfoChip(it) }
                    }
                    Text(event.createdAt, style = MaterialTheme.typography.bodySmall, color = cs.onSurfaceVariant)
                }
            }
        }
    }
}
@Composable private fun PulseEventCard(event: PulseEvent) {
    val cs = MaterialTheme.colorScheme
    val isPageview = event.eventType == "1" || event.eventType.equals("pageview", ignoreCase = true)
    val badge = event.eventName.takeIf { it.isNotBlank() } ?: if (isPageview) "Pageview" else if (event.eventType == "2") "Custom Event" else "Event ${event.eventType}"
    ElevatedCard(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                Surface(shape = RoundedCornerShape(8.dp), color = if (isPageview) cs.primaryContainer else cs.tertiaryContainer) {
                    Text(badge, Modifier.padding(horizontal = 8.dp, vertical = 4.dp), style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold, color = if (isPageview) cs.onPrimaryContainer else cs.onTertiaryContainer)
                }
                Text(shortTimeLabel(event.createdAt, true), style = MaterialTheme.typography.bodySmall, color = cs.onSurfaceVariant)
            }
            Text(event.urlPath.ifBlank { event.eventName.ifBlank { event.pageTitle.ifBlank { "Unknown event" } } }, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (event.pageTitle.isNotBlank() && event.urlPath.isNotBlank()) Text(event.pageTitle, style = MaterialTheme.typography.bodyMedium, color = cs.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Row(Modifier.horizontalScroll(rememberScrollState()), Arrangement.spacedBy(8.dp)) {
                event.referrerDomain.takeIf { it.isNotBlank() }?.let { InfoChip("From $it") }
                event.country.takeIf { it.isNotBlank() }?.let { InfoChip(it) }
                event.browser.takeIf { it.isNotBlank() }?.let { InfoChip(it) }
                event.os.takeIf { it.isNotBlank() }?.let { InfoChip(it) }
                event.device.takeIf { it.isNotBlank() }?.let { InfoChip(it) }
            }
            Text("Referrer: ${event.referrerDomain.ifBlank { "Direct" }}", style = MaterialTheme.typography.bodySmall, color = cs.onSurfaceVariant)
            Text(event.createdAt, style = MaterialTheme.typography.bodySmall, color = cs.onSurfaceVariant)
        }
    }
}
@Composable
fun EventsTab(state: PulseAppState) {
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (state.recentEvents.isEmpty()) item { Text("No events yet.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        else items(state.recentEvents, key = { it.id }) { PulseEventCard(it) }
    }
}
@Composable
fun WebTab(state: PulseAppState) {
    val cs = MaterialTheme.colorScheme
    var webView by remember { mutableStateOf<WebView?>(null) }
    val url = remember(state.serverUrl, state.selectedWebsiteId) {
        if (!state.serverUrl.isNullOrBlank() && !state.selectedWebsiteId.isNullOrBlank()) state.serverUrl.trimEnd('/') + "/websites/" + Uri.encode(state.selectedWebsiteId!!) else null
    }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
            Text("Web", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            IconButton({ webView?.reload() }, enabled = url != null) { Icon(Icons.Filled.Refresh, "Reload") }
        }
        if (url == null) {
            Box(Modifier.fillMaxSize(), Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Icon(Icons.Filled.Info, null, Modifier.size(48.dp), tint = cs.onSurfaceVariant)
                    Text("Select a website to view its Pulse dashboard.", Modifier.padding(24.dp), style = MaterialTheme.typography.bodyMedium, color = cs.onSurfaceVariant, textAlign = TextAlign.Center)
                }
            }
        } else {
            AndroidView(
                factory = { context -> WebView(context).apply { webView = this; settings.javaScriptEnabled = true; settings.domStorageEnabled = true; webViewClient = WebViewClient(); loadUrl(url) } },
                update = { view -> webView = view; if (view.url != url) view.loadUrl(url) },
                modifier = Modifier.fillMaxWidth().weight(1f)
            )
        }
    }
}
