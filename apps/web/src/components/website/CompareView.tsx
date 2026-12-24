"use client";
import { translate as pulseT, getStoredLocale } from "../../i18n";
import {useCallback, useEffect, useState} from "react";
import { CustomSelect, DateRangePicker } from "@pulse/ui";
import { api, formatDuration, formatNumber } from "@/lib/api";
import { filterQuery, rangeQuery } from "@/lib/filters";
import { FilterBar, useRangeFilters } from "@/components/AnalyticsControls";

type Stat = { value: number; prev: number };
type Stats = { pageviews: Stat; visitors: Stat; visits: Stat; bounces: Stat; totaltime: Stat };
type Metric = { x: string; y: number };
type Point = { x: string; pageviews: number; visitors: number };

const DIMENSIONS = [
  { type: "path", title: "Pages" },
  { type: "referrer", title: "Referrers" },
  { type: "country", title: "Countries" },
  { type: "browser", title: "Browsers" },
  { type: "device", title: "Devices" },
  { type: "channel", title: "Channels" },
];

function Change({ value, prev, invert = false }: { value: number; prev: number; invert?: boolean }) {
  if (!prev) return <span className="muted small"> {pulseT("No comparison data")} </span>;
  const pct = Math.round(((value - prev) / prev) * 100);
  const good = invert ? pct <= 0 : pct >= 0;
  return (
    <span className={`change ${good ? "up" : "down"}`}>
      {pct >= 0 ? "▲" : "▼"} {Math.abs(pct)}%
    </span>
  );
}

