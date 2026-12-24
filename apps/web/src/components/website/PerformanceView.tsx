"use client";
import { translate as pulseT } from "../../i18n";
import {useCallback, useEffect, useState} from "react";
import { CustomSelect } from "@pulse/ui";
import { api, formatNumber } from "@/lib/api";
import { BarSeries, StatCells } from "@/components/AnalyticsControls";
import { LoadError, ReportHeader, useReportQuery } from "@/components/Reports";

type VitalStat = {
  metric: string; samples: number; p50: number; p75: number; p95: number;
  average: number; rating: string;
};
type Point = { x: string; value: number; samples: number };
type MetricRow = {
  x: string; samples: number; lcp: number; inp: number; cls: number; fcp: number; ttfb: number;
};

const VITAL_LABELS: Record<string, { name: string; hint: string; unit: string }> = {
  lcp: { name: "Largest contentful paint", hint: "LCP, main content visible", unit: "ms" },
  inp: { name: "Interaction to next paint", hint: "INP, responsiveness", unit: "ms" },
  cls: { name: "Cumulative layout shift", hint: "CLS, visual stability", unit: "" },
  fcp: { name: "First contentful paint", hint: "FCP, first content visible", unit: "ms" },
  ttfb: { name: "Time to first byte", hint: "TTFB, server response", unit: "ms" },
};

const RATING_STYLE: Record<string, { label: string; color: string; background: string }> = {
  good: { label: "Good", color: "var(--success-text)", background: "var(--success-bg)" },
  "needs-work": { label: "Needs work", color: "#a16207", background: "#fef9c3" },
  poor: { label: "Poor", color: "var(--danger-text)", background: "var(--danger-bg)" },
  "no-data": { label: "No data", color: "var(--muted)", background: "var(--sunken)" },
};

function formatVital(metric: string, value: number) {
  if (!value) return "No data";
  return metric === "cls" ? value.toFixed(3) : `${formatNumber(value)} ms`;
}

