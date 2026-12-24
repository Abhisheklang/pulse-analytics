"use client";
import { translate as pulseT, translateOptions as pulseOptions } from "../../i18n";
import { formatDateTime } from "@/i18n";
import { useRouter } from "next/navigation";
import {useCallback, useEffect, useState} from "react";
import { ArrowDown, ArrowUp, Search } from "lucide-react";
import { CustomSelect, DateRangePicker } from "@pulse/ui";
import { api, formatDuration, formatNumber, sessionHref } from "@/lib/api";
import { filterQuery, rangeQuery } from "@/lib/filters";
import {
  FilterBar, Pagination, StatCells, useRangeFilters, WeeklyHeat,
} from "@/components/AnalyticsControls";
import PropertyExplorer from "@/components/PropertyExplorer";

type SessionStats = {
  visitors: number; visits: number; views: number; events: number;
  identified: number; bounceRate: number; totaltime: number;
};
type SessionRow = {
  id: string; distinctId: string | null; country: string | null; region: string | null;
  city: string | null; browser: string | null; os: string | null; device: string | null;
  firstSeen: string; lastSeen: string; visits: number; views: number; events: number;
};

const SORT_OPTIONS = [
  { value: "lastSeen", label: "Last seen" },
  { value: "firstSeen", label: "First seen" },
  { value: "visits", label: "Visits" },
  { value: "views", label: "Pageviews" },
  { value: "events", label: "Events" },
];

export function SessionsView({ websiteId }: { websiteId: string }) {
  const { range, setRange, filters, setFilters, ready } = useRangeFilters();
  const [stats, setStats] = useState<SessionStats | null>(null);
  const [rows, setRows] = useState<{ data: SessionRow[]; count: number }>({ data: [], count: 0 });
  const [weekly, setWeekly] = useState<{ day: number; hour: number; pageviews: number; visitors: number }[]>([]);
  const [search, setSearch] = useState("");
  const [orderBy, setOrderBy] = useState("lastSeen");
  const [sortDesc, setSortDesc] = useState(true);
  const [page, setPage] = useState(1);
  const router = useRouter();
  const [error, setError] = useState("");
  const pageSize = 20;

  const query = `${rangeQuery(range)}${filterQuery(filters)}`;

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      const [statsData, listData, weeklyData] = await Promise.all([
        api<SessionStats>(`/api/websites/${websiteId}/sessions/stats?${query}`),
        api<{ data: SessionRow[]; count: number }>(
          `/api/websites/${websiteId}/sessions?${query}&page=${page}&pageSize=${pageSize}` +
          `&orderBy=${orderBy}&sortDescending=${sortDesc}` +
          `${search ? `&search=${encodeURIComponent(search)}` : ""}`,
        ),
        api<typeof weekly>(`/api/websites/${websiteId}/sessions/weekly?${query}`),
      ]);
      setStats(statsData);
      setRows(listData);
      setWeekly(weeklyData);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load sessions"));
    }
  }, [websiteId, query, ready, page, orderBy, sortDesc, search]);

  useEffect(() => { load(); }, [load]);

  return (
    <>
      <div className="page-header">
        <div>
          <h1> {pulseT("Sessions")} </h1>
          <p> {pulseT("Visitors seen in this range. Open one to see their full activity.")} </p>
        </div>
        <DateRangePicker value={range} onChange={setRange} />
      </div>

      <FilterBar websiteId={websiteId} filters={filters} onChange={setFilters} />
      {error && <p className="error-text" role="alert">{error}</p>}

      {stats && (
        <StatCells cells={[
          { label: pulseT("Visitors"), value: formatNumber(stats.visitors), hint: pulseT("{0} identified", [formatNumber(stats.identified)]) },
          { label: pulseT("Visits"), value: formatNumber(stats.visits) },
          { label: pulseT("Pageviews"), value: formatNumber(stats.views) },
          { label: pulseT("Bounce rate"), value: `${stats.bounceRate}%` },
          { label: pulseT("Visit duration"), value: formatDuration(stats.totaltime) },
        ]} />
      )}

      <section className="card" style={{ marginBottom: 16 }} aria-label={pulseT("Weekly traffic pattern")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("When visitors come")} </h2>
        <WeeklyHeat grid={weekly} />
      </section>

      <div className="toolbar">
        <div className="grow" style={{ position: "relative" }}>
          <Search size={16} style={{ position: "absolute", left: 12, top: 11, color: "var(--muted)" }} />
          <input className="input" style={{ paddingLeft: 36 }} value={search}
            placeholder={pulseT("Search by distinct ID, country, city or browser")} aria-label={pulseT("Search visitors")}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        </div>
        <CustomSelect label={pulseT("Sort visitors by")} value={orderBy} options={pulseOptions(SORT_OPTIONS)}
          onChange={(v) => { setOrderBy(v); setPage(1); }} />
        <button className="btn outline sm" onClick={() => setSortDesc(!sortDesc)}
          aria-label={sortDesc ? "Sort ascending" : "Sort descending"}>
          {sortDesc ? <ArrowDown size={16} /> : <ArrowUp size={16} />}
          {sortDesc ? pulseT("Highest first") : pulseT("Lowest first")}
        </button>
      </div>

      <section className="card" style={{ marginBottom: 16 }} aria-label={pulseT("Visitors")}>
        {!rows.data.length
          ? <div className="empty"> {pulseT("No visitors in this range")} </div>
          : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th> {pulseT("Visitor")} </th><th> {pulseT("Location")} </th><th> {pulseT("Browser and device")} </th>
                    <th className="num"> {pulseT("Visits")} </th><th className="num"> {pulseT("Views")} </th><th className="num"> {pulseT("Events")} </th>
                    <th> {pulseT("Last seen")} </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.data.map((row) => (
                    <tr key={row.id} style={{ cursor: "pointer" }} onClick={() => router.push(sessionHref(websiteId, row.id))}>
                      <td><strong>{row.distinctId || pulseT("Anonymous")}</strong></td>
                      <td className="muted">{[row.city, row.country].filter(Boolean).join(", ") || pulseT("Unknown")}</td>
                      <td className="muted">{[row.browser, row.os, row.device].filter(Boolean).join(", ") || pulseT("Unknown")}</td>
                      <td className="num">{formatNumber(row.visits)}</td>
                      <td className="num">{formatNumber(row.views)}</td>
                      <td className="num">{formatNumber(row.events)}</td>
                      <td className="muted">{formatDateTime(row.lastSeen)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        <Pagination page={page} pageSize={pageSize} count={rows.count} onPage={setPage} />
      </section>

      <section className="card" aria-label={pulseT("Session properties")}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Session properties")} </h2>
        <p className="muted small" style={{ marginTop: 0 }}>
           {pulseT("Properties your site sends when it identifies a visitor.")}
</p>
        <PropertyExplorer websiteId={websiteId} scope="session" query={query} />
      </section>

    </>
  );
}