function CompareChart({ current, previous }: { current: Point[]; previous: Point[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!current.length) return <div className="empty"> {pulseT("No data for this range")} </div>;
  const width = 900; const height = 260;
  const padLeft = 44; const padBottom = 28; const padTop = 12;
  const innerW = width - padLeft - 12;
  const innerH = height - padBottom - padTop;
  const max = Math.max(...current.map((p) => p.pageviews), ...previous.map((p) => p.pageviews), 1);
  const step = innerW / current.length;
  const barW = Math.max(2, step * 0.62);
  const labelEvery = Math.max(1, Math.ceil(current.length / 8));
  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "auto", display: "block" }}
        role="img" aria-label={pulseT("Pageviews, current period against comparison period")}>
        {[0, 0.5, 1].map((f) => {
          const y = padTop + innerH - f * innerH;
          return (
            <g key={f}>
              <line x1={padLeft} x2={width - 12} y1={y} y2={y} stroke="#d9d9d9" />
              <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize="12" fill="var(--muted)">
                {Math.round(max * f).toLocaleString()}
              </text>
            </g>
          );
        })}
        {current.map((point, i) => {
          const prev = previous[i];
          const x = padLeft + i * step + (step - barW) / 2;
          const h = (point.pageviews / max) * innerH;
          const prevH = prev ? (prev.pageviews / max) * innerH : 0;
          return (
            <g key={point.x} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={padLeft + i * step} y={padTop} width={step} height={innerH} fill="transparent" />
              <rect x={x} y={padTop + innerH - h} width={barW} height={h} rx="2"
                fill="var(--chart-primary)" opacity={hover === i ? 0.95 : 0.7} />
              {prev && (
                <line x1={x - 2} x2={x + barW + 2} y1={padTop + innerH - prevH} y2={padTop + innerH - prevH}
                  stroke="#f59e0b" strokeWidth="2.5" />
              )}
              {i % labelEvery === 0 && (
                <text x={x + barW / 2} y={height - 8} textAnchor="middle" fontSize="12" fill="var(--muted)">
                  {new Date(point.x).toLocaleDateString(getStoredLocale(), { month: "short", day: "numeric" })}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div style={{ display: "flex", gap: 20, justifyContent: "center", flexWrap: "wrap" }}>
        <span className="small">
          <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 4, background: "var(--chart-primary)", marginRight: 6 }} />
           {pulseT("Current period")}
</span>
        <span className="small">
          <span style={{ display: "inline-block", width: 14, height: 3, background: "#f59e0b", marginRight: 6, verticalAlign: "middle" }} />
           {pulseT("Comparison period")}
</span>
        {hover !== null && current[hover] && (
          <span className="small muted">
            {new Date(current[hover].x).toLocaleDateString(getStoredLocale(), { month: "short", day: "numeric" })}:{" "}
            {formatNumber(current[hover].pageviews)}  {pulseT("pageviews")}
{previous[hover] ? pulseT(", comparison {0}", [formatNumber(previous[hover].pageviews)]) : ""}
          </span>
        )}
      </div>
    </div>
  );
}

export function CompareView({ websiteId }: { websiteId: string }) {
  const { range, setRange, filters, setFilters, ready } = useRangeFilters();
  const [mode, setMode] = useState("prev");
  const [stats, setStats] = useState<Stats | null>(null);
  const [current, setCurrent] = useState<Point[]>([]);
  const [previous, setPrevious] = useState<Point[]>([]);
  const [tables, setTables] = useState<Record<string, { current: Metric[]; previous: Metric[] }>>({});
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!ready) return;
    const span = range.end.getTime() - range.start.getTime();
    const shift = mode === "yoy" ? 365 * 86400000 : span;
    const prevRange = {
      start: new Date(range.start.getTime() - shift),
      end: new Date(range.end.getTime() - shift),
    };
    const query = `${rangeQuery(range)}${filterQuery(filters)}`;
    const prevQuery = `${rangeQuery(prevRange)}${filterQuery(filters)}`;
    try {
      const [statsData, currentData, previousData, ...metricData] = await Promise.all([
        api<Stats>(`/api/websites/${websiteId}/stats?${query}&compare=${mode}`),
        api<Point[]>(`/api/websites/${websiteId}/pageviews?${query}`),
        api<Point[]>(`/api/websites/${websiteId}/pageviews?${prevQuery}`),
        ...DIMENSIONS.flatMap((d) => [
          api<Metric[]>(`/api/websites/${websiteId}/metrics?${query}&type=${d.type}&limit=8`),
          api<Metric[]>(`/api/websites/${websiteId}/metrics?${prevQuery}&type=${d.type}&limit=50`),
        ]),
      ]);
      setStats(statsData);
      setCurrent(currentData);
      setPrevious(previousData);
      const next: Record<string, { current: Metric[]; previous: Metric[] }> = {};
      DIMENSIONS.forEach((d, i) => {
        next[d.type] = { current: metricData[i * 2], previous: metricData[i * 2 + 1] };
      });
      setTables(next);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load comparison"));
    }
  }, [websiteId, range, filters, mode, ready]);

  useEffect(() => { load(); }, [load]);

  const bounce = stats && stats.visits.value ? Math.round((stats.bounces.value / stats.visits.value) * 100) : 0;
  const prevBounce = stats && stats.visits.prev ? Math.round((stats.bounces.prev / stats.visits.prev) * 100) : 0;
  const compareLabel = mode === "yoy" ? "Same period last year" : "Previous period";

  return (
    <>
      <div className="page-header">
        <div>
          <h1> {pulseT("Compare")} </h1>
          <p> {pulseT("This period against")} {mode === "yoy" ? pulseT("the same period last year") : pulseT("the period before it")}.</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <CustomSelect label={pulseT("Compare against")} value={mode}
            options={[
              { value: "prev", label: pulseT("Previous period") },
              { value: "yoy", label: pulseT("Same period last year") },
            ]}
            onChange={setMode} />
          <DateRangePicker value={range} onChange={setRange} />
        </div>
      </div>

      <FilterBar websiteId={websiteId} filters={filters} onChange={setFilters} />
      {error && <p className="error-text" role="alert">{error}</p>}

      {stats && (
        <section className="card" style={{ marginBottom: 16 }} aria-label={pulseT("Compared headline stats")}>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th> {pulseT("Metric")} </th><th className="num"> {pulseT("Current")} </th><th className="num">{compareLabel}</th><th className="num"> {pulseT("Change")} </th></tr>
              </thead>
              <tbody>
                {[
                  { label: pulseT("Visitors"), stat: stats.visitors, format: formatNumber },
                  { label: pulseT("Pageviews"), stat: stats.pageviews, format: formatNumber },
                  { label: pulseT("Visits"), stat: stats.visits, format: formatNumber },
                  { label: pulseT("Bounce rate"), stat: { value: bounce, prev: prevBounce }, format: (v: number) => `${v}%`, invert: true },
                  { label: pulseT("Visit duration"), stat: stats.totaltime, format: formatDuration },
                ].map((row) => (
                  <tr key={row.label}>
                    <td><strong>{pulseT(row.label)}</strong></td>
                    <td className="num">{row.format(row.stat.value)}</td>
                    <td className="num muted">{row.format(row.stat.prev)}</td>
                    <td className="num"><Change value={row.stat.value} prev={row.stat.prev} invert={row.invert} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="card" style={{ marginBottom: 16, padding: 24 }} aria-label={pulseT("Compared chart")}>
        <CompareChart current={current} previous={previous} />
      </section>

      <div className="grid-2">
        {DIMENSIONS.map((dimension) => {
          const table = tables[dimension.type];
          const prevByName = new Map((table?.previous || []).map((r) => [r.x, r.y]));
          return (
            <section key={dimension.type} className="card" aria-label={`${dimension.title} compared`}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}>{pulseT(dimension.title)}</h2>
              {!table?.current.length
                ? <div className="empty"> {pulseT("No data for this range")} </div>
                : (
                  <div className="table-wrap">
                    <table className="data-table" style={{ minWidth: 340 }}>
                      <thead>
                        <tr><th> {pulseT("Name")} </th><th className="num"> {pulseT("Current")} </th><th className="num"> {pulseT("Before")} </th><th className="num"> {pulseT("Change")} </th></tr>
                      </thead>
                      <tbody>
                        {table.current.map((row) => (
                          <tr key={row.x}>
                            <td>{row.x === "(none)" ? pulseT("Direct / none") : row.x}</td>
                            <td className="num">{formatNumber(row.y)}</td>
                            <td className="num muted">{formatNumber(prevByName.get(row.x) || 0)}</td>
                            <td className="num"><Change value={row.y} prev={prevByName.get(row.x) || 0} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
            </section>
          );
        })}
      </div>
    </>
  );
}

