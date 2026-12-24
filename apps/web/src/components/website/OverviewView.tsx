"use client";
import { translate as pulseT } from "../../i18n";
import { SkeletonBlock, SkeletonRows, tabListKeyDown } from "@/components/pulse-shared";
import { formatDateTime } from "@/i18n";
import Link from "next/link";
import {useCallback, useEffect, useState} from "react";
import { Radio } from "lucide-react";
import { Button, DateRangePicker, Dialog, MetricList } from "@pulse/ui";
import { api, formatDuration, formatNumber, shareBasePath, Website } from "@/lib/api";
import { filterQuery, rangeQuery } from "@/lib/filters";
import TrafficChart, { SeriesPoint } from "@/components/TrafficChart";
import { FilterBar, useRangeFilters, WeeklyHeat } from "@/components/AnalyticsControls";
import { Annotation, AnnotationsButton } from "@/components/Reports";
import { ShareButton } from "@/components/Shares";
import WorldMap from "@/components/WorldMap";
import { downtimeText } from "@/components/website/PulseOps";

type Stat = { value: number; prev: number };
type Stats = { pageviews: Stat; visitors: Stat; visits: Stat; bounces: Stat; totaltime: Stat };
type Metric = { x: string; y: number };

const PANELS: { key: string; title: string; tabs: { type: string; label: string }[] }[] = [
  { key: "pages", title: "Pages", tabs: [
    { type: "path", label: "Pages" }, { type: "entry", label: "Entry pages" },
    { type: "exit", label: "Exit pages" }, { type: "title", label: "Titles" },
  ] },
  { key: "sources", title: "Sources", tabs: [
    { type: "referrer", label: "Referrers" }, { type: "channel", label: "Channels" },
    { type: "utmSource", label: "Campaign source" }, { type: "utmCampaign", label: "Campaigns" },
  ] },
  { key: "location", title: "Location", tabs: [
    { type: "country", label: "Countries" }, { type: "region", label: "Regions" },
    { type: "city", label: "Cities" }, { type: "language", label: "Languages" },
  ] },
  { key: "environment", title: "Environment", tabs: [
    { type: "browser", label: "Browsers" }, { type: "os", label: "Systems" },
    { type: "device", label: "Devices" }, { type: "screen", label: "Screens" },
  ] },
];

// Breakdown types that map straight onto a filter field when a row is clicked.
const FILTERABLE = new Set([
  "path", "title", "referrer", "utmSource", "utmCampaign", "country", "region",
  "city", "language", "browser", "os", "device", "screen",
]);

type ExpandedMetric = {
  x: string; y: number; visitors: number; visits: number;
  bounceRate: number; totaltime: number; viewsPerVisit: number;
};

function Change({ stat, invert = false }: { stat: Stat; invert?: boolean }) {
  if (!stat.prev) return <span className="change muted"> {pulseT("No previous data")} </span>;
  const pct = Math.round(((stat.value - stat.prev) / stat.prev) * 100);
  const good = invert ? pct <= 0 : pct >= 0;
  return (
    <span className={`change ${good ? "up" : "down"}`}>
      {pct >= 0 ? "▲" : "▼"} {Math.abs(pct)} {pulseT("% vs previous")}
</span>
  );
}

