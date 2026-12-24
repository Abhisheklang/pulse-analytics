"use client";
import { translate as pulseT } from "../../i18n";
import { tabListKeyDown } from "@/components/pulse-shared";
import { formatTime } from "@/i18n";
import {useCallback, useEffect, useState} from "react";
import Link from "next/link";
import { Pause, Play, Search } from "lucide-react";
import { Button, MetricList } from "@pulse/ui";
import { api, formatNumber, sessionHref } from "@/lib/api";
import TrafficChart, { SeriesPoint } from "@/components/TrafficChart";
import WorldMap from "@/components/WorldMap";

type Realtime = {
  active: number;
  totals: { pageviews: number; visitors: number; visits: number; events: number };
  series: SeriesPoint[];
  pages: { x: string; y: number }[];
  referrers: { x: string; y: number }[];
  countries: { x: string; y: number }[];
  browsers: { x: string; y: number }[];
  devices: { x: string; y: number }[];
  systems: { x: string; y: number }[];
  eventNames: { x: string; y: number }[];
  events: {
    id: string; createdAt: string; eventType: number; eventName: string | null;
    urlPath: string | null; referrerDomain: string | null; country: string | null;
    city: string | null; browser: string | null; os: string | null; device: string | null;
    sessionId: string; distinctId: string | null;
  }[];
};

