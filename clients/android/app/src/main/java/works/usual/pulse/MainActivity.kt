package works.usual.pulse
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ExitToApp
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
private enum class PulseTab(val label: String, val icon: ImageVector) {
    Overview("Overview", Icons.Filled.Home), Realtime("Realtime", Icons.Filled.Refresh), Events("Events", Icons.AutoMirrored.Filled.List), Web("Web", Icons.Filled.Search)
}
@OptIn(ExperimentalMaterial3Api::class)
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            PulseTheme {
                val context = LocalContext.current
                val scope = rememberCoroutineScope()
                val secureStore = remember(context) { SecureStore(context) }
                val apiClient = remember { PulseApiClient() }
                val state = remember(secureStore, apiClient, scope) { PulseAppState(secureStore, apiClient, scope) }
                LaunchedEffect(Unit) { state.restore() }
                val lifecycle = (context as? ComponentActivity)?.lifecycle
                DisposableEffect(lifecycle) {
                    val observer = object : LifecycleEventObserver {
                        override fun onStateChanged(source: LifecycleOwner, event: Lifecycle.Event) {
                            when (event) {
                                Lifecycle.Event.ON_RESUME -> if (state.isAuthenticated) state.startRealtimePolling()
                                Lifecycle.Event.ON_PAUSE -> state.stopRealtimePolling()
                                else -> Unit
                            }
                        }
                    }
                    lifecycle?.addObserver(observer)
                    onDispose { lifecycle?.removeObserver(observer); state.stopRealtimePolling() }
                }
                var selectedTab by remember { mutableStateOf(PulseTab.Overview) }
                var expanded by remember { mutableStateOf(false) }
                Scaffold(
                    topBar = {
                        TopAppBar(
                            title = {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Box {
                                        TextButton({ if (state.websites.isNotEmpty()) expanded = true }) {
                                            Text(state.selectedWebsite?.name ?: "Pulse Analytics", maxLines = 1)
                                            if (state.websites.isNotEmpty()) Icon(Icons.Filled.ArrowDropDown, null)
                                        }
                                        DropdownMenu(expanded, { expanded = false }) {
                                            state.websites.forEach { website ->
                                                DropdownMenuItem(
                                                    text = { Text(website.name) },
                                                    onClick = { state.selectWebsite(website.id); expanded = false },
                                                    trailingIcon = if (state.selectedWebsiteId == website.id) ({ Icon(Icons.Filled.Check, "Selected") }) else null
                                                )
                                            }
                                        }
                                    }
                                }
                            },
                            actions = {
                                if (state.isAuthenticated) {
                                    IconButton({ state.refreshAll() }) { Icon(Icons.Filled.Refresh, "Refresh") }
                                    IconButton({ state.signOut() }) { Icon(Icons.AutoMirrored.Filled.ExitToApp, "Sign out") }
                                }
                            }
                        )
                    },
                    bottomBar = {
                        if (state.isAuthenticated) NavigationBar {
                            PulseTab.entries.forEach { tab ->
                                NavigationBarItem(selected = selectedTab == tab, onClick = { selectedTab = tab }, icon = { Icon(tab.icon, tab.label) }, label = { Text(tab.label) })
                            }
                        }
                    }
                ) { innerPadding ->
                    Box(Modifier.padding(innerPadding).fillMaxSize()) {
                        if (!state.isAuthenticated) LoginScreen(state)
                        else when (selectedTab) {
                            PulseTab.Overview -> OverviewTab(state)
                            PulseTab.Realtime -> RealtimeTab(state)
                            PulseTab.Events -> EventsTab(state)
                            PulseTab.Web -> WebTab(state)
                        }
                    }
                }
            }
        }
    }
}