export function OverviewView({ websiteId }: { websiteId: string }) {
  const [website, setWebsite] = useState<Website | null>(null);
  const { range, setRange, filters, setFilters, addFieldFilter, ready } = useRangeFilters();
  const [stats, setStats] = useState<Stats | null>(null);
  const [series, setSeries] = useState<SeriesPoint[]>([]);
  const [metrics, setMetrics] = useState<Record<string, Metric[]>>({});
  const [activeTabs, setActiveTabs] = useState<Record<string, string>>(
    Object.fromEntries(PANELS.map((p) => [p.key, p.tabs[0].type])),
  );
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(true);
  const [weekly, setWeekly] = useState<{ day: number; hour: number; pageviews: number; visitors: number }[]>([]);
  const [expanded, setExpanded] = useState<{ title: string; rows: ExpandedMetric[] } | null>(null);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [anomaly, setAnomaly] = useState<{ status: string; note: string } | null>(null);
  const [sideError, setSideError] = useState("");
  const [uptime, setUptime] = useState<{
    state: string; uptime24h: number | null; uptime30d: number | null;
    downtime24hMinutes: number; downtime30dMinutes: number;
    currentDownSince: string | null;
    monitor: { url: string } | null;
  } | null>(null);
  const [error, setError] = useState("");

  const query = `${rangeQuery(range)}${filterQuery(filters)}`;
  const load = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    try {
      const types = [...new Set(PANELS.flatMap((p) => p.tabs.map((t) => t.type)))];
      /* The site name lands on its own, ahead of the heavier stats. */
      api<Website>(`/api/websites/${websiteId}`).then(setWebsite).catch(() => undefined);
      const [statsData, seriesData, activeData, weeklyData, annotationData, ...metricData] = await Promise.all([
        api<Stats>(`/api/websites/${websiteId}/stats?${query}`),
        api<SeriesPoint[]>(`/api/websites/${websiteId}/pageviews?${query}`),
        api<{ visitors: number }>(`/api/websites/${websiteId}/active`),
        api<typeof weekly>(`/api/websites/${websiteId}/sessions/weekly?${query}`),
        api<Annotation[]>(`/api/websites/${websiteId}/annotations?${query}`),
        ...types.map((type) => api<Metric[]>(`/api/websites/${websiteId}/metrics?${query}&type=${type}&limit=8`)),
      ]);
      setStats(statsData);
      setSeries(seriesData);
      setActive(activeData.visitors);
      setWeekly(weeklyData);
      setAnnotations(annotationData);
      // The anomaly line is a side note: if it fails, the overview stands
      // and the failure is named instead of looking like no anomaly.
      api<{ status: string; note: string }>(`/api/pulse/websites/${websiteId}/anomaly`)
        .then(setAnomaly)
        .catch((err) => setSideError(
          `Anomaly check could not be loaded: ${err instanceof Error ? err.message : "the server did not answer"}`));
      // Down time on the dashboard. Share viewers do not get the monitor
      // details, so it is not requested for them at all.
      if (!shareBasePath()) {
        api<NonNullable<typeof uptime>>(`/api/pulse/websites/${websiteId}/uptime`)
          .then((result) => setUptime(result.monitor ? result : null))
          .catch((err) => setSideError(
            `Uptime strip could not be loaded: ${err instanceof Error ? err.message : "the server did not answer"}`));
      }
      setMetrics(Object.fromEntries(types.map((type, i) => [type, metricData[i]])));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load this website"));
    } finally {
      setLoading(false);
    }
  }, [websiteId, query, ready]);

  useEffect(() => { load(); }, [load]);

  const bounceRate = stats && stats.visits.value ? Math.round((stats.bounces.value / stats.visits.value) * 100) : 0;
  const prevBounce = stats && stats.visits.prev ? Math.round((stats.bounces.prev / stats.visits.prev) * 100) : 0;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            {website ? website.name : (
              <span className="skeleton" role="status" aria-label={pulseT("Loading")}
                style={{ display: "inline-block", width: 220, height: 30 }} />
            )}
            {website && (
              <span className="small" style={{ color: "var(--success-text)", fontWeight: 600 }}>
                <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 4, background: "#16a34a", marginRight: 6 }} />
                {active}  {pulseT("online")}
              </span>
            )}
          </h1>
          <p>{website ? website.domain : pulseT("Overview")}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <AnnotationsButton websiteId={websiteId} onChanged={load} />
          {website && !shareBasePath() && <ShareButton endpoint={`/api/websites/${websiteId}`} entityName={website.name} />}
          <DateRangePicker value={range} onChange={setRange} />
          <Link prefetch={false} className="btn outline" href={shareBasePath() ? `${shareBasePath()}/realtime` : `/websites/${websiteId}/realtime`}><Radio size={16} />  {pulseT("Realtime")} </Link>
        </div>
      </div>

      <FilterBar websiteId={websiteId} filters={filters} onChange={setFilters} />

      {sideError && <p className="error-text" role="alert">{sideError}</p>}
      {anomaly && (
        <p className="small" role="status" style={{
          margin: "0 0 16px", padding: "10px 14px",
          borderLeft: `3px solid ${anomaly.status === "spike" || anomaly.status === "drop" ? "var(--warn-text)" : "var(--border)"}`,
          background: "var(--sunken)", borderRadius: 8,
        }}>
          {pulseT(anomaly.note)}
        </p>
      )}

      {uptime && (
        <p className="small" role="status" style={{
          margin: "0 0 16px", padding: "10px 14px",
          borderLeft: `3px solid ${uptime.state === "down" ? "var(--danger-text)" : "var(--success-text)"}`,
          background: "var(--sunken)", borderRadius: 8,
          display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center",
        }}>
          <span>
            <strong>{uptime.state === "down" ? pulseT("Site is down") : pulseT("Site is up")}</strong>
            {uptime.currentDownSince
              ? pulseT(" since {0}", [formatDateTime(uptime.currentDownSince)]) : ""}
            {pulseT(" · {0} in the last 24 hours", [downtimeText(uptime.downtime24hMinutes)])}
            {pulseT(" · {0} in the last 30 days", [downtimeText(uptime.downtime30dMinutes)])}
            {uptime.uptime30d !== null ? pulseT(" · {0}% uptime over 30 days", [uptime.uptime30d]) : ""}
          </span>
          <Link prefetch={false} className="btn outline sm"
            href={`/websites/${websiteId}/uptime`}> {pulseT("Uptime")} </Link>
        </p>
      )}

      {error && (
        <div className="card empty">
          <p className="error-text">{error}</p>
          <Button variant="outline" onClick={load}> {pulseT("Try again")} </Button>
        </div>
      )}

      {loading && !stats && !error && (
        <section className="metrics-bar" aria-label={pulseT("Loading")}>
          {[0, 1, 2, 3, 4].map((i) => (
            <div className="metric-cell" key={i}>
              <div className="skeleton" style={{ height: 14, width: "60%" }} />
              <div className="skeleton" style={{ height: 28, width: "45%", marginTop: 10 }} />
            </div>
          ))}
        </section>
      )}
      {stats && (
        <section className="metrics-bar" aria-label={pulseT("Headline stats")}>
          <div className="metric-cell">
            <div className="eyebrow"> {pulseT("Visitors")} </div>
            <div className="stat-value">{formatNumber(stats.visitors.value)}</div>
            <Change stat={stats.visitors} />
          </div>
          <div className="metric-cell">
            <div className="eyebrow"> {pulseT("Pageviews")} </div>
            <div className="stat-value">{formatNumber(stats.pageviews.value)}</div>
            <Change stat={stats.pageviews} />
          </div>
          <div className="metric-cell">
            <div className="eyebrow"> {pulseT("Visits")} </div>
            <div className="stat-value">{formatNumber(stats.visits.value)}</div>
            <Change stat={stats.visits} />
          </div>
          <div className="metric-cell">
            <div className="eyebrow"> {pulseT("Bounce rate")} </div>
            <div className="stat-value">{bounceRate}%</div>
            <Change stat={{ value: bounceRate, prev: prevBounce }} invert />
          </div>
          <div className="metric-cell">
            <div className="eyebrow"> {pulseT("Visit duration")} </div>
            <div className="stat-value">{formatDuration(stats.totaltime.value)}</div>
            <Change stat={stats.totaltime} />
          </div>
        </section>
      )}

      <section className="card" style={{ marginBottom: 16, padding: 24 }} aria-label={pulseT("Traffic chart")}>
        {loading && !series.length
          ? <SkeletonBlock height={280} label={pulseT("Loading chart")} />
          : <TrafficChart data={series} annotations={annotations} />}
      </section>

      <div className="grid-2">
        {PANELS.map((panel) => (
          <section key={panel.key} className="card" aria-label={panel.title}>
            <div className="tabs" role="tablist" aria-label={panel.title} onKeyDown={tabListKeyDown}>
              {panel.tabs.map((tab) => (
                <button key={tab.type} role="tab" aria-selected={activeTabs[panel.key] === tab.type}
                  className={`tab ${activeTabs[panel.key] === tab.type ? "active" : ""}`}
                  onClick={() => setActiveTabs({ ...activeTabs, [panel.key]: tab.type })}>
                  {pulseT(tab.label)}
                </button>
              ))}
            </div>
            <div style={{ paddingTop: 16 }}>
              {loading && !Object.keys(metrics).length ? <SkeletonRows rows={5} /> : (<>
              {panel.key === "location" && activeTabs[panel.key] === "country" && (
                <WorldMap rows={metrics.country || []} />
              )}
              <MetricList
                rows={(metrics[activeTabs[panel.key]] || []).map((m) => ({ label: m.x === "(none)" ? "Direct / none" : m.x, value: m.y }))}
                onRowClick={FILTERABLE.has(activeTabs[panel.key])
                  ? (label) => addFieldFilter(activeTabs[panel.key], label)
                  : undefined} />
              <button className="btn quiet sm" style={{ marginTop: 8 }}
                onClick={async () => {
                  const type = activeTabs[panel.key];
                  const label = panel.tabs.find((t) => t.type === type)?.label || panel.title;
                  try {
                    const rows = await api<ExpandedMetric[]>(
                      `/api/websites/${websiteId}/metrics/expanded?${query}&type=${type}&limit=50`,
                    );
                    setExpanded({ title: label, rows });
                  } catch {
                    setError(pulseT("Could not load the full breakdown"));
                  }
                }}>
                 {pulseT("View full breakdown")}
</button>
              </>)}
            </div>
          </section>
        ))}
      </div>

      <section className="card" style={{ marginTop: 16 }} aria-label={pulseT("Weekly traffic pattern")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("When visitors come")} </h2>
        {loading && !weekly.length
          ? <SkeletonBlock height={180} />
          : <WeeklyHeat grid={weekly} />}
      </section>

      {expanded && (
        <Dialog title={expanded.title} width={760} onClose={() => setExpanded(null)}
          description={pulseT("Ranked for the selected range and filters.")}>
          {!expanded.rows.length
            ? <div className="empty"> {pulseT("No data for this range")} </div>
            : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th> {pulseT("Name")} </th><th className="num"> {pulseT("Pageviews")} </th><th className="num"> {pulseT("Visitors")} </th>
                      <th className="num"> {pulseT("Visits")} </th><th className="num"> {pulseT("Bounce rate")} </th>
                      <th className="num"> {pulseT("Visit duration")} </th><th className="num"> {pulseT("Views per visit")} </th>
                    </tr>
                  </thead>
                  <tbody>
                    {expanded.rows.map((row) => (
                      <tr key={row.x}>
                        <td>{row.x === "(none)" ? pulseT("Direct / none") : row.x}</td>
                        <td className="num">{formatNumber(row.y)}</td>
                        <td className="num">{formatNumber(row.visitors)}</td>
                        <td className="num">{formatNumber(row.visits)}</td>
                        <td className="num">{row.bounceRate}%</td>
                        <td className="num">{formatDuration(row.totaltime)}</td>
                        <td className="num">{row.viewsPerVisit}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
        </Dialog>
      )}
    </>
  );
}