export function RealtimeView({ websiteId }: { websiteId: string }) {
  const [data, setData] = useState<Realtime | null>(null);
  const [error, setError] = useState("");
  const [paused, setPaused] = useState(false);
  const [tab, setTab] = useState("all");
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await api<Realtime>(`/api/realtime/${websiteId}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load realtime data"));
    }
  }, [websiteId]);

  useEffect(() => {
    load();
    if (paused) return;
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, [load, paused]);

  const visibleEvents = (data?.events || []).filter((event) => {
    if (tab === "pageviews" && event.eventType !== 1) return false;
    if (tab === "events" && event.eventType !== 2) return false;
    if (!search) return true;
    const haystack = [event.eventName, event.urlPath, event.referrerDomain, event.country,
      event.city, event.browser, event.device, event.distinctId]
      .filter(Boolean).join(" ").toLowerCase();
    return haystack.includes(search.toLowerCase());
  });

  return (
    <>
      <div className="page-header">
        <div>
          <h1> {pulseT("Realtime")} </h1>
          <p> {pulseT("Activity from the last 30 minutes.")} {paused ? pulseT(" Refresh is paused.") : pulseT(" This page refreshes every 10 seconds.")}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setPaused(!paused)}>
          {paused ? <Play size={16} /> : <Pause size={16} />} {paused ? pulseT("Resume") : pulseT("Pause")}
        </Button>
        {data && (
          <span className="small" style={{ color: "var(--success-text)", fontWeight: 600 }}>
            <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 4, background: "#16a34a", marginRight: 6 }} />
            {data.active}  {pulseT("online now")}
</span>
        )}
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      {!data && !error && <div className="card empty"> {pulseT("Loading realtime data")} </div>}
      {data && (
        <>
          <section className="metrics-bar" style={{ "--stat-cols": 4 } as React.CSSProperties} aria-label={pulseT("Realtime stats")}>
            <div className="metric-cell"><div className="eyebrow"> {pulseT("Visitors")} </div><div className="stat-value">{formatNumber(data.totals.visitors)}</div></div>
            <div className="metric-cell"><div className="eyebrow"> {pulseT("Pageviews")} </div><div className="stat-value">{formatNumber(data.totals.pageviews)}</div></div>
            <div className="metric-cell"><div className="eyebrow"> {pulseT("Visits")} </div><div className="stat-value">{formatNumber(data.totals.visits)}</div></div>
            <div className="metric-cell"><div className="eyebrow"> {pulseT("Events")} </div><div className="stat-value">{formatNumber(data.totals.events)}</div></div>
          </section>
          <section className="card" style={{ marginBottom: 16, padding: 24 }}>
            <TrafficChart data={data.series} height={220} />
          </section>
          <div className="grid-3" style={{ marginBottom: 16 }}>
            <section className="card"><h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Pages")} </h2>
              <MetricList rows={data.pages.map((r) => ({ label: r.x, value: r.y }))} /></section>
            <section className="card"><h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Referrers")} </h2>
              <MetricList rows={data.referrers.map((r) => ({ label: r.x, value: r.y }))} /></section>
            <section className="card"><h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Countries")} </h2>
              <WorldMap rows={data.countries} />
              <MetricList rows={data.countries.map((r) => ({ label: r.x, value: r.y }))} /></section>
          </div>
          <div className="grid-3" style={{ marginBottom: 16 }}>
            <section className="card"><h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Events")} </h2>
              <MetricList rows={data.eventNames.map((r) => ({ label: r.x, value: r.y }))}
                emptyText={pulseT("No custom events in the last 30 minutes")} /></section>
            <section className="card"><h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Browsers")} </h2>
              <MetricList rows={data.browsers.map((r) => ({ label: r.x, value: r.y }))} /></section>
            <section className="card"><h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Devices")} </h2>
              <MetricList rows={data.devices.map((r) => ({ label: r.x, value: r.y }))} />
              <h3 style={{ fontSize: 14 }}> {pulseT("Systems")} </h3>
              <MetricList rows={data.systems.map((r) => ({ label: r.x, value: r.y }))} /></section>
          </div>
          <section className="card" aria-label={pulseT("Recent activity")}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Recent activity")} </h2>
            <div className="toolbar">
              <div className="tabs" role="tablist" aria-label={pulseT("Activity type")} style={{ borderBottom: 0 }} onKeyDown={tabListKeyDown}>
                {[["all", "All"], ["pageviews", "Pageviews"], ["events", "Events"]].map(([value, label]) => (
                  <button key={value} role="tab" aria-selected={tab === value}
                    className={`tab ${tab === value ? "active" : ""}`} onClick={() => setTab(value)}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="grow" style={{ position: "relative" }}>
                <Search size={16} style={{ position: "absolute", left: 12, top: 11, color: "var(--muted)" }} />
                <input className="input" style={{ paddingLeft: 36 }} value={search}
                  placeholder={pulseT("Search activity")} aria-label={pulseT("Search activity")}
                  onChange={(e) => setSearch(e.target.value)} />
              </div>
            </div>
            {!visibleEvents.length ? <div className="empty"> {pulseT("No activity matches in the last 30 minutes")} </div> : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 560 }}>
                  <thead><tr style={{ textAlign: "left", fontSize: 13 }}>
                    <th style={{ padding: "8px 10px", borderBottom: "2px solid var(--border)" }}> {pulseT("Time")} </th>
                    <th style={{ padding: "8px 10px", borderBottom: "2px solid var(--border)" }}> {pulseT("Page or event")} </th>
                    <th style={{ padding: "8px 10px", borderBottom: "2px solid var(--border)" }}> {pulseT("Referrer")} </th>
                    <th style={{ padding: "8px 10px", borderBottom: "2px solid var(--border)" }}> {pulseT("Visitor")} </th>
                  </tr></thead>
                  <tbody>
                    {visibleEvents.map((event) => (
                      <tr key={event.id}>
                        <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--border)" }} className="muted">
                          {formatTime(event.createdAt)}
                        </td>
                        <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--border)" }}>
                          {event.eventType === 2 ? event.eventName : event.urlPath}
                        </td>
                        <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--border)" }} className="muted">
                          {event.referrerDomain || pulseT("Direct")}
                        </td>
                        <td style={{ padding: "8px 10px", borderBottom: "1px solid var(--border)" }} className="muted">
                          <Link prefetch={false} href={sessionHref(websiteId, event.sessionId)}>
                            {event.distinctId || pulseT("Anonymous")}
                          </Link>
                          {" · "}{[event.city, event.country, event.browser, event.device].filter(Boolean).join(", ")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}

