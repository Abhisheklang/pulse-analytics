import SwiftUI
import Charts
enum NavSection: String, CaseIterable, Identifiable {
    case overview, realtime, events, web
    var id: String { rawValue }
    var title: String { switch self { case .overview: "Overview"; case .realtime: "Realtime"; case .events: "Events"; case .web: "Web Dashboard" } }
    var systemImage: String { switch self { case .overview: "chart.pie"; case .realtime: "waveform.path.ecg"; case .events: "list.bullet"; case .web: "globe" } }
}
extension View {
    func cardStyle() -> some View {
        self.padding(16).background(Color(nsColor: .controlBackgroundColor)).clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Color.primary.opacity(0.08)))
            .shadow(color: .black.opacity(0.04), radius: 4, x: 0, y: 2)
    }
}
struct PulsingDot: View {
    @State private var animating = false
    var body: some View {
        Circle().fill(.green).frame(width: 8, height: 8).scaleEffect(animating ? 1.4 : 1).opacity(animating ? 0.5 : 1)
            .onAppear { withAnimation(.easeInOut(duration: 1.1).repeatForever(autoreverses: true)) { animating = true } }
    }
}
struct DeltaBadge: View {
    let delta: Int
    var body: some View {
        HStack(spacing: 2) { Image(systemName: delta >= 0 ? "arrow.up.right" : "arrow.down.right"); Text("\(delta >= 0 ? "+" : "")\(delta)%") }
            .font(.caption2.weight(.bold)).foregroundStyle(delta >= 0 ? .green : .red).padding(.horizontal, 6).padding(.vertical, 3)
            .background((delta >= 0 ? Color.green : Color.red).opacity(0.12)).clipShape(Capsule())
    }
}
struct KPICard: View {
    let title: String; let icon: String; let value: String; let subtitle: String
    var delta: Int? = nil; var accent: Color = .pulseIndigo; var live: Bool = false
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Image(systemName: icon).foregroundStyle(accent)
                Text(title).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                Spacer()
                if live { PulsingDot() }
                if let delta { DeltaBadge(delta: delta) }
            }
            Text(value).font(.title2.weight(.bold)).monospacedDigit()
            Text(subtitle).font(.caption).foregroundStyle(.secondary)
        }.cardStyle().frame(maxWidth: .infinity, alignment: .leading)
    }
}
struct MetricBreakdownCard: View {
    let title: String; let icon: String; let rows: [MetricRow]; var accent: Color = .pulseIndigo
    private var maxValue: Int { rows.map(\.y).max() ?? 1 }
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) { Image(systemName: icon).foregroundStyle(accent); Text(title).font(.headline) }
            if rows.isEmpty { Text("No data yet").font(.caption).foregroundStyle(.secondary).padding(.vertical, 12) }
            else {
                ForEach(rows.prefix(6)) { row in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack { Text(row.x).font(.subheadline).lineLimit(1).truncationMode(.tail); Spacer(); Text(PulseFormat.compactInt(row.y)).font(.subheadline.weight(.semibold)).monospacedDigit() }
                        ProgressView(value: maxValue > 0 ? Double(row.y) / Double(maxValue) : 0).progressViewStyle(.linear).tint(accent)
                    }
                }
            }
        }.cardStyle()
    }
}
private struct BreakdownItem: Identifiable { let id: String; let title: String; let icon: String; let rows: [MetricRow] }
struct RootView: View {
    @ObservedObject var vm: PulseViewModel
    var body: some View { vm.isAuthenticated ? AnyView(MainShellView(vm: vm)) : AnyView(LoginView(vm: vm)) }
}
struct MainShellView: View {
    @ObservedObject var vm: PulseViewModel
    @State private var selectedSection: NavSection = .overview
    var body: some View {
        NavigationSplitView { sidebar } detail: { detail }.navigationSplitViewStyle(.balanced)
    }
    private var sidebar: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                ZStack { RoundedRectangle(cornerRadius: 8, style: .continuous).fill(Color.pulseIndigo).frame(width: 32, height: 32); Image(systemName: "waveform.path.ecg").font(.caption).foregroundStyle(.white) }
                VStack(alignment: .leading, spacing: 1) { Text("Pulse Analytics").font(.headline); Text("Self-hosted analytics").font(.caption).foregroundStyle(.secondary) }
            }.padding(16)
            Text("WEBSITE").font(.caption.weight(.semibold)).foregroundStyle(.secondary).padding(.horizontal, 16).padding(.bottom, 6)
            if vm.websites.isEmpty {
                Text("No websites yet.").font(.caption).foregroundStyle(.secondary).padding(.horizontal, 16).padding(.bottom, 12)
            } else {
                Picker("Website", selection: $vm.selectedWebsiteId) {
                    ForEach(vm.websites) { website in Text(website.name).tag(website.id as String?) }
                }.pickerStyle(.menu).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.bottom, 12)
            }
            List(selection: $selectedSection) {
                ForEach(NavSection.allCases) { section in Label(section.title, systemImage: section.systemImage).tag(section) }
            }.listStyle(.sidebar).frame(maxHeight: .infinity)
            Divider()
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    Circle().fill(vm.isAuthenticated ? Color.green : Color.gray).frame(width: 8, height: 8)
                    Text(vm.selectedWebsite?.name ?? "No website selected").font(.caption).lineLimit(1)
                    Spacer()
                    if vm.isAuthenticated { Text("\(vm.activeVisitors)").font(.caption.weight(.semibold)).monospacedDigit() }
                }
                Button("Sign Out") { vm.signOut() }.buttonStyle(.bordered).frame(maxWidth: .infinity)
            }.padding(12)
        }
    }
    private var detail: some View {
        Group {
            switch selectedSection {
            case .overview: OverviewView(vm: vm)
            case .realtime: RealtimeView(vm: vm)
            case .events: EventsView(vm: vm)
            case .web: WebDashboardView(vm: vm)
            }
        }
        .navigationTitle(selectedSection.title)
        .toolbar {
            ToolbarItemGroup {
                Picker("Period", selection: $vm.period) { ForEach(TimePeriod.allCases) { period in Text(period.label).tag(period) } }.pickerStyle(.menu).help("Select time period")
                Button { Task { await vm.refreshAll() } } label: { if vm.isLoading { ProgressView().controlSize(.small) } else { Image(systemName: "arrow.clockwise") } }.help("Refresh")
                if let d = vm.lastUpdated { Text("Updated \(d.formatted(date: .omitted, time: .standard))").font(.caption).foregroundStyle(.secondary) }
                else { Text("Not refreshed yet").font(.caption).foregroundStyle(.secondary) }
            }
        }
    }
}
struct OverviewView: View {
    @ObservedObject var vm: PulseViewModel
    private func v(_ p: MetricPair?) -> String { guard let p else { return "—" }; return PulseFormat.compactInt(Int(p.value)) }
    private func d(_ p: MetricPair?) -> Int? { guard let p else { return nil }; return PulseFormat.deltaPercent(current: p.value, prev: p.prev) }
    private var breakdowns: [BreakdownItem] { [
        BreakdownItem(id: "pages", title: "Top Pages", icon: "doc.text", rows: vm.topPages),
        BreakdownItem(id: "referrers", title: "Top Referrers", icon: "link", rows: vm.topReferrers),
        BreakdownItem(id: "countries", title: "Top Countries", icon: "globe", rows: vm.topCountries),
        BreakdownItem(id: "devices", title: "Devices", icon: "laptopcomputer", rows: vm.topDevices),
        BreakdownItem(id: "browsers", title: "Top Browsers", icon: "safari", rows: vm.topBrowsers)
    ]}
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                if let website = vm.selectedWebsite {
                    Text(website.name).font(.largeTitle.weight(.bold))
                    Text(website.domain ?? website.id).font(.subheadline).foregroundStyle(.secondary)
                } else {
                    Text("Overview").font(.largeTitle.weight(.bold))
                    Text("Select a website to see its traffic.").font(.subheadline).foregroundStyle(.secondary)
                }
                HStack(spacing: 12) {
                    KPICard(title: "Active Now", icon: "waveform.path.ecg", value: "\(vm.activeVisitors)", subtitle: "Active visitors", accent: .green, live: true)
                    KPICard(title: "Visitors", icon: "person.2", value: v(vm.stats?.visitors), subtitle: "Unique visitors", delta: d(vm.stats?.visitors), accent: Color.pulseIndigo)
                    KPICard(title: "Pageviews", icon: "eye", value: v(vm.stats?.pageviews), subtitle: "Page views", delta: d(vm.stats?.pageviews), accent: .teal)
                    KPICard(title: "Visits", icon: "arrow.right.circle", value: v(vm.stats?.visits), subtitle: "Total visits", delta: d(vm.stats?.visits), accent: .orange)
                    KPICard(title: "Bounce Rate", icon: "arrow.uturn.left", value: String(format: "%.1f%%", vm.bounceRate), subtitle: "Avg \(PulseFormat.duration(seconds: vm.avgVisitDuration))", delta: d(vm.stats?.bounces), accent: .purple)
                }
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Text("Traffic Over Time").font(.headline); Spacer()
                        HStack(spacing: 12) {
                            HStack(spacing: 6) { Circle().fill(Color.pulseIndigo).frame(width: 8, height: 8); Text("Pageviews").font(.caption).foregroundStyle(.secondary) }
                            HStack(spacing: 6) { Circle().fill(.teal).frame(width: 8, height: 8); Text("Visitors").font(.caption).foregroundStyle(.secondary) }
                        }
                    }
                    if vm.series.isEmpty {
                        VStack(spacing: 8) { Image(systemName: "chart.line.flatline").font(.title).foregroundStyle(.secondary); Text("No traffic data yet.").foregroundStyle(.secondary) }.frame(maxWidth: .infinity).padding(.vertical, 48)
                    } else {
                        Chart(vm.series) { point in
                            AreaMark(x: .value("Time", point.x), y: .value("Pageviews", point.pageviews)).foregroundStyle(Color.pulseIndigo.opacity(0.18))
                            LineMark(x: .value("Time", point.x), y: .value("Pageviews", point.pageviews)).foregroundStyle(Color.pulseIndigo).lineStyle(StrokeStyle(lineWidth: 2))
                            LineMark(x: .value("Time", point.x), y: .value("Visitors", point.visitors)).foregroundStyle(.teal).lineStyle(StrokeStyle(lineWidth: 2))
                        }
                        .chartXAxis { AxisMarks(values: .automatic(desiredCount: 5)) { _ in AxisGridLine(); AxisValueLabel() } }
                        .chartYAxis { AxisMarks { _ in AxisGridLine(); AxisValueLabel() } }.frame(height: 260)
                    }
                }.cardStyle()
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
                    ForEach(breakdowns) { item in MetricBreakdownCard(title: item.title, icon: item.icon, rows: item.rows) }
                }
            }.padding(24).frame(maxWidth: .infinity, alignment: .leading)
        }.background(Color(nsColor: .windowBackgroundColor))
    }
}
struct RealtimeView: View {
    @ObservedObject var vm: PulseViewModel
    private func when(_ e: PulseEvent) -> String { if let d = e.parsedDate { return PulseFormat.relativeTime(d) }; return e.createdAt }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                HStack(spacing: 16) {
                    PulsingDot()
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Active visitors right now").font(.headline)
                        Text("\(vm.realtime?.active ?? vm.activeVisitors)").font(.system(size: 44, weight: .bold)).monospacedDigit()
                        Text("Live • tap Refresh Live for the latest snapshot").font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button { Task { await vm.refreshRealtime() } } label: { if vm.isLoading { ProgressView().controlSize(.small) } else { Image(systemName: "arrow.clockwise"); Text("Refresh Live") } }.buttonStyle(.borderedProminent).tint(Color.pulseIndigo)
                }.cardStyle()
                HStack(spacing: 12) {
                    KPICard(title: "Pageviews", icon: "eye", value: PulseFormat.compactInt(vm.realtime?.totals.pageviews ?? 0), subtitle: "Last 30 minutes", accent: Color.pulseIndigo)
                    KPICard(title: "Visitors", icon: "person.2", value: PulseFormat.compactInt(vm.realtime?.totals.visitors ?? 0), subtitle: "Last 30 minutes", accent: .teal)
                    KPICard(title: "Visits", icon: "arrow.right.circle", value: PulseFormat.compactInt(vm.realtime?.totals.visits ?? 0), subtitle: "Last 30 minutes", accent: .orange)
                    KPICard(title: "Events", icon: "bolt.fill", value: PulseFormat.compactInt(vm.realtime?.totals.events ?? 0), subtitle: "Last 30 minutes", accent: .purple)
                }
                VStack(alignment: .leading, spacing: 12) {
                    Text("Live Traffic — Last 30 Minutes").font(.headline)
                    if let series = vm.realtime?.series, !series.isEmpty {
                        Chart(series) { point in
                            BarMark(x: .value("Time", point.x), y: .value("Pageviews", point.pageviews)).foregroundStyle(Color.pulseIndigo.opacity(0.7))
                            LineMark(x: .value("Time", point.x), y: .value("Visitors", point.visitors)).foregroundStyle(.teal).lineStyle(StrokeStyle(lineWidth: 2))
                        }
                        .chartXAxis { AxisMarks(values: .automatic(desiredCount: 6)) { _ in AxisGridLine(); AxisValueLabel() } }
                        .chartYAxis { AxisMarks { _ in AxisGridLine(); AxisValueLabel() } }.frame(height: 220)
                    } else {
                        Text("Waiting for live data…").foregroundStyle(.secondary).frame(maxWidth: .infinity).padding(.vertical, 40)
                    }
                }.cardStyle()
                VStack(alignment: .leading, spacing: 12) {
                    Text("Latest Events").font(.headline)
                    if vm.recentEvents.isEmpty { Text("No events yet").foregroundStyle(.secondary) }
                    else {
                        ForEach(vm.recentEvents.prefix(8)) { event in
                            HStack(spacing: 10) {
                                Image(systemName: event.eventType == 0 ? "eye" : "bolt.fill").foregroundStyle(event.eventType == 0 ? Color.pulseIndigo : .orange)
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(event.urlPath ?? event.eventName ?? event.pageTitle ?? "—").font(.subheadline.weight(.semibold)).lineLimit(1)
                                    Text([event.country, event.browser, event.device].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
                                }
                                Spacer(); Text(when(event)).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }.cardStyle()
            }.padding(24).frame(maxWidth: .infinity, alignment: .leading)
        }.background(Color(nsColor: .windowBackgroundColor))
    }
}
struct EventsView: View {
    @ObservedObject var vm: PulseViewModel
    var body: some View {
        if vm.recentEvents.isEmpty {
            VStack(spacing: 12) { Image(systemName: "list.bullet.below.rectangle").font(.largeTitle).foregroundStyle(.secondary); Text("No events yet").font(.headline); Text("Events will appear here once visitors browse your site.").foregroundStyle(.secondary) }.frame(maxWidth: .infinity, maxHeight: .infinity)
        } else { List(vm.recentEvents) { EventRow(event: $0) } }
    }
}
struct EventRow: View {
    let event: PulseEvent
    private var isPageview: Bool { event.eventType == 0 }
    private var primary: String { event.urlPath ?? event.eventName ?? event.pageTitle ?? "—" }
    private var secondary: String { [event.pageTitle, event.referrerDomain].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ") }
    private var meta: String { [event.country, event.browser, event.os, event.device].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ") }
    private var when: String { if let d = event.parsedDate { return PulseFormat.relativeTime(d) }; return event.createdAt }
    var body: some View {
        HStack(spacing: 12) {
            ZStack { Circle().fill((isPageview ? Color.pulseIndigo : Color.orange).opacity(0.12)).frame(width: 36, height: 36); Image(systemName: isPageview ? "eye" : "bolt.fill").foregroundStyle(isPageview ? Color.pulseIndigo : .orange) }
            VStack(alignment: .leading, spacing: 2) {
                Text(primary).font(.subheadline.weight(.semibold)).lineLimit(1).truncationMode(.tail)
                if !secondary.isEmpty { Text(secondary).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
                if !meta.isEmpty { Text(meta).font(.caption2).foregroundStyle(.secondary).lineLimit(1) }
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 6) {
                Text(when).font(.caption).foregroundStyle(.secondary)
                Text(isPageview ? "Pageview" : "Custom").font(.caption2.weight(.bold)).padding(.horizontal, 6).padding(.vertical, 3).background((isPageview ? Color.pulseIndigo : Color.orange).opacity(0.12)).clipShape(Capsule())
            }
        }.padding(.vertical, 4)
    }
}
