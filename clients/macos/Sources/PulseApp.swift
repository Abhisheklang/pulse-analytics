import SwiftUI
import AppKit
extension Color { static let pulseIndigo = Color(red: 79/255, green: 70/255, blue: 229/255) }
@main struct PulseAnalyticsApp: App {
    @StateObject private var vm = PulseViewModel()
    var body: some Scene {
        WindowGroup("Pulse Analytics", id: "main") {
            RootView(vm: vm).onAppear { vm.restoreSession() }
        }
        .defaultSize(width: 1120, height: 760)
        .commands {
            CommandGroup(after: .toolbar) {
                Button("Refresh") { Task { await vm.refreshAll() } }
                    .keyboardShortcut("r", modifiers: .command)
                Divider()
                Button("Sign Out") { vm.signOut() }.keyboardShortcut("q", modifiers: [.command, .shift])
            }
        }
        MenuBarExtra {
            MenuBarPopoverView(vm: vm)
        } label: {
            HStack(spacing: 4) {
                Image(systemName: "waveform.path.ecg")
                if vm.isAuthenticated { Text("\(vm.activeVisitors)").monospacedDigit() }
            }
        }
        .menuBarExtraStyle(.window)
    }
}
struct MenuBarPopoverView: View {
    @ObservedObject var vm: PulseViewModel
    @Environment(\.openWindow) private var openWindow
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 10) {
                Image(systemName: "waveform.path.ecg").foregroundStyle(Color.pulseIndigo)
                Text("Pulse Analytics").font(.headline)
                Spacer()
                if vm.isAuthenticated { Circle().fill(.green).frame(width: 8, height: 8) }
            }
            if vm.isAuthenticated {
                HStack(spacing: 8) {
                    Text("\(vm.activeVisitors)").font(.system(size: 30, weight: .bold)).monospacedDigit()
                    Text("active visitors").font(.subheadline).foregroundStyle(.secondary)
                }
                HStack(spacing: 16) {
                    VStack(alignment: .leading) {
                        Text(vm.stats.map { PulseFormat.compactInt(Int($0.pageviews.value)) } ?? "—").font(.headline).monospacedDigit()
                        Text("Pageviews").font(.caption).foregroundStyle(.secondary)
                    }
                    Divider()
                    VStack(alignment: .leading) {
                        Text(vm.stats.map { PulseFormat.compactInt(Int($0.visitors.value)) } ?? "—").font(.headline).monospacedDigit()
                        Text("Visitors").font(.caption).foregroundStyle(.secondary)
                    }
                }
                VStack(alignment: .leading, spacing: 6) {
                    Text("Top Pages").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                    if vm.topPages.isEmpty {
                        Text("No page data yet").font(.caption).foregroundStyle(.secondary)
                    } else {
                        ForEach(vm.topPages.prefix(3)) { row in
                            HStack { Text(row.x).lineLimit(1).truncationMode(.tail); Spacer(); Text(PulseFormat.compactInt(row.y)).monospacedDigit() }.font(.subheadline)
                        }
                    }
                }
            } else {
                Text("Sign in to view live metrics.").font(.subheadline).foregroundStyle(.secondary)
            }
            Button("Open Dashboard") { NSApp.activate(ignoringOtherApps: true); openWindow(id: "main") }
                .buttonStyle(.borderedProminent).tint(Color.pulseIndigo).frame(maxWidth: .infinity)
            Button("Refresh") { Task { await vm.refreshAll() } }
                .buttonStyle(.bordered).frame(maxWidth: .infinity).disabled(!vm.isAuthenticated || vm.isLoading)
        }
        .padding(16).frame(width: 320)
    }
}