export function PerformanceView({ websiteId }: { websiteId: string }) {
  const { range, setRange, filters, setFilters, ready, query } = useReportQuery();
  const [metric, setMetric] = useState("lcp");
  const [breakdownType, setBreakdownType] = useState("path");
  const [stats, setStats] = useState<VitalStat[]>([]);
  const [chart, setChart] = useState<Point[]>([]);
  const [rows, setRows] = useState<MetricRow[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      const [statsData, chartData, rowsData] = await Promise.all([
        api<{ vitals: VitalStat[] }>(`/api/websites/${websiteId}/performance/stats?${query}`),
        api<Point[]>(`/api/websites/${websiteId}/performance/chart?${query}&metric=${metric}`),
        api<MetricRow[]>(`/api/websites/${websiteId}/performance/metrics?${query}&type=${breakdownType}`),
      ]);
      setStats(statsData.vitals);
      setChart(chartData);
      setRows(rowsData);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load performance data"));
    }
  }, [websiteId, query, ready, metric, breakdownType]);

  useEffect(() => { load(); }, [load]);

  const hasData = stats.some((s) => s.samples > 0);

  return (
    <>
      <ReportHeader websiteId={websiteId} title={pulseT("Performance")}
        description={pulseT("Page timing from real visits. Headline values are the 75th percentile, so most visitors are faster.")}
        range={range} setRange={setRange} filters={filters} setFilters={setFilters} />
      <LoadError error={error} onRetry={load} />

      {stats.length > 0 && !hasData
        ? (
          <section className="card empty">
            <p> {pulseT("No page timing samples in this range.")} </p>
            <p className="small">
               {pulseT("Timing is recorded with pageviews when performance collection is on for the site.")}
</p>
          </section>
        )
        : (
          <>
            <StatCells cells={stats.map((stat) => ({
              label: VITAL_LABELS[stat.metric].hint,
              value: formatVital(stat.metric, stat.p75),
              hint: pulseT("{0} · {1} samples", [RATING_STYLE[stat.rating].label, formatNumber(stat.samples)]),
            }))} />

            <section className="card" style={{ marginBottom: 16, padding: 24 }}
              aria-label={pulseT("Performance trend")}>
              <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                <h2 style={{ fontSize: 16, margin: 0, flex: 1 }}>
                  {VITAL_LABELS[metric].name}  {pulseT("over time")}
</h2>
                <CustomSelect label={pulseT("Performance metric")} value={metric}
                  options={Object.entries(VITAL_LABELS).map(([value, v]) => ({
                    value, label: v.hint.split(",")[0],
                  }))}
                  onChange={setMetric} />
              </div>
              <div style={{ marginTop: 16 }}>
                <BarSeries label={`${VITAL_LABELS[metric].name}, 75th percentile`}
                  format={(v) => (v ? formatVital(metric, v) : "0")}
                  data={chart.map((p) => ({ x: p.x, value: p.value }))} />
              </div>
            </section>

            <section className="card" style={{ marginBottom: 16 }} aria-label={pulseT("Timing percentiles")}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Percentiles")} </h2>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th> {pulseT("Metric")} </th><th className="num"> {pulseT("Samples")} </th><th className="num"> {pulseT("Median")} </th>
                      <th className="num"> {pulseT("75th percentile")} </th><th className="num"> {pulseT("95th percentile")} </th>
                      <th className="num"> {pulseT("Average")} </th><th> {pulseT("Rating")} </th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.map((stat) => {
                      const rating = RATING_STYLE[stat.rating];
                      return (
                        <tr key={stat.metric}>
                          <td>
                            <strong>{VITAL_LABELS[stat.metric].name}</strong>
                            <div className="muted small">{pulseT(VITAL_LABELS[stat.metric].hint)}</div>
                          </td>
                          <td className="num">{formatNumber(stat.samples)}</td>
                          <td className="num">{formatVital(stat.metric, stat.p50)}</td>
                          <td className="num"><strong>{formatVital(stat.metric, stat.p75)}</strong></td>
                          <td className="num">{formatVital(stat.metric, stat.p95)}</td>
                          <td className="num">{formatVital(stat.metric, stat.average)}</td>
                          <td>
                            <span style={{
                              display: "inline-flex", alignItems: "center", gap: 6,
                              padding: "2px 10px", borderRadius: 999, fontSize: 13, fontWeight: 600,
                              color: rating.color, background: rating.background,
                            }}>{pulseT(rating.label)}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="card" aria-label={pulseT("Performance breakdown")}>
              <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                <h2 style={{ fontSize: 16, margin: 0, flex: 1 }}> {pulseT("Slowest groups")} </h2>
                <CustomSelect label={pulseT("Breakdown by")} value={breakdownType}
                  options={[
                    { value: "path", label: pulseT("By page") },
                    { value: "browser", label: pulseT("By browser") },
                    { value: "device", label: pulseT("By device") },
                    { value: "os", label: pulseT("By system") },
                    { value: "country", label: pulseT("By country") },
                  ]}
                  onChange={setBreakdownType} />
              </div>
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th> {pulseT("Name")} </th><th className="num"> {pulseT("Samples")} </th><th className="num"> {pulseT("LCP")} </th>
                      <th className="num"> {pulseT("INP")} </th><th className="num"> {pulseT("CLS")} </th>
                      <th className="num"> {pulseT("FCP")} </th><th className="num"> {pulseT("TTFB")} </th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...rows].sort((a, b) => b.lcp - a.lcp).map((row) => (
                      <tr key={row.x}>
                        <td>{row.x}</td>
                        <td className="num">{formatNumber(row.samples)}</td>
                        <td className="num">{formatVital("lcp", row.lcp)}</td>
                        <td className="num">{formatVital("inp", row.inp)}</td>
                        <td className="num">{formatVital("cls", row.cls)}</td>
                        <td className="num">{formatVital("fcp", row.fcp)}</td>
                        <td className="num">{formatVital("ttfb", row.ttfb)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted small" style={{ marginBottom: 0 }}>
                 {pulseT("Values are 75th percentiles for each group, slowest LCP first.")}
</p>
            </section>
          </>
        )}
    </>
  );
}

