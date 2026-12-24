"use client";
import { translate as pulseT } from "../../i18n";
import { SkeletonBlock, SkeletonRows, tabListKeyDown } from "@/components/pulse-shared";
import { formatDateTime } from "@/i18n";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Search } from "lucide-react";
import { DateRangePicker, Dialog } from "@pulse/ui";
import { api, formatNumber, sessionHref } from "@/lib/api";
import { filterQuery, rangeQuery } from "@/lib/filters";
import { BarSeries, FilterBar, Pagination, StatCells, useRangeFilters } from "@/components/AnalyticsControls";
import PropertyExplorer from "@/components/PropertyExplorer";
import SessionProfile from "@/components/SessionProfile";

type EventStats = {
  events: number; uniqueEvents: number; visitors: number; visits: number;
  byName: { name: string; events: number; visitors: number; lastSeen: string }[];
};
type ActivityRow = {
  id: string; createdAt: string; eventType: number; eventName: string | null;
  urlPath: string | null; referrerDomain: string | null; sessionId: string;
  country: string | null; city: string | null; browser: string | null; device: string | null;
  distinctId: string | null;
};

export function EventsView({ websiteId }: { websiteId: string }) {
  const { range, setRange, filters, setFilters, ready } = useRangeFilters();
  const [tab, setTab] = useState<"events" | "activity">("events");
  const [stats, setStats] = useState<EventStats | null>(null);
  const [series, setSeries] = useState<{ x: string; value: number }[]>([]);
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const [sortAsc, setSortAsc] = useState(false);
  const [activity, setActivity] = useState<{ data: ActivityRow[]; count: number }>({ data: [], count: 0 });
  const [page, setPage] = useState(1);
  const [profileSession, setProfileSession] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [activityLoading, setActivityLoading] = useState(true);
  const pageSize = 20;

  const query = `${rangeQuery(range)}${filterQuery(filters)}`;

  const load = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    try {
      const [statsData, seriesData] = await Promise.all([
        api<EventStats>(`/api/websites/${websiteId}/events/stats?${query}`),
        api<{ x: string; events: number }[]>(`/api/websites/${websiteId}/events/series?${query}`),
      ]);
      setStats(statsData);
      setSeries(seriesData.map((r) => ({ x: r.x, value: r.events })));
      setSelected((current) =>
        statsData.byName.some((row) => row.name === current) ? current : statsData.byName[0]?.name || "");
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load events"));
    } finally {
      setLoading(false);
    }
  }, [websiteId, query, ready]);

  const loadActivity = useCallback(async () => {
    if (!ready || tab !== "activity") return;
    setActivityLoading(true);
    try {
      const data = await api<{ data: ActivityRow[]; count: number }>(
        `/api/websites/${websiteId}/events?${query}&eventType=2&page=${page}&pageSize=${pageSize}` +
        `${search ? `&search=${encodeURIComponent(search)}` : ""}`,
      );
      setActivity(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load activity"));
    } finally {
      setActivityLoading(false);
    }
  }, [websiteId, query, ready, tab, page, search]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadActivity(); }, [loadActivity]);

  const rows = (stats?.byName || [])
    .filter((row) => row.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => (sortAsc ? a.events - b.events : b.events - a.events));

  return (
    <>
      <div className="page-header">
        <div>
          <h1> {pulseT("Events")} </h1>
          <p> {pulseT("Custom events sent by your site, with the properties they carry.")} </p>
        </div>
        <DateRangePicker value={range} onChange={setRange} />
      </div>

      <FilterBar websiteId={websiteId} filters={filters} onChange={setFilters} />
      {error && <p className="error-text" role="alert">{error}</p>}

      {loading && !stats && !error && (
        <section className="metrics-bar" style={{ "--stat-cols": 4 } as React.CSSProperties}
          aria-label={pulseT("Loading")}>
          {[0, 1, 2, 3].map((i) => (
            <div className="metric-cell" key={i}>
              <div className="skeleton" style={{ height: 14, width: "60%" }} />
              <div className="skeleton" style={{ height: 28, width: "45%", marginTop: 10 }} />
            </div>
          ))}
        </section>
      )}
      {stats && (
        <StatCells cells={[
          { label: pulseT("Visitors"), value: formatNumber(stats.visitors) },
          { label: pulseT("Visits"), value: formatNumber(stats.visits) },
          { label: pulseT("Events"), value: formatNumber(stats.events) },
          { label: pulseT("Unique events"), value: formatNumber(stats.uniqueEvents) },
        ]} />
      )}

      <section className="card" style={{ marginBottom: 16, padding: 24 }} aria-label={pulseT("Events chart")}>
        {loading && !series.length
          ? <SkeletonBlock height={220} />
          : <BarSeries data={series} label={pulseT("Events over time")} />}
      </section>

      <div className="tabs" role="tablist" aria-label={pulseT("Events views")} style={{ marginBottom: 16 }} onKeyDown={tabListKeyDown}>
        <button role="tab" aria-selected={tab === "events"} className={`tab ${tab === "events" ? "active" : ""}`}
          onClick={() => setTab("events")}> {pulseT("Event names")} </button>
        <button role="tab" aria-selected={tab === "activity"} className={`tab ${tab === "activity" ? "active" : ""}`}
          onClick={() => setTab("activity")}> {pulseT("Activity")} </button>
      </div>

      <div className="toolbar">
        <div className="grow" style={{ position: "relative" }}>
          <Search size={16} style={{ position: "absolute", left: 12, top: 11, color: "var(--muted)" }} />
          <input className="input" style={{ paddingLeft: 36 }} value={search}
            placeholder={tab === "events" ? pulseT("Search event names") : pulseT("Search events or pages")}
            aria-label={pulseT("Search events")}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        </div>
      </div>

      {tab === "events" ? (
        <>
          <section className="card" style={{ marginBottom: 16 }} aria-label={pulseT("Event names")}>
            {loading && !stats
              ? <SkeletonRows rows={5} />
              : !rows.length && !error
              ? <div className="empty"> {pulseT("No custom events in this range")} </div>
              : !rows.length
              ? null
              : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th> {pulseT("Event")} </th>
                        <th className="num">
                          <button className="sort-btn" onClick={() => setSortAsc(!sortAsc)}
                            aria-label={pulseT("Sort by event count")}>
                             {pulseT("Count")} {sortAsc ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
                          </button>
                        </th>
                        <th className="num"> {pulseT("Visitors")} </th>
                        <th> {pulseT("Last seen")} </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.name}
                          style={{ cursor: "pointer", background: selected === row.name ? "var(--sunken)" : undefined }}
                          onClick={() => setSelected(row.name)}>
                          <td><strong>{row.name}</strong></td>
                          <td className="num">{formatNumber(row.events)}</td>
                          <td className="num">{formatNumber(row.visitors)}</td>
                          <td className="muted">{formatDateTime(row.lastSeen)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
          </section>

          {selected && (
            <section className="card" aria-label={pulseT("Event properties")}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Properties of")} {selected}</h2>
              <PropertyExplorer websiteId={websiteId} scope="event" query={query} eventName={selected} />
            </section>
          )}
        </>
      ) : (
        <section className="card" aria-label={pulseT("Event activity")}>
          {activityLoading && !activity.data.length
            ? <SkeletonRows rows={5} />
            : !activity.data.length && !error
            ? <div className="empty"> {pulseT("No event activity in this range")} </div>
            : !activity.data.length
            ? null
            : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th> {pulseT("Event")} </th><th> {pulseT("Page")} </th><th> {pulseT("Visitor")} </th><th> {pulseT("Location")} </th><th> {pulseT("Device")} </th><th> {pulseT("Time")} </th></tr>
                  </thead>
                  <tbody>
                    {activity.data.map((row) => (
                      <tr key={row.id}>
                        <td><strong>{row.eventName}</strong></td>
                        <td>{row.urlPath || pulseT("Unknown")}</td>
                        <td>
                          <button className="btn quiet sm" onClick={() => setProfileSession(row.sessionId)}>
                            {row.distinctId || pulseT("Anonymous")}
                          </button>
                        </td>
                        <td className="muted">{[row.city, row.country].filter(Boolean).join(", ") || pulseT("Unknown")}</td>
                        <td className="muted">{[row.browser, row.device].filter(Boolean).join(", ") || pulseT("Unknown")}</td>
                        <td className="muted">{formatDateTime(row.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          <Pagination page={page} pageSize={pageSize} count={activity.count} onPage={setPage} />
        </section>
      )}

      {profileSession && (
        <Dialog title={pulseT("Visitor profile")} width={860} onClose={() => setProfileSession(null)}>
          <SessionProfile websiteId={websiteId} sessionId={profileSession}
            onDeleted={() => { setProfileSession(null); load(); loadActivity(); }} />
          <p className="small muted" style={{ marginTop: 16 }}>
            <Link prefetch={false} href={sessionHref(websiteId, profileSession)}>
               {pulseT("Open this profile as a full page")}
</Link>
          </p>
        </Dialog>
      )}
    </>
  );
}

