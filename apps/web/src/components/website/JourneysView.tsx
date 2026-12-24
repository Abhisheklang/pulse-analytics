"use client";
import { translate as pulseT } from "../../i18n";
import {useCallback, useEffect, useState} from "react";
import { ArrowRight } from "lucide-react";
import { CustomSelect } from "@pulse/ui";
import { api, formatNumber } from "@/lib/api";
import { LoadError, ReportHeader, useReportQuery } from "@/components/Reports";

type Journeys = {
  steps: number; totalVisits: number;
  columns: {
    step: number;
    nodes: { label: string; kind: string; visits: number; visitors: number; share: number }[];
  }[];
  paths: { labels: string[]; visits: number; visitors: number }[];
};

export function JourneysView({ websiteId }: { websiteId: string }) {
  const { range, setRange, filters, setFilters, ready, query } = useReportQuery();
  const [steps, setSteps] = useState("4");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [applied, setApplied] = useState({ start: "", end: "" });
  const [data, setData] = useState<Journeys | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      const extra = `&steps=${steps}`
        + (applied.start ? `&start=${encodeURIComponent(applied.start)}` : "")
        + (applied.end ? `&end=${encodeURIComponent(applied.end)}` : "");
      setData(await api<Journeys>(`/api/websites/${websiteId}/journeys?${query}${extra}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : pulseT("Could not load journeys"));
    }
  }, [websiteId, query, ready, steps, applied]);

  useEffect(() => { load(); }, [load]);

  return (
    <>
      <ReportHeader websiteId={websiteId} title={pulseT("Journeys")}
        description={pulseT("The routes visitors actually take, step by step, with the share reaching each step.")}
        range={range} setRange={setRange} filters={filters} setFilters={setFilters}
        actions={(
          <CustomSelect label={pulseT("Number of steps")} value={steps}
            options={[2, 3, 4, 5, 6, 7].map((n) => ({ value: String(n), label: pulseT("{0} steps", [n]) }))}
            onChange={setSteps} />
        )} />
      <LoadError error={error} onRetry={load} />

      <section className="card" style={{ marginBottom: 16 }} aria-label={pulseT("Journey anchors")}>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div className="field" style={{ flex: 1, minWidth: 180 }}>
            <label htmlFor="journey-start"> {pulseT("Start step (optional)")} </label>
            <input id="journey-start" className="input" value={start} placeholder={pulseT("For example /products")}
              onChange={(e) => setStart(e.target.value)} />
          </div>
          <div className="field" style={{ flex: 1, minWidth: 180 }}>
            <label htmlFor="journey-end"> {pulseT("Must reach (optional)")} </label>
            <input id="journey-end" className="input" value={end} placeholder={pulseT("For example purchase")}
              onChange={(e) => setEnd(e.target.value)} />
          </div>
          <button className="btn primary" onClick={() => setApplied({ start: start.trim(), end: end.trim() })}>
             {pulseT("Show journeys")}
</button>
          {(applied.start || applied.end) && (
            <button className="btn outline" onClick={() => { setStart(""); setEnd(""); setApplied({ start: "", end: "" }); }}>
               {pulseT("Clear anchors")}
</button>
          )}
        </div>
        {data && (
          <p className="muted small" style={{ marginBottom: 0 }}>
             {pulseT("Based on")} {formatNumber(data.totalVisits)}  {pulseT("visits with at least two steps in this range.")}
</p>
        )}
      </section>

      {data && !data.totalVisits
        ? <section className="card empty"> {pulseT("No journeys match this range and anchors. Try a wider range.")} </section>
        : data && (
          <>
            <section className="card" style={{ marginBottom: 16 }} aria-label={pulseT("Journey steps")}>
              <div style={{ display: "flex", gap: 12, overflowX: "auto", paddingBottom: 4 }}>
                {data.columns.map((column, i) => (
                  <div key={column.step} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                    <div style={{ minWidth: 190, maxWidth: 220 }}>
                      <div className="eyebrow" style={{ marginBottom: 10 }}> {pulseT("Step")} {column.step}</div>
                      <div style={{ display: "grid", gap: 8 }}>
                        {column.nodes.map((node) => (
                          <div key={node.label} style={{
                            border: "1px solid var(--border)", borderRadius: 12, padding: "10px 12px",
                            background: `linear-gradient(90deg, color-mix(in srgb, var(--chart-primary) 14%, transparent) ${node.share}%, var(--surface) ${node.share}%)`,
                          }}>
                            <div style={{
                              fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }} title={node.label}>{pulseT(node.label)}</div>
                            <div className="muted small">
                              {node.kind === "page" ? pulseT("Page") : pulseT("Event")} · {formatNumber(node.visits)}  {pulseT("visits ·")} {node.share}%
                            </div>
                          </div>
                        ))}
                        {!column.nodes.length && <div className="empty"> {pulseT("No step here")} </div>}
                      </div>
                    </div>
                    {i < data.columns.length - 1 && (
                      <ArrowRight size={18} style={{ color: "var(--muted)", marginTop: 44, flex: "none" }} />
                    )}
                  </div>
                ))}
              </div>
            </section>

            <section className="card" aria-label={pulseT("Most common paths")}>
              <h2 style={{ fontSize: 16, marginTop: 0 }}> {pulseT("Most common paths")} </h2>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th> {pulseT("Path")} </th><th className="num"> {pulseT("Visits")} </th><th className="num"> {pulseT("Visitors")} </th></tr>
                  </thead>
                  <tbody>
                    {data.paths.map((path, i) => (
                      <tr key={i}>
                        <td>{path.labels.join("  →  ")}</td>
                        <td className="num">{formatNumber(path.visits)}</td>
                        <td className="num">{formatNumber(path.visitors)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
    </>
  );
}

