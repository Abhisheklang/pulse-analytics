"use client";
import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { CustomSelect, MetricList } from "@pulse/ui";
import { api, formatNumber, sessionHref } from "@/lib/api";
import { BarSeries, Pagination, StatCells } from "@/components/AnalyticsControls";
import { formatMoney, LoadError, ReportHeader, useReportQuery } from "@/components/Reports";

type Stat = { value: number; prev: number };
type Stats = {
  currency: string; currencies: string[];
  total: Stat; transactions: Stat; customers: Stat; visitors: Stat;
  averageOrderValue: Stat; revenuePerVisitor: Stat;
};
type Point = { x: string; total: number; transactions: number; cumulative: number };
type Metric = { x: string; total: number; transactions: number; customers: number };
type SessionRow = {
  sessionId: string; country: string | null; browser: string | null; device: string | null;
  distinctId: string | null; total: number; transactions: number; lastAt: string;
};

const PANELS = [
  { type: "channel", title: "Channels" },
  { type: "referrer", title: "Referrers" },
  { type: "path", title: "Pages" },
  { type: "country", title: "Countries" },
];

function changeHint(stat: Stat) {
  if (!stat.prev) return "No previous period data";
  const pct = Math.round(((stat.value - stat.prev) / stat.prev) * 100);
  return `${pct >= 0 ? "▲" : "▼"} ${Math.abs(pct)}% vs previous`;
}

export function RevenueView({ websiteId }: { websiteId: string }) {
  const { range, setRange, filters, setFilters, ready, query } = useReportQuery();
  const [currency, setCurrency] = useState("USD");
  const [currencies, setCurrencies] = useState<string[]>(["USD"]);
  const [cumulative, setCumulative] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [chart, setChart] = useState<Point[]>([]);
  const [metrics, setMetrics] = useState<Record<string, Metric[]>>({});
  const [sessions, setSessions] = useState<{ data: SessionRow[]; count: number }>(
    { data: [], count: 0 },
  );
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      const q = `${query}&currency=${currency}`;
      const [statsData, chartData, sessionData, ...metricData] = await Promise.all([
        api<Stats>(`/api/websites/${websiteId}/revenue/stats?${q}`),
        api<Point[]>(`/api/websites/${websiteId}/revenue/chart?${q}`),
        api<{ data: SessionRow[]; count: number }>(
          `/api/websites/${websiteId}/revenue/sessions?${q}&page=${page}&pageSize=10`,
        ),
        ...PANELS.map((p) => api<Metric[]>(`/api/websites/${websiteId}/revenue/metrics?${q}&type=${p.type}`)),
      ]);
      setStats(statsData);
      setCurrencies(statsData.currencies.length ? statsData.currencies : ["USD"]);
      setChart(chartData);
      setSessions(sessionData);
      setMetrics(Object.fromEntries(PANELS.map((p, i) => [p.type, metricData[i]])));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load revenue");
    }
  }, [websiteId, query, ready, currency, page]);

  useEffect(() => { load(); }, [load]);

  return (
    <>
      <ReportHeader websiteId={websiteId} title="Revenue"
        description="Money from tracked purchases: totals, trend, breakdowns and the visitors who bought."
        range={range} setRange={setRange} filters={filters} setFilters={setFilters}
        actions={(
          <CustomSelect label="Currency" value={currency}
            options={currencies.map((c) => ({ value: c, label: c }))}
            onChange={(v) => { setCurrency(v); setPage(1); }} />
        )} />
      <LoadError error={error} onRetry={load} />

      {stats && (
        <StatCells cells={[
          {
            label: "Total revenue", value: formatMoney(stats.total.value, currency),
            hint: changeHint(stats.total),
          },
          {
            label: "Orders", value: formatNumber(stats.transactions.value),
            hint: changeHint(stats.transactions),
          },
          {
            label: "Customers", value: formatNumber(stats.customers.value),
            hint: changeHint(stats.customers),
          },
          {
            label: "Average order value",
            value: formatMoney(stats.averageOrderValue.value, currency),
            hint: changeHint(stats.averageOrderValue),
          },
          {
            label: "Revenue per visitor",
            value: formatMoney(stats.revenuePerVisitor.value, currency),
            hint: changeHint(stats.revenuePerVisitor),
          },
        ]} />
      )}

      <section className="card" style={{ marginBottom: 16, padding: 24 }} aria-label="Revenue over time">
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 16, margin: 0, flex: 1 }}>Revenue over time</h2>
          <div style={{ display: "flex", gap: 4 }} role="group" aria-label="Chart mode">
            <button className={`btn sm ${!cumulative ? "primary" : "outline"}`}
              aria-pressed={!cumulative} onClick={() => setCumulative(false)}>Per period</button>
            <button className={`btn sm ${cumulative ? "primary" : "outline"}`}
              aria-pressed={cumulative} onClick={() => setCumulative(true)}>Cumulative</button>
          </div>
        </div>
        <div style={{ marginTop: 16 }}>
          <BarSeries label={cumulative ? "Cumulative revenue" : "Revenue per period"}
            format={(v) => formatMoney(v, currency)}
            data={chart.map((p) => ({ x: p.x, value: cumulative ? p.cumulative : p.total }))} />
        </div>
      </section>

      <div className="grid-2" style={{ marginBottom: 16 }}>
        {PANELS.map((panel) => (
          <section key={panel.type} className="card" aria-label={`Revenue by ${panel.title}`}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}>{panel.title}</h2>
            <MetricList
              rows={(metrics[panel.type] || []).map((m) => ({
                label: m.x === "(none)" ? "Direct / none" : m.x,
                value: Math.round(m.total),
              }))}
              emptyText="No revenue in this range" />
            {(metrics[panel.type] || []).length > 0 && (
              <p className="muted small" style={{ marginBottom: 0 }}>
                Bars show revenue in {currency}, rounded to whole units.
              </p>
            )}
          </section>
        ))}
      </div>

      <section className="card" aria-label="Purchaser sessions">
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Visitors who bought</h2>
        {!sessions.data.length
          ? <div className="empty">No purchases in {currency} for this range</div>
          : (
            <>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Visitor</th><th>Country</th><th>Device</th><th>Browser</th>
                      <th className="num">Orders</th><th className="num">Spent</th><th>Last purchase</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.data.map((row) => (
                      <tr key={row.sessionId}>
                        <td>
                          <Link prefetch={false}
                            href={sessionHref(websiteId, row.sessionId)}
                            style={{ color: "var(--primary)", fontWeight: 600 }}>
                            {row.distinctId || `Visitor ${row.sessionId.slice(0, 8)}`}
                          </Link>
                        </td>
                        <td>{row.country || "Unknown"}</td>
                        <td>{row.device || "Unknown"}</td>
                        <td>{row.browser || "Unknown"}</td>
                        <td className="num">{formatNumber(row.transactions)}</td>
                        <td className="num">{formatMoney(row.total, currency)}</td>
                        <td>{new Date(row.lastAt).toLocaleDateString(undefined, {
                          month: "short", day: "numeric", year: "numeric",
                        })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={page} pageSize={10} count={sessions.count} onPage={setPage} />
            </>
          )}
      </section>
    </>
  );
}

